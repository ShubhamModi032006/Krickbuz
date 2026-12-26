import { useCallback, useEffect, useRef, useState } from 'react';
import type { Ball } from '@krikbuzz/shared';
import {
  api,
  ApiError,
  getApiBaseUrl,
  type ChatMessage,
  type InningsSummary,
  type LeaderboardEntry,
} from '../lib/api';
import { getToken } from '../lib/auth';
import { readOfflineSnapshot, saveOfflineSnapshot } from '../logic/offlineCache';

export type ConnectionStatus = 'live' | 'reconnecting' | 'offline';

export interface UseMatchSocketOptions {
  onLeaderboard?: (top: LeaderboardEntry[]) => void;
  onChat?: (message: ChatMessage) => void;
  onSummary?: (summary: InningsSummary) => void;
}

export interface UseMatchSocketResult {
  balls: Ball[];
  loading: boolean;
  error: ApiError | null;
  status: ConnectionStatus;
  offlineUpdatedAt: string | null;
  retry: () => void;
}

const BASE_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 10_000;

function computeBackoffMs(attempt: number): number {
  const exp = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, attempt));
  const jitter = Math.floor(Math.random() * 250);
  return Math.min(MAX_BACKOFF_MS, exp + jitter);
}

export function buildWsUrl(matchId: string, since: number): string {
  const apiBase = getApiBaseUrl();
  let wsOrigin: string;
  if (apiBase) {
    wsOrigin = apiBase.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:');
  } else {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    wsOrigin = `${proto}//${window.location.host}`;
  }
  const params = new URLSearchParams({
    matchId,
    since: String(since),
  });
  const token = getToken();
  if (token) {
    params.set('token', token);
  }
  return `${wsOrigin}/ws?${params.toString()}`;
}

export function useMatchSocket(
  matchId: string,
  options: UseMatchSocketOptions = {}
): UseMatchSocketResult {
  const [balls, setBalls] = useState<Ball[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [offlineUpdatedAt, setOfflineUpdatedAt] = useState<string | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'reconnecting'
  );
  const [retryTrigger, setRetryTrigger] = useState(0);

  const onLeaderboardRef = useRef(options.onLeaderboard);
  const onChatRef = useRef(options.onChat);
  const onSummaryRef = useRef(options.onSummary);
  onLeaderboardRef.current = options.onLeaderboard;
  onChatRef.current = options.onChat;
  onSummaryRef.current = options.onSummary;

  const retry = useCallback(() => {
    setRetryTrigger((n) => n + 1);
  }, []);

  useEffect(() => {
    let disposed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let stableTimer: ReturnType<typeof setTimeout> | null = null;
    let rafId: number | null = null;
    let attempt = 0;

    let lastSeq = 0;
    let currentRound: number | null = null;
    const ballsMap = new Map<number, Ball>();
    const pendingCommentary = new Map<number, { text: string; source: 'ai' | 'template' }>();
    let gapPromise: Promise<void> = Promise.resolve();

    const scheduleFlush = () => {
      if (rafId !== null || disposed) return;
      const flush = () => {
        rafId = null;
        if (disposed) return;
        const sorted = Array.from(ballsMap.values()).sort((a, b) => a.seq - b.seq);
        if (sorted.length > 0) {
          saveOfflineSnapshot(matchId, sorted);
        }
        setBalls(sorted);
      };
      if (typeof window.requestAnimationFrame === 'function') {
        rafId = window.requestAnimationFrame(flush);
      } else {
        rafId = window.setTimeout(flush, 0) as unknown as number;
      }
    };

    const applyBall = (incoming: Ball) => {
      // New round -> reset local state
      if (currentRound !== null && incoming.round !== currentRound) {
        ballsMap.clear();
        pendingCommentary.clear();
      }
      currentRound = incoming.round;

      if (incoming.seq <= lastSeq) {
        return; // Dedupe
      }

      const pending = pendingCommentary.get(incoming.seq);
      const ball: Ball = pending
        ? {
            ...incoming,
            commentary: pending.text,
            commentarySource: pending.source,
          }
        : incoming;

      if (pending) {
        pendingCommentary.delete(incoming.seq);
      }

      ballsMap.set(ball.seq, ball);
      lastSeq = ball.seq;
    };

    const resetAndBootstrap = async (): Promise<boolean> => {
      try {
        setError(null);
        const res = await api.getBalls(matchId, { round: 'current' });
        if (disposed) return false;
        ballsMap.clear();
        pendingCommentary.clear();
        lastSeq = 0;
        currentRound = null;
        for (const b of res.balls) {
          applyBall(b);
        }
        setOfflineUpdatedAt(null);
        scheduleFlush();
        setLoading(false);
        return true;
      } catch (err) {
        if (disposed) return false;
        const apiErr =
          err instanceof ApiError
            ? err
            : new ApiError('network', 0, 'LOAD_FAILED', 'Failed to load match balls.');
        const cached = apiErr.kind === 'not_found' ? null : readOfflineSnapshot(matchId);
        if (cached && cached.balls.length > 0) {
          ballsMap.clear();
          for (const b of cached.balls) {
            ballsMap.set(b.seq, b);
            lastSeq = Math.max(lastSeq, b.seq);
            currentRound = b.round;
          }
          setBalls(cached.balls);
          setOfflineUpdatedAt(cached.updatedAt);
          setError(null);
          setStatus('offline');
          setLoading(false);
          return false;
        }
        setError(apiErr);
        setLoading(false);
        return false;
      }
    };

    const connectWs = () => {
      if (disposed) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setStatus('offline');
        return;
      }

      setStatus('reconnecting');
      const socket = new WebSocket(buildWsUrl(matchId, lastSeq));
      ws = socket;

      socket.onopen = () => {
        if (disposed) {
          socket.close();
          return;
        }
        setStatus('live');
        if (stableTimer) clearTimeout(stableTimer);
        stableTimer = setTimeout(() => {
          attempt = 0;
        }, 5000);
      };

      socket.onmessage = (event) => {
        if (disposed) return;
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = msg.type;
        if (type === 'hello') {
          attempt = 0;
          setStatus('live');
          return;
        }

        if (type === 'resync') {
          void resetAndBootstrap();
          return;
        }

        if (type === 'ball') {
          const ball = msg as unknown as Ball;
          if (typeof ball.seq !== 'number') return;

          if (ball.seq <= lastSeq) {
            return;
          }

          if (lastSeq > 0 && ball.seq > lastSeq + 1) {
            const gapStart = lastSeq;
            gapPromise = gapPromise.then(async () => {
              if (disposed) return;
              try {
                const filled = await api.getBalls(matchId, { since: gapStart });
                if (disposed) return;
                for (const b of filled.balls) {
                  applyBall(b);
                }
                applyBall(ball);
                scheduleFlush();
              } catch {
                // Will catch up on next reconnect
              }
            });
            return;
          }

          applyBall(ball);
          scheduleFlush();
          return;
        }

        if (type === 'commentary') {
          const seq = msg.seq;
          const text = msg.text;
          const source = msg.source === 'ai' ? 'ai' : 'template';
          if (typeof seq !== 'number' || typeof text !== 'string') return;
          const existing = ballsMap.get(seq);
          if (existing) {
            ballsMap.set(seq, { ...existing, commentary: text, commentarySource: source });
            scheduleFlush();
          } else {
            pendingCommentary.set(seq, { text, source });
          }
          return;
        }

        if (type === 'leaderboard' && Array.isArray(msg.top)) {
          onLeaderboardRef.current?.(msg.top as LeaderboardEntry[]);
          return;
        }

        if (type === 'chat') {
          onChatRef.current?.({
            id: String(msg.id ?? ''),
            userId: String(msg.userId ?? ''),
            name: String(msg.name ?? ''),
            text: String(msg.text ?? ''),
            ts: String(msg.ts ?? ''),
          });
          return;
        }

        if (type === 'summary') {
          onSummaryRef.current?.({
            matchId,
            round: currentRound ?? 1,
            innings: (msg.innings === 2 ? 2 : 1) as 1 | 2,
            headline: String(msg.headline ?? ''),
            highlights: Array.isArray(msg.highlights) ? (msg.highlights as string[]) : [],
          });
        }
      };

      socket.onclose = (ev) => {
        if (disposed) return;
        if (stableTimer) {
          clearTimeout(stableTimer);
          stableTimer = null;
        }
        if (ev.code === 1008) {
          setError(new ApiError('not_found', 404, 'NOT_FOUND', `Match '${matchId}' not found`));
          setStatus('offline');
          return;
        }
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setStatus('offline');
          return;
        }
        setStatus('reconnecting');
        const delay = computeBackoffMs(attempt);
        attempt += 1;
        reconnectTimer = setTimeout(() => {
          connectWs();
        }, delay);
      };

      socket.onerror = () => {
        // onclose will handle reconnect
      };
    };

    const forceReconnectNow = () => {
      if (disposed) return;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        attempt = 0;
        connectWs();
      }
    };

    const handleOnline = () => {
      if (ballsMap.size === 0 || offlineUpdatedAt !== null) {
        void resetAndBootstrap().then((ok) => {
          if (ok && !disposed) {
            connectWs();
          }
        });
      } else {
        forceReconnectNow();
      }
    };

    const handleOffline = () => {
      setStatus('offline');
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        forceReconnectNow();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);

    void resetAndBootstrap().then((ok) => {
      if (ok && !disposed) {
        connectWs();
      }
    });

    return () => {
      disposed = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (stableTimer) clearTimeout(stableTimer);
      if (rafId !== null && typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(rafId);
      }
      if (ws) {
        ws.close();
      }
    };
  }, [matchId, retryTrigger]);

  return { balls, loading, error, status, offlineUpdatedAt, retry };
}
