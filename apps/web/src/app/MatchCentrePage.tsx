import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BarChart3, MessageSquare, Radio, Sparkles, Target } from 'lucide-react';
import { scoreboard } from '@krikbuzz/shared';
import {
  AskPanel,
  BallFeed,
  BatterCard,
  BowlerCard,
  Button,
  ChatPanel,
  Drawer,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
  EmptyState,
  ErrorState,
  LeaderboardList,
  PanelSkeleton,
  PredictionPanel,
  ScoreHeader,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
  Toggle,
  WicketNotifyToggle,
} from '@krikbuzz/ui';
import { api, type ChatMessage, type InningsSummary, type LeaderboardEntry } from '../lib/api';
import {
  useAsk,
  useAuth,
  useChat,
  useLeaderboard,
  useOnlineStatus,
  usePredictions,
} from '../logic/hooks';
import { useWicketPush } from '../logic/useWicketPush';
import { useMatchSocket } from '../realtime/useMatchSocket';
import { AppLayout } from './AppLayout';

const LazyRunWorm = lazy(() =>
  import('@krikbuzz/ui/charts').then((m) => ({ default: m.RunWorm }))
);
const LazyOverBars = lazy(() =>
  import('@krikbuzz/ui/charts').then((m) => ({ default: m.OverBars }))
);

export function MatchCentrePage() {
  const { id: matchId = 'demo' } = useParams<{ id: string }>();
  const auth = useAuth();

  const [teams, setTeams] = useState<[string, string]>(['India', 'Australia']);
  const [liveTop, setLiveTop] = useState<LeaderboardEntry[] | null>(null);
  const [incomingChat, setIncomingChat] = useState<ChatMessage | null>(null);
  const [summaries, setSummaries] = useState<InningsSummary[]>([]);
  const [announceEveryBall, setAnnounceEveryBall] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [collapsedHeader, setCollapsedHeader] = useState(false);
  const [askDrawerOpen, setAskDrawerOpen] = useState(false);
  const [isTabletOrDesktop, setIsTabletOrDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(min-width: 768px)').matches
      : false
  );

  const lastAnnouncedSeqRef = useRef(0);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsTabletOrDesktop(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    const onScroll = () => {
      setCollapsedHeader(window.scrollY > 80);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleLeaderboard = useCallback((top: LeaderboardEntry[]) => {
    setLiveTop(top);
  }, []);

  const handleChat = useCallback((msg: ChatMessage) => {
    setIncomingChat(msg);
  }, []);

  const handleSummary = useCallback((summary: InningsSummary) => {
    setSummaries((prev) => {
      const exists = prev.some(
        (s) => s.round === summary.round && s.innings === summary.innings
      );
      return exists ? prev : [...prev, summary];
    });
  }, []);

  const { balls, loading, error, status, offlineUpdatedAt, retry } = useMatchSocket(matchId, {
    onLeaderboard: handleLeaderboard,
    onChat: handleChat,
    onSummary: handleSummary,
  });
  const isOnline = useOnlineStatus();
  const pushVm = useWicketPush(matchId);

  useEffect(() => {
    void api
      .getMatches()
      .then((res) => {
        const found = res.matches.find((m) => m.id === matchId);
        if (found) setTeams(found.teams);
      })
      .catch(() => undefined);

    void api
      .getSummaries(matchId)
      .then((res) => setSummaries(res.summaries))
      .catch(() => undefined);
  }, [matchId]);

  const currentRound = balls.length > 0 ? balls[balls.length - 1]!.round : 1;
  const currentInnings = balls.length > 0 ? balls[balls.length - 1]!.innings : 1;
  const sb = useMemo(
    () => scoreboard(balls, currentInnings, currentRound),
    [balls, currentInnings, currentRound]
  );

  const lastSeq = sb.lastBall?.seq ?? 0;

  const predVm = usePredictions(
    matchId,
    sb,
    lastSeq,
    (msg) => toast.success(msg),
    (msg) => toast.warning(msg)
  );
  const lbVm = useLeaderboard(matchId, liveTop);
  const chatVm = useChat(
    matchId,
    incomingChat,
    (msg) => toast.warning(msg),
    (msg) => toast.error(msg)
  );
  const askVm = useAsk(matchId);

  useEffect(() => {
    const last = sb.lastBall;
    if (!last || last.seq <= lastAnnouncedSeqRef.current) return;
    lastAnnouncedSeqRef.current = last.seq;

    const isBoundary = last.extras.type === null && (last.runs === 4 || last.runs === 6);
    const isOverComplete = last.legal && last.ball === 6;

    if (last.wicket) {
      setLiveAnnouncement(
        `Wicket! ${last.wicket.playerOut} out (${last.wicket.kind}). Score ${sb.runs} for ${sb.wickets} in ${sb.overs} overs.`
      );
    } else if (isBoundary) {
      setLiveAnnouncement(
        `${last.runs === 6 ? 'Six' : 'Four'} by ${last.batter}! Score ${sb.runs} for ${sb.wickets}.`
      );
    } else if (isOverComplete) {
      setLiveAnnouncement(
        `End of over ${last.over + 1}. Score ${sb.runs} for ${sb.wickets} in ${sb.overs} overs.`
      );
    } else if (announceEveryBall) {
      setLiveAnnouncement(
        `${last.over}.${last.ball}: ${last.runs} runs, ${last.batter}. Score ${sb.runs} for ${sb.wickets}.`
      );
    }
  }, [sb, announceEveryBall]);

  const loginCta = (
    <Link
      to="/login"
      className="inline-flex min-h-[44px] items-center rounded-xl bg-[var(--primary)] px-3 text-xs font-bold text-[var(--primary-ink)] shrink-0"
    >
      Log in
    </Link>
  );

  if (error?.kind === 'not_found') {
    return (
      <AppLayout connectionStatus="offline">
        <div className="mx-auto max-w-md py-8">
          <EmptyState
            title="Match not found"
            description={`We couldn't find match "${matchId}".`}
            action={
              <Link
                to="/"
                className="inline-flex min-h-[44px] items-center rounded-xl bg-[var(--primary)] px-4 text-sm font-bold text-[var(--primary-ink)]"
              >
                Back to Matches
              </Link>
            }
          />
        </div>
      </AppLayout>
    );
  }

  return (
    <AppLayout connectionStatus={status} lastUpdated={offlineUpdatedAt ?? sb.lastBall?.ts ?? null}>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      <div className="space-y-4 pb-24 md:pb-4">
        {error && <ErrorState message={error.message} onRetry={retry} />}

        {/* Mobile (<768px) sticky collapsing ScoreHeader + bottom Radix Tabs + Ask Drawer */}
        {!isTabletOrDesktop ? (
        <div className="space-y-3">
          <div className="sticky top-0 z-20 bg-[var(--bg-base)] pt-1 space-y-1.5">
            <ScoreHeader
              teams={teams}
              scoreboard={sb}
              round={currentRound}
              loading={loading}
              collapsed={collapsedHeader}
            />
            <div className="flex flex-wrap items-center justify-end gap-2">
              <WicketNotifyToggle
                enabled={pushVm.enabled}
                supported={pushVm.supported}
                serverEnabled={pushVm.serverEnabled}
                permission={pushVm.permission}
                loading={pushVm.loading}
                error={pushVm.error}
                onToggle={() => void pushVm.toggle()}
              />
              <Toggle
                pressed={announceEveryBall}
                onPressedChange={setAnnounceEveryBall}
                aria-label="Announce every ball"
                className="text-[11px] min-h-[36px]"
              >
                Announce every ball
              </Toggle>
            </div>
          </div>

          <Tabs defaultValue="live" className="w-full">
            <TabsContent value="live" className="space-y-3">
              <div className="grid grid-cols-1 gap-3">
                <BatterCard batters={sb.batters} />
                <BowlerCard bowlers={sb.bowlers} />
              </div>
              <BallFeed balls={balls} summaries={summaries} loading={loading} />
            </TabsContent>

            <TabsContent value="predict">
              <PredictionPanel
                openInfo={predVm.openInfo}
                myPredictions={predVm.myPreds}
                ballsLeftInOver={predVm.ballsLeftInOver}
                estSecondsLeft={predVm.estSecondsLeft}
                isLoggedIn={Boolean(auth.user)}
                loading={predVm.loading}
                submitting={predVm.submitting}
                disabled={!isOnline}
                disabledReason="Predictions are unavailable while offline."
                errorMsg={predVm.errorMsg}
                onSubmit={(b) => void predVm.submit(b)}
                loginCta={loginCta}
              />
            </TabsContent>

            <TabsContent value="table">
              <LeaderboardList
                entries={lbVm.entries}
                me={lbVm.me}
                currentUserId={auth.user?.id}
                loading={lbVm.loading}
                error={lbVm.error}
                onRetry={() => void lbVm.reload()}
              />
            </TabsContent>

            <TabsContent value="chat">
              <ChatPanel
                messages={chatVm.messages}
                currentUserId={auth.user?.id}
                isLoggedIn={Boolean(auth.user)}
                loading={chatVm.loading}
                loadError={chatVm.loadError}
                sending={chatVm.sending}
                disabled={!isOnline}
                disabledReason="Fan chat is unavailable while offline."
                cooldownSec={chatVm.cooldownSec}
                inlineError={chatVm.inlineError}
                onRetryLoad={() => void chatVm.reload()}
                onSend={chatVm.send}
                loginCta={loginCta}
              />
            </TabsContent>

            <TabsList
              aria-label="Mobile match sections"
              className="fixed bottom-0 inset-x-0 z-30 rounded-none border-x-0 border-b-0 grid grid-cols-4 bg-[var(--bg-surface)] pb-[env(safe-area-inset-bottom)]"
            >
              <TabsTrigger value="live" className="flex-col gap-0.5 rounded-none text-[11px]">
                <Radio className="h-4 w-4" />
                Live
              </TabsTrigger>
              <TabsTrigger value="predict" className="flex-col gap-0.5 rounded-none text-[11px]">
                <Target className="h-4 w-4" />
                Predict
              </TabsTrigger>
              <TabsTrigger value="table" className="flex-col gap-0.5 rounded-none text-[11px]">
                <BarChart3 className="h-4 w-4" />
                Table
              </TabsTrigger>
              <TabsTrigger value="chat" className="flex-col gap-0.5 rounded-none text-[11px]">
                <MessageSquare className="h-4 w-4" />
                Chat
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <Drawer open={askDrawerOpen} onOpenChange={setAskDrawerOpen}>
            <DrawerTrigger asChild>
              <Button
                variant="primary"
                aria-label="Open Ask the Match"
                className="fixed bottom-16 right-4 z-30 rounded-full shadow-xl"
              >
                <Sparkles className="h-4 w-4" />
                Ask
              </Button>
            </DrawerTrigger>
            <DrawerContent>
              <DrawerTitle className="sr-only">Ask the Match</DrawerTitle>
              <div className="overflow-y-auto pb-4">
                <AskPanel
                  loading={askVm.loading}
                  disabled={!isOnline}
                  disabledReason="Ask the match is unavailable while offline."
                  result={askVm.result}
                  error={askVm.error}
                  supportsVoice={askVm.supportsVoice}
                  supportsTts={askVm.supportsTts}
                  listening={askVm.listening}
                  readAloud={askVm.readAloud}
                  onToggleReadAloud={askVm.setReadAloud}
                  onStartVoice={askVm.startVoice}
                  onAsk={(q) => void askVm.ask(q)}
                />
              </div>
            </DrawerContent>
          </Drawer>
        </div>
        ) : (
        /* Tablet (768-1023px: 2 columns) & Desktop (>=1024px: 3-column broadcast layout) */
        <div className="grid grid-cols-12 gap-4 items-start">
          {/* Left column: Scorecard + Batters/Bowlers + Lazy Charts */}
          <div className="md:col-span-12 lg:col-span-4 space-y-3">
            <ScoreHeader teams={teams} scoreboard={sb} round={currentRound} loading={loading} />
            <div className="flex flex-wrap items-center justify-end gap-2">
              <WicketNotifyToggle
                enabled={pushVm.enabled}
                supported={pushVm.supported}
                serverEnabled={pushVm.serverEnabled}
                permission={pushVm.permission}
                loading={pushVm.loading}
                error={pushVm.error}
                onToggle={() => void pushVm.toggle()}
              />
              <Toggle
                pressed={announceEveryBall}
                onPressedChange={setAnnounceEveryBall}
                aria-label="Announce every ball"
              >
                Announce every ball
              </Toggle>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-1 gap-3">
              <BatterCard batters={sb.batters} />
              <BowlerCard bowlers={sb.bowlers} />
            </div>
            <div className="hidden lg:block space-y-3">
              <Suspense fallback={<PanelSkeleton />}>
                <LazyRunWorm balls={balls} />
                <LazyOverBars balls={balls} innings={currentInnings} />
              </Suspense>
            </div>
          </div>

          {/* Centre column: Ball Feed */}
          <div className="md:col-span-7 lg:col-span-4">
            <BallFeed balls={balls} summaries={summaries} loading={loading} />
          </div>

          {/* Right column: Predict / Table / Chat / Ask */}
          <div className="md:col-span-5 lg:col-span-4">
            <Tabs defaultValue="predict" className="space-y-3">
              <TabsList aria-label="Match centre tools" className="grid grid-cols-4 w-full">
                <TabsTrigger value="predict">Predict</TabsTrigger>
                <TabsTrigger value="table">Table</TabsTrigger>
                <TabsTrigger value="chat">Chat</TabsTrigger>
                <TabsTrigger value="ask">Ask</TabsTrigger>
              </TabsList>

              <TabsContent value="predict">
                <PredictionPanel
                  openInfo={predVm.openInfo}
                  myPredictions={predVm.myPreds}
                  ballsLeftInOver={predVm.ballsLeftInOver}
                  estSecondsLeft={predVm.estSecondsLeft}
                  isLoggedIn={Boolean(auth.user)}
                  loading={predVm.loading}
                  submitting={predVm.submitting}
                  disabled={!isOnline}
                  disabledReason="Predictions are unavailable while offline."
                  errorMsg={predVm.errorMsg}
                  onSubmit={(b) => void predVm.submit(b)}
                  loginCta={loginCta}
                />
              </TabsContent>

              <TabsContent value="table">
                <LeaderboardList
                  entries={lbVm.entries}
                  me={lbVm.me}
                  currentUserId={auth.user?.id}
                  loading={lbVm.loading}
                  error={lbVm.error}
                  onRetry={() => void lbVm.reload()}
                />
              </TabsContent>

              <TabsContent value="chat">
                <ChatPanel
                  messages={chatVm.messages}
                  currentUserId={auth.user?.id}
                  isLoggedIn={Boolean(auth.user)}
                  loading={chatVm.loading}
                  loadError={chatVm.loadError}
                  sending={chatVm.sending}
                  disabled={!isOnline}
                  disabledReason="Fan chat is unavailable while offline."
                  cooldownSec={chatVm.cooldownSec}
                  inlineError={chatVm.inlineError}
                  onRetryLoad={() => void chatVm.reload()}
                  onSend={chatVm.send}
                  loginCta={loginCta}
                />
              </TabsContent>

              <TabsContent value="ask">
                <AskPanel
                  loading={askVm.loading}
                  disabled={!isOnline}
                  disabledReason="Ask the match is unavailable while offline."
                  result={askVm.result}
                  error={askVm.error}
                  supportsVoice={askVm.supportsVoice}
                  supportsTts={askVm.supportsTts}
                  listening={askVm.listening}
                  readAloud={askVm.readAloud}
                  onToggleReadAloud={askVm.setReadAloud}
                  onStartVoice={askVm.startVoice}
                  onAsk={(q) => void askVm.ask(q)}
                />
              </TabsContent>
            </Tabs>
          </div>
        </div>
        )}
      </div>
    </AppLayout>
  );
}
