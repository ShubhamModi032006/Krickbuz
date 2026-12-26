import { cn } from '../lib/utils';

function hashName(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) {
    h = (h * 31 + name.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

const RETRO_GRADIENTS = [
  'from-zinc-900 to-zinc-700 text-zinc-50 border-zinc-400',
  'from-zinc-800 to-neutral-600 text-zinc-50 border-zinc-300',
  'from-neutral-900 to-stone-700 text-stone-50 border-stone-400',
  'from-stone-800 to-zinc-700 text-zinc-50 border-zinc-400',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
  }
  return name.slice(0, 3).toUpperCase();
}

export function TeamBadge({
  name,
  size = 'md',
  className,
}: {
  name: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const gradient = RETRO_GRADIENTS[hashName(name) % RETRO_GRADIENTS.length]!;
  const sizeClass =
    size === 'sm'
      ? 'h-7 w-7 text-[10px]'
      : size === 'lg'
        ? 'h-11 w-11 text-sm'
        : 'h-9 w-9 text-xs';

  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-lg border bg-gradient-to-br font-display font-bold tracking-wider',
        gradient,
        sizeClass,
        className
      )}
    >
      {getInitials(name)}
    </span>
  );
}
