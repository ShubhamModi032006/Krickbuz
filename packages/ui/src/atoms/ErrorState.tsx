import { Button } from '../primitives/Button';

export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-2xl border border-[var(--danger)] bg-[var(--bg-surface)] p-5 text-center flex flex-col items-center gap-2"
    >
      <svg
        width="44"
        height="44"
        viewBox="0 0 44 44"
        fill="none"
        aria-hidden="true"
        className="text-[var(--danger)]"
      >
        <circle cx="22" cy="22" r="18" stroke="currentColor" strokeWidth="2" />
        <line x1="22" y1="13" x2="22" y2="24" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="22" cy="30" r="1.5" fill="currentColor" />
      </svg>
      <p className="text-sm font-bold text-[var(--text-primary)]">{title}</p>
      <p className="text-xs text-[var(--text-secondary)] max-w-sm">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry} className="mt-1 min-h-[44px]">
          Retry
        </Button>
      )}
    </div>
  );
}
