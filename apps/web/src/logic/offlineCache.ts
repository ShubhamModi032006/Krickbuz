import { scoreboard, type Ball, type Scoreboard } from '@krikbuzz/shared';

export interface OfflineMatchSnapshot {
  matchId: string;
  updatedAt: string;
  scoreboard: Scoreboard;
  balls: Ball[];
}

const STORAGE_PREFIX = 'krikbuzz:offline:';
const MAX_CACHED_BALLS = 60;

export function saveOfflineSnapshot(
  matchId: string,
  balls: readonly Ball[],
  updatedAt: string = new Date().toISOString()
): void {
  if (typeof window === 'undefined' || !window.localStorage || balls.length === 0) {
    return;
  }
  const recentBalls = balls.slice(-MAX_CACHED_BALLS);
  const latest = recentBalls[recentBalls.length - 1]!;
  const snapshot: OfflineMatchSnapshot = {
    matchId,
    updatedAt,
    scoreboard: scoreboard(balls, latest.innings, latest.round),
    balls: recentBalls,
  };
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${matchId}`, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

export function readOfflineSnapshot(matchId: string): OfflineMatchSnapshot | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${matchId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OfflineMatchSnapshot>;
    if (
      !parsed ||
      parsed.matchId !== matchId ||
      typeof parsed.updatedAt !== 'string' ||
      !Array.isArray(parsed.balls) ||
      !parsed.scoreboard
    ) {
      return null;
    }
    return parsed as OfflineMatchSnapshot;
  } catch {
    return null;
  }
}
