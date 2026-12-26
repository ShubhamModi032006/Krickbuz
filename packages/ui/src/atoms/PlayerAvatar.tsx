import { cn } from '../lib/utils';

function hashName(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) {
    h = (h * 33 + name.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

const AVATAR_SHADES = [
  'from-zinc-900 to-zinc-700 text-white',
  'from-neutral-800 to-neutral-600 text-white',
  'from-stone-900 to-stone-700 text-white',
];

function initials(name: string): string {
  const clean = name.replace(/\./g, ' ').trim().split(/\s+/);
  if (clean.length >= 2) {
    return `${clean[0]![0] ?? ''}${clean[clean.length - 1]![0] ?? ''}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

export function PlayerAvatar({
  name,
  size = 'sm',
  className,
}: {
  name: string;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const shade = AVATAR_SHADES[hashName(name) % AVATAR_SHADES.length]!;
  const sizeClass = size === 'md' ? 'h-8 w-8 text-xs' : 'h-6 w-6 text-[10px]';

  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-gradient-to-br font-bold',
        shade,
        sizeClass,
        className
      )}
    >
      {initials(name)}
    </span>
  );
}
