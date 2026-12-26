import { Bell, BellOff } from 'lucide-react';
import { Toggle } from '../primitives/Toggle';

export interface WicketNotifyToggleProps {
  enabled: boolean;
  supported: boolean;
  serverEnabled: boolean;
  permission: 'default' | 'granted' | 'denied';
  loading?: boolean;
  error?: string | null;
  onToggle: () => void;
}

export function WicketNotifyToggle({
  enabled,
  supported,
  serverEnabled,
  permission,
  loading,
  error,
  onToggle,
}: WicketNotifyToggleProps) {
  if (!supported || !serverEnabled) {
    return null;
  }

  const denied = permission === 'denied';

  return (
    <div className="inline-flex flex-col items-end gap-0.5">
      <Toggle
        pressed={enabled}
        disabled={loading || denied}
        onPressedChange={onToggle}
        aria-label="Notify me on wickets"
        title={
          denied
            ? 'Notifications blocked in browser settings'
            : enabled
              ? 'Disable wicket push notifications'
              : 'Get browser push alerts when a wicket falls'
        }
        className="text-[11px] min-h-[36px] gap-1.5"
      >
        {enabled ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
        <span>{denied ? 'Alerts blocked' : enabled ? 'Wicket alerts on' : 'Notify on wickets'}</span>
      </Toggle>
      {error && (
        <span role="alert" className="text-[10px] text-[var(--danger)]">
          {error}
        </span>
      )}
    </div>
  );
}
