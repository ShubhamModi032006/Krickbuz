import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LoginBodySchema, SignupBodySchema } from '@krikbuzz/shared';
import { AuthForm } from '@krikbuzz/ui';
import { api, ApiError } from '../lib/api';
import { setSession } from '../lib/auth';
import { AppLayout } from './AppLayout';

export function LoginPage() {
  const navigate = useNavigate();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (values: { email: string; password: string }) => {
    setServerError(null);
    const parsed = LoginBodySchema.safeParse(values);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        errs[String(issue.path[0] ?? 'form')] = issue.message;
      }
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await api.login(parsed.data);
      setSession(res.token, res.user);
      navigate('/match/demo');
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : 'Login failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppLayout>
      <div className="mx-auto max-w-3xl py-4">
        <AuthForm
          mode="login"
          fieldErrors={fieldErrors}
          serverError={serverError}
          submitting={submitting}
          onSubmit={(vals) => void handleSubmit(vals)}
          renderLink={({ to, className, children }) => (
            <Link to={to} className={className}>
              {children}
            </Link>
          )}
        />
      </div>
    </AppLayout>
  );
}

export function SignupPage() {
  const navigate = useNavigate();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (values: { name?: string; email: string; password: string }) => {
    setServerError(null);
    const parsed = SignupBodySchema.safeParse(values);
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        errs[String(issue.path[0] ?? 'form')] = issue.message;
      }
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setSubmitting(true);
    try {
      const res = await api.signup(parsed.data);
      setSession(res.token, res.user);
      navigate('/match/demo');
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : 'Signup failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppLayout>
      <div className="mx-auto max-w-3xl py-4">
        <AuthForm
          mode="signup"
          fieldErrors={fieldErrors}
          serverError={serverError}
          submitting={submitting}
          onSubmit={(vals) => void handleSubmit(vals)}
          renderLink={({ to, className, children }) => (
            <Link to={to} className={className}>
              {children}
            </Link>
          )}
        />
      </div>
    </AppLayout>
  );
}
