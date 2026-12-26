import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'jest-axe';
import { describe, expect, it, vi } from 'vitest';
import {
  AskPanel,
  AuthForm,
  BallFeed,
  BatterCard,
  BowlerCard,
  ChatPanel,
  FIXTURE_BALLS,
  FIXTURE_CHAT,
  FIXTURE_LEADERBOARD,
  FIXTURE_PREDICTIONS,
  FIXTURE_SCOREBOARD,
  FIXTURE_TEAMS,
  LeaderboardList,
  MatchCard,
  PredictionPanel,
  ScoreHeader,
} from '../index';

describe('U3 Match-Centre Components', () => {
  it('renders ScoreHeader, BatterCard, BowlerCard, and BallFeed without axe violations', async () => {
    const { container } = render(
      <div>
        <ScoreHeader teams={FIXTURE_TEAMS} scoreboard={FIXTURE_SCOREBOARD} round={1} />
        <BatterCard batters={FIXTURE_SCOREBOARD.batters} />
        <BowlerCard bowlers={FIXTURE_SCOREBOARD.bowlers} />
        <BallFeed
          balls={FIXTURE_BALLS}
          summaries={[
            {
              matchId: 'demo',
              round: 1,
              innings: 1,
              headline: 'India 14/1 (0.5 ov)',
              highlights: ['H1', 'H2', 'H3'],
            },
          ]}
        />
      </div>
    );

    expect(screen.getByText('(0.5 ov)')).toBeInTheDocument();
    expect(screen.getByText(/Sharma crunches Starc/i)).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('renders PredictionPanel, LeaderboardList, ChatPanel, AskPanel, MatchCard, AuthForm', async () => {
    const onSubmitPred = vi.fn();
    const onAsk = vi.fn();
    const user = userEvent.setup();

    const { container } = render(
      <div>
        <PredictionPanel
          openInfo={{ round: 1, innings: 1, over: 2, open: true }}
          myPredictions={FIXTURE_PREDICTIONS}
          ballsLeftInOver={1}
          estSecondsLeft={3}
          isLoggedIn={true}
          onSubmit={onSubmitPred}
        />
        <LeaderboardList entries={FIXTURE_LEADERBOARD} currentUserId="u1" />
        <ChatPanel
          messages={FIXTURE_CHAT}
          currentUserId="u1"
          isLoggedIn={true}
          onSend={() => true}
        />
        <AskPanel
          onAsk={onAsk}
          result={{
            answer: 'India is 14/1.',
            refused: false,
            grounding: { tool: 'currentScore', args: {} },
          }}
        />
        <MatchCard
          id="demo"
          teams={FIXTURE_TEAMS}
          status="live"
          score={{ runs: 14, wickets: 1, overs: '0.5', runRate: 16.8 }}
          renderLink={({ to, className, children }) => (
            <a href={to} className={className}>
              {children}
            </a>
          )}
        />
        <AuthForm
          mode="login"
          onSubmit={() => undefined}
          renderLink={({ to, className, children }) => (
            <a href={to} className={className}>
              {children}
            </a>
          )}
        />
      </div>
    );

    await user.click(screen.getByRole('button', { name: /Lock in/i }));
    expect(onSubmitPred).toHaveBeenCalledTimes(1);
    expect(screen.getByText('India is 14/1.')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });
});
