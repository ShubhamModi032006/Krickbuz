import { describe, expect, it } from 'vitest';
import { createInitialSimState, mulberry32, nextBall } from '../src/engine/simulator.js';

describe('Seeded match simulator', () => {
  it('produces an identical ball sequence for the same seed', () => {
    const runWithSeed = (seed: number) => {
      const rng = mulberry32(seed);
      let state = createInitialSimState('demo');
      const balls = [];
      for (let i = 0; i < 40; i++) {
        const res = nextBall(state, rng);
        balls.push(res.ball);
        state = res.nextState;
        if (state.matchEnded) break;
      }
      return balls;
    };

    const runA = runWithSeed(123456);
    const runB = runWithSeed(123456);
    const runC = runWithSeed(654321);

    expect(runA).toEqual(runB);
    expect(runA).not.toEqual(runC);
  });

  it('enforces invariants: no wicket on wide/noball, innings ends at 10 wickets or 20 overs', () => {
    const rng = mulberry32(99999);
    let state = createInitialSimState('demo');
    let innings1Balls = 0;
    let innings2Balls = 0;

    for (let i = 0; i < 500; i++) {
      const { ball, nextState } = nextBall(state, rng);

      if (!ball.legal) {
        expect(ball.wicket).toBeNull();
        expect(ball.extras.type === 'wide' || ball.extras.type === 'noball').toBe(true);
      }

      if (ball.innings === 1) {
        innings1Balls += 1;
      } else {
        innings2Balls += 1;
      }

      state = nextState;
      if (state.matchEnded) {
        break;
      }
    }

    expect(innings1Balls).toBeGreaterThan(0);
    expect(innings2Balls).toBeGreaterThan(0);
    expect(state.matchEnded).toBe(true);
    expect(state.innings).toBe(2);
    expect(state.wickets <= 10).toBe(true);
    expect(state.over <= 20).toBe(true);
  });
});
