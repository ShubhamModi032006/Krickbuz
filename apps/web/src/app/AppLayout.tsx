import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AppShell, type UiConnectionStatus } from '@krikbuzz/ui';
import { clearSession, dismissExpiredNotice } from '../lib/auth';
import { useAuth, useOnlineStatus } from '../logic/hooks';

export function AppLayout({
  children,
  connectionStatus,
  lastUpdated,
}: {
  children: ReactNode;
  connectionStatus?: UiConnectionStatus;
  lastUpdated?: string | null;
}) {
  const auth = useAuth();
  const isOnline = useOnlineStatus();

  return (
    <AppShell
      connectionStatus={connectionStatus}
      isOnline={isOnline}
      lastUpdated={lastUpdated}
      user={auth.user ? { name: auth.user.name } : null}
      sessionExpired={auth.expiredNotice}
      onLogout={() => clearSession(false)}
      onDismissExpired={() => dismissExpiredNotice()}
      renderLink={({ to, className, children: linkChildren, onClick }) => (
        <Link to={to} className={className} onClick={onClick}>
          {linkChildren}
        </Link>
      )}
    >
      {children}
    </AppShell>
  );
}
