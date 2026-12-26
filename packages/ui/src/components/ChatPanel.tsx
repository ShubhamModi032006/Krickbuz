import { memo, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { EmptyState } from '../atoms/EmptyState';
import { ErrorState } from '../atoms/ErrorState';
import { PlayerAvatar } from '../atoms/PlayerAvatar';
import { PanelSkeleton } from '../atoms/Skeletons';
import { Button } from '../primitives/Button';
import { Input } from '../primitives/Input';

export interface UiChatMessage {
  id: string;
  userId: string;
  name: string;
  text: string;
  ts: string;
}

export interface ChatPanelProps {
  messages: readonly UiChatMessage[];
  currentUserId?: string;
  isLoggedIn: boolean;
  loading?: boolean;
  loadError?: string | null;
  sending?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  cooldownSec?: number;
  inlineError?: string | null;
  onRetryLoad?: () => void;
  onSend: (text: string) => Promise<boolean> | boolean;
  loginCta?: ReactNode;
}

export const ChatPanel = memo(function ChatPanel({
  messages,
  currentUserId,
  isLoggedIn,
  loading,
  loadError,
  sending,
  disabled,
  disabledReason,
  cooldownSec = 0,
  inlineError,
  onRetryLoad,
  onSend,
  loginCta,
}: ChatPanelProps) {
  const [text, setText] = useState('');
  const [showNewPill, setShowNewPill] = useState(false);

  const listRef = useRef<HTMLDivElement | null>(null);
  const isAtBottomRef = useRef(true);

  const scrollToBottom = useCallback(() => {
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
      isAtBottomRef.current = true;
      setShowNewPill(false);
    }
  }, []);

  useEffect(() => {
    if (messages.length === 0) return;
    if (isAtBottomRef.current) {
      scrollToBottom();
    } else {
      setShowNewPill(true);
    }
  }, [messages.length, scrollToBottom]);

  const handleScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 36;
    isAtBottomRef.current = nearBottom;
    if (nearBottom) {
      setShowNewPill(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending || cooldownSec > 0) return;
    const ok = await onSend(trimmed);
    if (ok) {
      setText('');
      setTimeout(scrollToBottom, 0);
    }
  };

  if (loading) {
    return <PanelSkeleton />;
  }

  return (
    <section
      aria-label="Fan chat"
      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col h-[420px]"
    >
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-base font-bold">Fan Chat</h2>
        <span className="text-xs text-[var(--text-secondary)]">Live</span>
      </div>

      <div className="relative flex-1 min-h-0">
        {loadError ? (
          <ErrorState message={loadError} onRetry={onRetryLoad} />
        ) : (
          <div
            ref={listRef}
            onScroll={handleScroll}
            className="h-full overflow-y-auto space-y-2 pr-1"
          >
            {messages.length === 0 ? (
              <EmptyState
                title="No chat messages yet"
                description="Start the conversation for this match."
              />
            ) : (
              messages.map((m) => {
                const isOwn = currentUserId !== undefined && m.userId === currentUserId;
                return (
                  <div
                    key={m.id}
                    className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs sm:text-sm ${
                      isOwn
                        ? 'border-[var(--primary)] bg-[var(--bg-elevated)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-base)]'
                    }`}
                  >
                    <PlayerAvatar name={m.name} size="sm" />
                    <div className="min-w-0 flex-1">
                      <span className="font-bold mr-1.5">{m.name}:</span>
                      <span className="break-words text-[var(--text-primary)]">{m.text}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {showNewPill && (
          <Button
            size="sm"
            onClick={scrollToBottom}
            className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full shadow-lg"
          >
            New messages ↓
          </Button>
        )}
      </div>

      {disabled ? (
        <div
          role="status"
          className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs sm:text-sm text-[var(--text-secondary)]"
        >
          {disabledReason ?? 'Fan chat is unavailable while offline.'}
        </div>
      ) : !isLoggedIn ? (
        <div className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs sm:text-sm flex items-center justify-between gap-2">
          <span>Log in to join the fan chat.</span>
          {loginCta}
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-3 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
            <label htmlFor="chat-input">Message</label>
            <span className="tabular-nums">{text.length}/280</span>
          </div>
          <div className="flex gap-2">
            <Input
              id="chat-input"
              type="text"
              maxLength={280}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Say something about the match..."
              aria-describedby={inlineError ? 'chat-error' : undefined}
              className="flex-1"
            />
            <Button
              type="submit"
              disabled={sending || cooldownSec > 0 || text.trim().length === 0}
              className="shrink-0"
            >
              {cooldownSec > 0 ? `${cooldownSec}s` : sending ? '...' : 'Send'}
            </Button>
          </div>
          {inlineError && (
            <p id="chat-error" role="alert" className="text-xs text-[var(--danger)] font-medium">
              {inlineError}
            </p>
          )}
        </form>
      )}
    </section>
  );
});
