import * as TogglePrimitive from '@radix-ui/react-toggle';
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from 'react';
import { cn } from '../lib/utils';

export const Toggle = forwardRef<
  ElementRef<typeof TogglePrimitive.Root>,
  ComponentPropsWithoutRef<typeof TogglePrimitive.Root>
>(({ className, ...props }, ref) => (
  <TogglePrimitive.Root
    ref={ref}
    className={cn(
      'inline-flex min-h-[36px] items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] data-[state=on]:border-[var(--primary)] data-[state=on]:bg-[var(--primary)]/15 data-[state=on]:text-[var(--primary)]',
      className
    )}
    {...props}
  />
));
Toggle.displayName = 'Toggle';
