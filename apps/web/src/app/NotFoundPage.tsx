import { Link } from 'react-router-dom';
import { EmptyState } from '@krikbuzz/ui';
import { AppLayout } from './AppLayout';

export function NotFoundPage() {
  return (
    <AppLayout>
      <div className="mx-auto max-w-md py-8">
        <EmptyState
          title="404 — Page not found"
          description="The page you requested does not exist."
          action={
            <Link
              to="/"
              className="inline-flex min-h-[44px] items-center rounded-xl bg-[var(--primary)] px-4 text-sm font-bold text-[var(--primary-ink)]"
            >
              Back to Matches
            </Link>
          }
        />
      </div>
    </AppLayout>
  );
}
