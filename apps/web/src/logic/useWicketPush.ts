import { useCallback, useEffect, useState } from 'react';
import { getApiBaseUrl } from '../lib/api';
import { getToken } from '../lib/auth';

const STORAGE_KEY = 'krikbuzz:wicket-push-enabled';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function useWicketPush(matchId: string) {
  const supported =
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window &&
    (window.isSecureContext || window.location.hostname === 'localhost');

  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [serverEnabled, setServerEnabled] = useState(false);
  const [permission, setPermission] = useState<'default' | 'granted' | 'denied'>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );
  const [enabled, setEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!supported) return;
    const base = getApiBaseUrl();
    fetch(`${base}/api/push/key`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { publicKey?: string | null; enabled?: boolean } | null) => {
        if (data?.enabled && data.publicKey) {
          setPublicKey(data.publicKey);
          setServerEnabled(true);
        }
      })
      .catch(() => undefined);
  }, [supported]);

  const toggle = useCallback(async () => {
    if (!supported || !publicKey || loading) return;
    setError(null);
    setLoading(true);
    const base = getApiBaseUrl();
    const token = getToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;

    try {
      const reg = await navigator.serviceWorker.ready;
      if (enabled) {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await fetch(`${base}/api/push/subscribe`, {
            method: 'DELETE',
            headers,
            body: JSON.stringify({ endpoint: sub.endpoint }),
          });
          await sub.unsubscribe();
        }
        setEnabled(false);
        window.localStorage.setItem(STORAGE_KEY, 'false');
      } else {
        const perm = await Notification.requestPermission();
        setPermission(perm);
        if (perm !== 'granted') {
          setError('Notification permission was not granted.');
          setLoading(false);
          return;
        }
        const sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
        });
        const res = await fetch(`${base}/api/push/subscribe`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            matchId,
            subscription: sub.toJSON(),
          }),
        });
        if (!res.ok) {
          throw new Error('Failed to save push subscription');
        }
        setEnabled(true);
        window.localStorage.setItem(STORAGE_KEY, 'true');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Push setup failed');
    } finally {
      setLoading(false);
    }
  }, [supported, publicKey, loading, enabled, matchId]);

  return { enabled, supported, serverEnabled, permission, loading, error, toggle };
}
