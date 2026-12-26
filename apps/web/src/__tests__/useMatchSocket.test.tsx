import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ball } from '@krikbuzz/shared';
import { useMatchSocket } from '../realtime/useMatchSocket';

function makeBall(seq: number, round = 1): Ball {
  return {
    matchId: 'demo',
    round,
    seq,
    innings: 1,
    over: Math.floor((seq - 1) / 6),
    ball: ((seq - 1) % 6) + 1,
    legal: true,
    runs: 1,
    extras: { type: null, runs: 0 },
    wicket: null,
    batter: 'R. Sharma',
    bowler: 'M. Starc',
    ts: '2026-01-01T00:00:00.000Z',
  };
}

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  readyState = MockWebSocket.OPEN;
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onclose: ((ev: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(public readonly url: string) {
    MockWebSocket.instances.push(this);
  }

  emitOpen() {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.();
  }

  emitMessage(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }

  emitClose(code = 1006) {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.({ code });
  }

  close() {
    this.readyState = MockWebSocket.CLOSED;
  }
}

describe('useMatchSocket', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    vi.stubGlobal('WebSocket', MockWebSocket);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('orders balls, dedupes duplicates, and attaches commentary even if commentary arrives first', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ balls: [makeBall(1)] }),
      }))
    );

    const { result } = renderHook(() => useMatchSocket('demo'));

    await waitFor(() => expect(result.current.balls).toHaveLength(1));
    expect(MockWebSocket.instances).toHaveLength(1);
    const ws = MockWebSocket.instances[0]!;
    expect(ws.url).toContain('since=1');

    act(() => {
      ws.emitOpen();
      ws.emitMessage({ type: 'hello', matchId: 'demo', lastSeq: 1 });
      // Duplicate seq 1 ignored
      ws.emitMessage({ type: 'ball', ...makeBall(1) });
      // Commentary for seq 2 arrives BEFORE ball 2
      ws.emitMessage({ type: 'commentary', seq: 2, text: 'Great drive!', source: 'ai' });
      ws.emitMessage({ type: 'ball', ...makeBall(2) });
    });

    await waitFor(() => expect(result.current.balls).toHaveLength(2));
    expect(result.current.balls.map((b) => b.seq)).toEqual([1, 2]);
    expect(result.current.balls[1]!.commentary).toBe('Great drive!');
    expect(result.current.balls[1]!.commentarySource).toBe('ai');
  });

  it('refetches missing balls on seq gap and handles resync', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ balls: [makeBall(1)] }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ balls: [makeBall(2), makeBall(3)] }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ balls: [makeBall(1, 2)] }),
      });

    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useMatchSocket('demo'));
    await waitFor(() => expect(result.current.balls).toHaveLength(1));

    const ws = MockWebSocket.instances[0]!;
    act(() => {
      ws.emitOpen();
      // Jump from seq 1 to seq 4 -> gap triggers GET /balls?since=1
      ws.emitMessage({ type: 'ball', ...makeBall(4) });
    });

    await waitFor(() => expect(result.current.balls.map((b) => b.seq)).toEqual([1, 2, 3, 4]));

    // Resync resets state and reloads
    act(() => {
      ws.emitMessage({ type: 'resync', lastSeq: 1 });
    });

    await waitFor(() => expect(result.current.balls).toHaveLength(1));
    expect(result.current.balls[0]!.round).toBe(2);
  });

  it('reconnects with since=lastSeq and exponential backoff on disconnect', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ balls: [makeBall(1), makeBall(2)] }),
      }))
    );

    renderHook(() => useMatchSocket('demo'));
    await vi.waitFor(() => expect(MockWebSocket.instances).toHaveLength(1));

    const ws1 = MockWebSocket.instances[0]!;
    act(() => {
      ws1.emitClose(1006);
    });

    // Advance 800ms (500ms + up to 250ms jitter)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(MockWebSocket.instances).toHaveLength(2);
    expect(MockWebSocket.instances[1]!.url).toContain('since=2');

    vi.useRealTimers();
  });
});
