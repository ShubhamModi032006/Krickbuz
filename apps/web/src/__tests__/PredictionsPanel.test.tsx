import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Link } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { scoreboard } from '@krikbuzz/shared';
import { PredictionPanel } from '@krikbuzz/ui';
import { clearSession, setSession } from '../lib/auth';
import { usePredictions } from '../logic/hooks';

function PredictionsHarness() {
  const sb = scoreboard([], 1, 1);
  const vm = usePredictions('demo', sb, 0);
  return (
    <PredictionPanel
      openInfo={vm.openInfo}
      myPredictions={vm.myPreds}
      ballsLeftInOver={vm.ballsLeftInOver}
      estSecondsLeft={vm.estSecondsLeft}
      isLoggedIn={Boolean(window.localStorage.getItem('krikbuzz_auth_v1'))}
      loading={vm.loading}
      submitting={vm.submitting}
      errorMsg={vm.errorMsg}
      onSubmit={(b) => void vm.submit(b)}
      loginCta={<Link to="/login">Log in</Link>}
    />
  );
}

describe('PredictionsPanel + usePredictions', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearSession();
  });

  it('shows login CTA when logged out', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ round: 1, innings: 1, over: 1, open: true }),
      }))
    );

    render(
      <MemoryRouter>
        <PredictionsHarness />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getByText(/Log in to predict/i)).toBeInTheDocument());
  });

  it('renders open, submitted, locked, scored states and handles 409 OVER_LOCKED', async () => {
    setSession('tok', { id: 'u1', email: 'a@b.com', name: 'Fan', role: 'fan' });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ round: 1, innings: 1, over: 2, open: true }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ round: 1, predictions: [] }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 409,
        json: async () => ({ error: 'OVER_LOCKED', message: 'Locked' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ round: 1, innings: 1, over: 3, open: true }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          round: 1,
          predictions: [
            {
              round: 1,
              innings: 1,
              over: 0,
              bucket: '0-5',
              state: 'scored',
              points: 10,
              actualRuns: 4,
              lockedAt: '2026-01-01T00:00:00Z',
              scoredAt: '2026-01-01T00:01:00Z',
              createdAt: '2026-01-01T00:00:00Z',
            },
            {
              round: 1,
              innings: 1,
              over: 3,
              bucket: '6-10',
              state: 'open',
              points: 0,
              lockedAt: null,
              scoredAt: null,
              createdAt: '2026-01-01T00:02:00Z',
            },
          ],
        }),
      });

    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <PredictionsHarness />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByRole('button', { name: /Lock in/i })).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Lock in/i }));

    await waitFor(() => expect(screen.getByText(/Over already started/i)).toBeInTheDocument());
    await waitFor(() => expect(screen.getByText(/Submitted/i)).toBeInTheDocument());
    expect(screen.getByText(/\+10 pts/i)).toBeInTheDocument();
  });
});
