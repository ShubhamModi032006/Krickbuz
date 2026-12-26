import { render } from '@testing-library/react';
import { axe } from 'jest-axe';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { scoreboard } from '@krikbuzz/shared';
import { ChatPanel, ScoreHeader } from '@krikbuzz/ui';
import { LoginPage } from '../app/AuthPages';
import { MatchCentrePage } from '../app/MatchCentrePage';
import { setSession } from '../lib/auth';

describe('Accessibility (jest-axe)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('has no axe violations on ScoreHeader', async () => {
    const { container } = render(
      <ScoreHeader teams={['India', 'Australia']} scoreboard={scoreboard([], 1, 1)} round={1} />
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  it('has no axe violations on LoginPage', async () => {
    const { container } = render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  it('has no axe violations on ChatPanel', async () => {
    setSession('tok', { id: 'u1', email: 'a@b.com', name: 'Fan', role: 'fan' });

    const { container } = render(
      <ChatPanel
        messages={[]}
        currentUserId="u1"
        isLoggedIn={true}
        onSend={() => true}
      />
    );
    expect(await axe(container)).toHaveNoViolations();
  });

  it('has no axe violations on MatchCentrePage tabs', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          balls: [],
          matches: [],
          summaries: [],
          leaderboard: [],
          round: 1,
          innings: 1,
          over: 0,
          open: true,
        }),
      }))
    );
    vi.stubGlobal(
      'WebSocket',
      class {
        close() {}
      }
    );

    const { container } = render(
      <MemoryRouter>
        <MatchCentrePage />
      </MemoryRouter>
    );
    expect(await axe(container)).toHaveNoViolations();
  });
});
