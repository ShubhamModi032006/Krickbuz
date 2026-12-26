export function OfflineBanner({ lastUpdated }: { lastUpdated?: string | null }) {
  return (
    <div
      role="status"
      className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-center text-xs text-[var(--text-primary)]"
    >
      You are offline. Reconnecting automatically when your network returns.
      {lastUpdated && (
        <span className="ml-2 text-[var(--text-secondary)]">
          Last updated: {lastUpdated}
        </span>
      )}
    </div>
  );
}
