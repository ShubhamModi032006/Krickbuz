function formatTimeAgo(ts: string): string {
  const parsed = Date.parse(ts);
  if (Number.isNaN(parsed)) {
    return ts;
  }
  const diffSec = Math.max(0, Math.floor((Date.now() - parsed) / 1000));
  if (diffSec < 10) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.floor(diffHr / 24)}d ago`;
}

export function OfflineBanner({ lastUpdated }: { lastUpdated?: string | null }) {
  return (
    <div
      role="status"
      className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-center text-xs text-[var(--text-primary)]"
    >
      {lastUpdated
        ? `Offline - showing last known score from ${formatTimeAgo(lastUpdated)}`
        : 'Offline - reconnecting automatically when your network returns.'}
    </div>
  );
}
