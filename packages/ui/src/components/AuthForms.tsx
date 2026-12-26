import { useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '../primitives/Button';
import { Input } from '../primitives/Input';

export interface AuthFormProps {
  mode: 'login' | 'signup';
  fieldErrors?: Record<string, string>;
  serverError?: string | null;
  submitting?: boolean;
  onSubmit: (values: { name?: string; email: string; password: string }) => void;
  renderLink: (props: { to: string; className?: string; children: ReactNode }) => ReactNode;
}

export function AuthForm({
  mode,
  fieldErrors = {},
  serverError,
  submitting,
  onSubmit,
  renderLink,
}: AuthFormProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit(mode === 'signup' ? { name, email, password } : { email, password });
  };

  const prefix = mode;

  return (
    <div className="grid gap-6 md:grid-cols-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
      <div className="hidden md:flex flex-col justify-between bg-[var(--bg-elevated)] p-6 border-r border-[var(--border-subtle)]">
        <div className="space-y-2">
          <p className="font-display text-2xl font-extrabold uppercase tracking-wider">
            Krikbuzz Live
          </p>
          <p className="text-sm text-[var(--text-secondary)]">
            Sub-second ball-by-ball updates, over predictions, fan chat, and grounded match Q&amp;A.
          </p>
        </div>
        <svg viewBox="0 0 200 100" className="w-full max-w-[220px] text-[var(--text-secondary)]" fill="none" aria-hidden="true">
          <rect x="4" y="10" width="192" height="80" rx="8" stroke="currentColor" strokeWidth="2" />
          <circle cx="100" cy="50" r="24" stroke="currentColor" strokeWidth="2" strokeDasharray="4 4" />
          <line x1="100" y1="10" x2="100" y2="90" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </div>

      <div className="p-6">
        <h1 className="text-xl font-bold">
          {mode === 'login' ? 'Log in to Krikbuzz Live' : 'Sign up for Krikbuzz Live'}
        </h1>

        <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-4">
          {mode === 'signup' && (
            <div>
              <label htmlFor={`${prefix}-name`} className="block text-sm font-medium mb-1">
                Name
              </label>
              <Input
                id={`${prefix}-name`}
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-describedby={fieldErrors.name ? `${prefix}-name-err` : undefined}
              />
              {fieldErrors.name && (
                <p id={`${prefix}-name-err`} className="mt-1 text-xs text-[var(--danger)]">
                  {fieldErrors.name}
                </p>
              )}
            </div>
          )}

          <div>
            <label htmlFor={`${prefix}-email`} className="block text-sm font-medium mb-1">
              Email
            </label>
            <Input
              id={`${prefix}-email`}
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-describedby={fieldErrors.email ? `${prefix}-email-err` : undefined}
            />
            {fieldErrors.email && (
              <p id={`${prefix}-email-err`} className="mt-1 text-xs text-[var(--danger)]">
                {fieldErrors.email}
              </p>
            )}
          </div>

          <div>
            <label htmlFor={`${prefix}-password`} className="block text-sm font-medium mb-1">
              Password {mode === 'signup' ? '(min 6 chars)' : ''}
            </label>
            <Input
              id={`${prefix}-password`}
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-describedby={fieldErrors.password ? `${prefix}-password-err` : undefined}
            />
            {fieldErrors.password && (
              <p id={`${prefix}-password-err`} className="mt-1 text-xs text-[var(--danger)]">
                {fieldErrors.password}
              </p>
            )}
          </div>

          {serverError && (
            <p role="alert" className="text-sm text-[var(--danger)] font-medium">
              {serverError}
            </p>
          )}

          <Button type="submit" disabled={submitting} className="w-full">
            {submitting
              ? mode === 'login'
                ? 'Logging in...'
                : 'Creating account...'
              : mode === 'login'
                ? 'Log in'
                : 'Create account'}
          </Button>
        </form>

        <p className="mt-4 text-xs text-[var(--text-secondary)]">
          {mode === 'login' ? 'New fan? ' : 'Already have an account? '}
          {renderLink({
            to: mode === 'login' ? '/signup' : '/login',
            className: 'underline font-bold text-[var(--text-primary)]',
            children: mode === 'login' ? 'Create an account' : 'Log in',
          })}
        </p>
      </div>
    </div>
  );
}
