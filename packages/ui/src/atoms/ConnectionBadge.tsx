import { Badge } from '../primitives/Badge';
import { LiveDot } from './LiveDot';

export type UiConnectionStatus = 'live' | 'reconnecting' | 'offline';

export function ConnectionBadge({ status }: { status: UiConnectionStatus }) {
  const variant =
    status === 'live' ? 'primary' : status === 'reconnecting' ? 'default' : 'danger';

  const label =
    status === 'live' ? 'LIVE' : status === 'reconnecting' ? 'Reconnecting...' : 'Offline';

  return (
    <Badge variant={variant} aria-live="polite" className="uppercase tracking-wider">
      <LiveDot active={status === 'live'} />
      {label}
    </Badge>
  );
}
