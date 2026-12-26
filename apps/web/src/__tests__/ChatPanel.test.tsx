import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatPanel } from '@krikbuzz/ui';
import type { ChatMessage } from '../lib/api';
import { clearSession, setSession } from '../lib/auth';
import { useChat } from '../logic/hooks';

function ChatHarness({ incoming }: { incoming: ChatMessage | null }) {
  const vm = useChat('demo', incoming);
  return (
    <ChatPanel
      messages={vm.messages}
      currentUserId="u1"
      isLoggedIn={true}
      loading={vm.loading}
      loadError={vm.loadError}
      sending={vm.sending}
      cooldownSec={vm.cooldownSec}
      inlineError={vm.inlineError}
      onRetryLoad={() => void vm.reload()}
      onSend={vm.send}
    />
  );
}

describe('ChatPanel + useChat', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearSession();
  });

  it('handles 429 countdown, 422 moderation block without appending text, and WS dedupe', async () => {
    setSession('tok', { id: 'u1', email: 'a@b.com', name: 'Fan', role: 'fan' });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ messages: [] }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 422,
        json: async () => ({ error: 'MODERATION_BLOCKED', category: 'profanity' }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        json: async () => ({ error: 'RATE_LIMITED', retryAfterMs: 4000 }),
      });

    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();

    const { rerender } = render(
      <MemoryRouter>
        <ChatHarness incoming={null} />
      </MemoryRouter>
    );

    const input = await screen.findByLabelText('Message');
    await user.type(input, 'bad word');
    await user.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('That message was blocked by moderation.')
    );
    expect(screen.queryByText('bad word')).not.toBeInTheDocument();

    await user.clear(input);
    await user.type(input, 'spam');
    await user.click(screen.getByRole('button', { name: 'Send' }));

    await waitFor(() => expect(screen.getByRole('button', { name: '4s' })).toBeDisabled());

    const wsMsg: ChatMessage = {
      id: 'm99',
      userId: 'u1',
      name: 'Fan',
      text: 'Unique msg',
      ts: '2026-01-01T00:00:00Z',
    };
    rerender(
      <MemoryRouter>
        <ChatHarness incoming={wsMsg} />
      </MemoryRouter>
    );
    rerender(
      <MemoryRouter>
        <ChatHarness incoming={{ ...wsMsg }} />
      </MemoryRouter>
    );

    expect(screen.getAllByText('Unique msg')).toHaveLength(1);
  });
});
