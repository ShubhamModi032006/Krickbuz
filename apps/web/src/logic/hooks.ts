import { useCallback, useEffect, useRef, useState } from 'react';
import type { PredictionBucket, Scoreboard } from '@krikbuzz/shared';
import {
  api,
  ApiError,
  type AskResponse,
  type ChatMessage,
  type LeaderboardEntry,
  type MyPredictionItem,
  type OpenPredictionInfo,
} from '../lib/api';
import { getAuthState, subscribeAuth, type AuthState } from '../lib/auth';

export function useAuth(): AuthState {
  const [auth, setAuth] = useState<AuthState>(getAuthState);
  useEffect(() => subscribeAuth(setAuth), []);
  return auth;
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);
  return isOnline;
}

export function usePredictions(
  matchId: string,
  sb: Scoreboard,
  lastSeq: number,
  onSuccessToast?: (msg: string) => void,
  onWarnToast?: (msg: string) => void
) {
  const auth = useAuth();
  const [openInfo, setOpenInfo] = useState<OpenPredictionInfo | null>(null);
  const [myPreds, setMyPreds] = useState<MyPredictionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const openRes = await api.getOpenPrediction(matchId);
      setOpenInfo(openRes);
      if (auth.user) {
        const meRes = await api.getMyPredictions(matchId);
        setMyPreds(meRes.predictions);
      } else {
        setMyPreds([]);
      }
    } catch (err) {
      if (err instanceof ApiError && err.kind !== 'unauthorized') {
        setErrorMsg(err.message);
      }
    } finally {
      setLoading(false);
    }
  }, [matchId, auth.user]);

  useEffect(() => {
    void loadData();
  }, [loadData, lastSeq]);

  const submit = useCallback(
    async (bucket: PredictionBucket) => {
      if (!openInfo || !openInfo.open) return;
      setSubmitting(true);
      setErrorMsg(null);
      try {
        await api.createPrediction(matchId, {
          innings: openInfo.innings,
          over: openInfo.over,
          bucket,
        });
        onSuccessToast?.(`Prediction saved for Over ${openInfo.over}: ${bucket}`);
        await loadData();
      } catch (err) {
        if (err instanceof ApiError) {
          if (err.code === 'OVER_LOCKED') {
            setErrorMsg('Over already started — prediction locked.');
            onWarnToast?.('Over already started');
            await loadData();
          } else if (err.code === 'ALREADY_PREDICTED') {
            setErrorMsg('You already submitted a prediction for this over.');
            await loadData();
          } else {
            setErrorMsg(err.message);
          }
        } else {
          setErrorMsg('Could not submit prediction.');
        }
      } finally {
        setSubmitting(false);
      }
    },
    [matchId, openInfo, loadData, onSuccessToast, onWarnToast]
  );

  const ballsLeftInOver = 6 - (sb.legalBalls % 6);
  const estSecondsLeft = ballsLeftInOver * 3;

  return {
    openInfo,
    myPreds,
    ballsLeftInOver,
    estSecondsLeft,
    loading,
    submitting,
    errorMsg,
    submit,
  };
}

export function useLeaderboard(matchId: string, liveTop: LeaderboardEntry[] | null) {
  const auth = useAuth();
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [me, setMe] = useState<LeaderboardEntry | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await api.getLeaderboard(matchId, 50);
      setEntries(res.leaderboard);
      setMe(res.me);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load leaderboard.');
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (liveTop) {
      setEntries(liveTop);
      if (auth.user) {
        const found = liveTop.find((e) => e.userId === auth.user!.id);
        if (found) setMe(found);
      }
    }
  }, [liveTop, auth.user]);

  return { entries, me, loading, error, reload: load };
}

export function useChat(
  matchId: string,
  incomingMessage: ChatMessage | null,
  onWarnToast?: (msg: string) => void,
  onErrorToast?: (msg: string) => void
) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);
  const seenIdsRef = useRef(new Set<string>());

  const load = useCallback(async () => {
    try {
      setLoadError(null);
      const res = await api.getChat(matchId, 50);
      seenIdsRef.current = new Set(res.messages.map((m) => m.id));
      setMessages(res.messages);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : 'Failed to load chat.');
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!incomingMessage || !incomingMessage.id) return;
    if (seenIdsRef.current.has(incomingMessage.id)) return;
    seenIdsRef.current.add(incomingMessage.id);
    setMessages((prev) => [...prev, incomingMessage]);
  }, [incomingMessage]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const t = setInterval(() => {
      setCooldownSec((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldownSec]);

  const send = useCallback(
    async (text: string): Promise<boolean> => {
      setSending(true);
      setInlineError(null);
      try {
        const res = await api.postChat(matchId, text);
        if (!seenIdsRef.current.has(res.message.id)) {
          seenIdsRef.current.add(res.message.id);
          setMessages((prev) => [...prev, res.message]);
        }
        return true;
      } catch (err) {
        if (err instanceof ApiError) {
          if (err.kind === 'rate_limit') {
            const secs = Math.max(1, Math.ceil((err.extra?.retryAfterMs ?? 10_000) / 1000));
            setCooldownSec(secs);
            setInlineError(`Rate limit reached. Try again in ${secs}s.`);
            onWarnToast?.(`Slow down! Wait ${secs}s.`);
          } else if (err.kind === 'moderation') {
            setInlineError('That message was blocked by moderation.');
            onErrorToast?.('Message blocked by moderation');
          } else {
            setInlineError(err.message);
          }
        } else {
          setInlineError('Could not send message.');
        }
        return false;
      } finally {
        setSending(false);
      }
    },
    [matchId, onWarnToast, onErrorToast]
  );

  return { messages, loading, loadError, sending, inlineError, cooldownSec, reload: load, send };
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
}

function getSpeechCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, unknown>;
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return typeof ctor === 'function' ? (ctor as new () => SpeechRecognitionLike) : null;
}

export function useAsk(matchId: string) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AskResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [readAloud, setReadAloud] = useState(false);
  const [listening, setListening] = useState(false);

  const speechCtor = getSpeechCtor();
  const supportsVoice = speechCtor !== null;
  const supportsTts = typeof window !== 'undefined' && 'speechSynthesis' in window;

  const ask = useCallback(
    async (question: string) => {
      const trimmed = question.trim();
      if (!trimmed || loading) return;
      setLoading(true);
      setError(null);
      try {
        const res = await api.askMatch(matchId, { question: trimmed });
        setResult(res);
        if (readAloud && supportsTts) {
          window.speechSynthesis.cancel();
          window.speechSynthesis.speak(new SpeechSynthesisUtterance(res.answer));
        }
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Failed to ask the match.');
      } finally {
        setLoading(false);
      }
    },
    [matchId, loading, readAloud, supportsTts]
  );

  const startVoice = useCallback(() => {
    if (!speechCtor || listening) return;
    const rec = new speechCtor();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (ev) => {
      const transcript = ev.results[0]?.[0]?.transcript ?? '';
      if (transcript) {
        void ask(transcript);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  }, [speechCtor, listening, ask]);

  return {
    loading,
    result,
    error,
    readAloud,
    setReadAloud,
    listening,
    supportsVoice,
    supportsTts,
    ask,
    startVoice,
  };
}
