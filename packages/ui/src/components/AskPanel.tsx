import { memo, useState, type FormEvent } from 'react';
import { Mic } from 'lucide-react';
import { ErrorState } from '../atoms/ErrorState';
import { Button } from '../primitives/Button';
import { Input } from '../primitives/Input';
import { Skeleton } from '../primitives/Skeleton';

export interface UiAskResult {
  answer: string;
  refused: boolean;
  grounding: { tool: string; args: Record<string, unknown> } | null;
}

export interface AskPanelProps {
  loading?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  result?: UiAskResult | null;
  error?: string | null;
  supportsVoice?: boolean;
  supportsTts?: boolean;
  listening?: boolean;
  readAloud?: boolean;
  onToggleReadAloud?: (checked: boolean) => void;
  onStartVoice?: () => void;
  onAsk: (question: string) => void;
}

const SUGGESTIONS = [
  'Who is the top scorer?',
  'What is the run rate?',
  'Last 6 balls',
];

export const AskPanel = memo(function AskPanel({
  loading,
  disabled,
  disabledReason,
  result,
  error,
  supportsVoice = false,
  supportsTts = false,
  listening = false,
  readAloud = false,
  onToggleReadAloud,
  onStartVoice,
  onAsk,
}: AskPanelProps) {
  const [question, setQuestion] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || loading) return;
    onAsk(trimmed);
  };

  return (
    <section
      aria-label="Ask the match"
      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold">Ask the Match</h2>
        {supportsTts && (
          <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={readAloud}
              onChange={(e) => onToggleReadAloud?.(e.target.checked)}
              className="rounded"
            />
            Read answer aloud
          </label>
        )}
      </div>

      {disabled && (
        <div
          role="status"
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-2.5 text-xs text-[var(--text-secondary)]"
        >
          {disabledReason ?? 'Ask the match is unavailable while offline.'}
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {SUGGESTIONS.map((s) => (
          <Button
            key={s}
            variant="secondary"
            size="sm"
            disabled={disabled || loading}
            onClick={() => {
              setQuestion(s);
              onAsk(s);
            }}
            className="rounded-full"
          >
            {s}
          </Button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="space-y-2">
        <label htmlFor="ask-input" className="sr-only">
          Ask a question about this match
        </label>
        <div className="flex gap-2">
          <Input
            id="ask-input"
            type="text"
            maxLength={300}
            disabled={disabled}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about score, batters, overs..."
            className="flex-1"
          />
          {supportsVoice && (
            <Button
              variant="secondary"
              size="icon"
              onClick={onStartVoice}
              aria-label={listening ? 'Listening...' : 'Voice input'}
              className={listening ? 'animate-pulse border-[var(--primary)]' : ''}
            >
              <Mic className="h-4 w-4" />
            </Button>
          )}
          <Button
            type="submit"
            disabled={disabled || loading || question.trim().length === 0}
            className="shrink-0"
          >
            {loading ? 'Asking...' : 'Ask'}
          </Button>
        </div>
      </form>

      {loading && <Skeleton className="h-14 w-full" />}

      {error && <ErrorState message={error} onRetry={() => onAsk(question)} />}

      {result && !loading && (
        <div
          role={result.refused ? 'status' : undefined}
          className={`rounded-xl border p-3 text-sm space-y-2 ${
            result.refused
              ? 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]'
              : 'border-[var(--primary)] bg-[var(--bg-elevated)] text-[var(--text-primary)]'
          }`}
        >
          <p>{result.answer}</p>
          {result.grounding && (
            <details className="text-xs text-[var(--text-secondary)]">
              <summary className="cursor-pointer select-none">
                Based on: {result.grounding.tool}
              </summary>
              <pre className="mt-1 overflow-x-auto text-[11px]">
                {JSON.stringify(result.grounding.args)}
              </pre>
            </details>
          )}
        </div>
      )}
    </section>
  );
});
