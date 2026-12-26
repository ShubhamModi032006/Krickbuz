import { cn } from '../lib/utils';

export function LiveDot({
  active = true,
  className,
}: {
  active?: boolean;
  className?: string;
}) {
  return (
    <span className={cn('relative inline-flex h-2 w-2 shrink-0', className)} aria-hidden="true">
      {active && (
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-75" />
      )}
      <span className="relative inline-flex h-2 w-2 rounded-full bg-current" />
    </span>
  );
}
