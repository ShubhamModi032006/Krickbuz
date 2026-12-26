import type { HTMLAttributes } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold tracking-wide',
  {
    variants: {
      variant: {
        default: 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)]',
        primary: 'border-[var(--primary)]/40 bg-[var(--primary)]/15 text-[var(--primary)]',
        accent: 'border-[var(--accent)]/40 bg-[var(--accent)]/15 text-[var(--accent)]',
        danger: 'border-[var(--danger)]/40 bg-[var(--danger)] text-[var(--danger-ink)]',
        info: 'border-[var(--info)]/40 bg-[var(--info)]/15 text-[var(--info)]',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
