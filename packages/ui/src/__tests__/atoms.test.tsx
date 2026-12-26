import { render, screen } from '@testing-library/react';
import { axe } from 'jest-axe';
import { describe, expect, it } from 'vitest';
import {
  BallChip,
  ConnectionBadge,
  EmptyState,
  ErrorState,
  FIXTURE_BALLS,
  OfflineBanner,
  OverStrip,
  PlayerAvatar,
  TeamBadge,
} from '../index';

describe('U2 Atoms & Shared States', () => {
  it('renders BallChip with explicit text labels for boundary, wide, and wicket', () => {
    const fourBall = FIXTURE_BALLS[0]!;
    const wideBall = FIXTURE_BALLS[2]!;
    const wicketBall = FIXTURE_BALLS[4]!;

    render(
      <div>
        <BallChip ball={fourBall} />
        <BallChip ball={wideBall} />
        <BallChip ball={wicketBall} />
      </div>
    );

    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByText('wd')).toBeInTheDocument();
    expect(screen.getByText('W')).toBeInTheDocument();
  });

  it('renders ConnectionBadge, OfflineBanner, TeamBadge, PlayerAvatar, EmptyState, ErrorState without axe violations', async () => {
    const { container } = render(
      <div>
        <TeamBadge name="India" />
        <PlayerAvatar name="V. Kohli" />
        <ConnectionBadge status="live" />
        <OfflineBanner lastUpdated="10:00 AM" />
        <OverStrip balls={FIXTURE_BALLS.slice(0, 3)} />
        <EmptyState title="Nothing here" description="Check back soon" />
        <ErrorState message="Failed to load" onRetry={() => undefined} />
      </div>
    );

    expect(screen.getByText('LIVE')).toBeInTheDocument();
    expect(screen.getByText(/Offline - showing last known score from 10:00 AM/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });
});
