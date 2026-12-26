import type { PublicUser } from '@krikbuzz/shared';

const STORAGE_KEY = 'krikbuzz_auth_v1';

export interface AuthState {
  token: string | null;
  user: PublicUser | null;
  expiredNotice: boolean;
}

type AuthListener = (state: AuthState) => void;

const listeners = new Set<AuthListener>();

function readStorage(): { token: string | null; user: PublicUser | null } {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { token: null, user: null };
    const parsed = JSON.parse(raw) as { token?: unknown; user?: unknown };
    if (typeof parsed.token === 'string' && parsed.user && typeof parsed.user === 'object') {
      return { token: parsed.token, user: parsed.user as PublicUser };
    }
  } catch {
    // Ignore storage errors
  }
  return { token: null, user: null };
}

let currentState: AuthState = {
  ...readStorage(),
  expiredNotice: false,
};

function notify(): void {
  for (const listener of listeners) {
    listener(currentState);
  }
}

export function getAuthState(): AuthState {
  return currentState;
}

export function getToken(): string | null {
  return currentState.token;
}

export function getUser(): PublicUser | null {
  return currentState.user;
}

export function setSession(token: string, user: PublicUser): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ token, user }));
  } catch {
    // Ignore storage quota errors
  }
  currentState = { token, user, expiredNotice: false };
  notify();
}

export function clearSession(expired = false): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
  currentState = { token: null, user: null, expiredNotice: expired };
  notify();
}

export function dismissExpiredNotice(): void {
  if (!currentState.expiredNotice) return;
  currentState = { ...currentState, expiredNotice: false };
  notify();
}

export function subscribeAuth(listener: AuthListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
