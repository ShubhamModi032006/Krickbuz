import type { ReactNode } from 'react';
import { Button } from '../primitives/Button';
import { ConnectionBadge, type UiConnectionStatus } from './ConnectionBadge';
import { OfflineBanner } from './OfflineBanner';
import { ThemeToggle } from './ThemeToggle';

export interface AppShellUser {
  name: string;
}

export interface AppShellProps {
  children: ReactNode;
  connectionStatus?: UiConnectionStatus;
  isOnline?: boolean;
  lastUpdated?: string | null;
  user?: AppShellUser | null;
  sessionExpired?: boolean;
  onLogout?: () => void;
  onDismissExpired?: () => void;
  renderLink: (props: { to: string; className?: string; children: ReactNode; onClick?: () => void }) => ReactNode;
}

export function AppShell({
  children,
  connectionStatus,
  isOnline = true,
  lastUpdated,
  user,
  sessionExpired,
  onLogout,
  onDismissExpired,
  renderLink,
}: AppShellProps) {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-base)] text-[var(--text-primary)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-[var(--primary)] focus:px-3 focus:py-2 focus:text-sm focus:font-bold focus:text-[var(--primary-ink)]"
      >
        Skip to content
      </a>

      <header className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:px-4">
          <div className="flex items-center gap-3 min-w-0">
            {renderLink({
              to: '/',
              className:
                'font-display text-lg sm:text-xl font-extrabold uppercase tracking-wider text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] rounded px-1 truncate',
              children: 'KRIKBUZZ LIVE',
            })}
            {connectionStatus && <ConnectionBadge status={connectionStatus} />}
          </div>

          <nav aria-label="Account and display" className="flex items-center gap-1.5 sm:gap-2">
            <ThemeToggle />
            {user ? (
              <>
                <span className="hidden sm:inline text-xs font-medium text-[var(--text-secondary)]">
                  {user.name}
                </span>
                <Button variant="secondary" size="sm" onClick={onLogout} className="min-h-[44px]">
                  Logout
                </Button>
              </>
            ) : (
              <>
                {renderLink({
                  to: '/login',
                  className:
                    'inline-flex min-h-[44px] items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-xs sm:text-sm font-semibold hover:border-[var(--primary)]',
                  children: 'Log in',
                })}
                {renderLink({
                  to: '/signup',
                  className:
                    'inline-flex min-h-[44px] items-center rounded-xl bg-[var(--primary)] px-3 text-xs sm:text-sm font-bold text-[var(--primary-ink)] hover:brightness-110',
                  children: 'Sign up',
                })}
              </>
            )}
          </nav>
        </div>
      </header>

      {!isOnline && <OfflineBanner lastUpdated={lastUpdated} />}

      {sessionExpired && (
        <div
          role="alert"
          className="border-b border-[var(--danger)] bg-[var(--danger)]/15 px-4 py-2 text-center text-xs sm:text-sm flex items-center justify-center gap-3"
        >
          <span>Your session expired. Please log in to post predictions or chat.</span>
          {renderLink({
            to: '/login',
            onClick: onDismissExpired,
            className: 'underline font-bold text-[var(--text-primary)]',
            children: 'Log in',
          })}
        </div>
      )}

      <main id="main-content" className="flex-1 mx-auto w-full max-w-7xl px-3 sm:px-4 py-4">
        {children}
      </main>

      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] py-3 text-center text-xs text-[var(--text-secondary)]">
        Krikbuzz Live · Retro Match Centre
      </footer>
    </div>
  );
}
