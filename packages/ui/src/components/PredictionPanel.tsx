import { useState, type FormEvent, type ReactNode } from 'react';
import type { PredictionBucket } from '@krikbuzz/shared';
import { PanelSkeleton } from '../atoms/Skeletons';
import { Badge } from '../primitives/Badge';
import { Button } from '../primitives/Button';

export interface UiPredictionItem {
  id?: string;
  round: number;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  state: 'open' | 'locked' | 'scored';
  points: number;
  actualRuns?: number;
}

export interface UiOpenOverInfo {
  round: number;
  innings: 1 | 2;
  over: number;
  open: boolean;
}

export interface PredictionPanelProps {
  openInfo: UiOpenOverInfo | null;
  myPredictions: readonly UiPredictionItem[];
  ballsLeftInOver: number;
  estSecondsLeft: number;
  isLoggedIn: boolean;
  loading?: boolean;
  submitting?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  errorMsg?: string | null;
  onSubmit: (bucket: PredictionBucket) => void;
  loginCta?: ReactNode;
}

const BUCKETS: Array<{ value: PredictionBucket; label: string; sub: string }> = [
  { value: '0-5', label: '0–5', sub: 'Tight over' },
  { value: '6-10', label: '6–10', sub: 'Balanced' },
  { value: '11+', label: '11+', sub: 'Big over' },
];

export function PredictionPanel({
  openInfo,
  myPredictions,
  ballsLeftInOver,
  estSecondsLeft,
  isLoggedIn,
  loading,
  submitting,
  disabled,
  disabledReason,
  errorMsg,
  onSubmit,
  loginCta,
}: PredictionPanelProps) {
  const [selected, setSelected] = useState<PredictionBucket>('6-10');

  if (loading) {
    return <PanelSkeleton />;
  }

  const targetPred = openInfo
    ? myPredictions.find(
        (p) =>
          p.round === openInfo.round &&
          p.innings === openInfo.innings &&
          p.over === openInfo.over
      )
    : undefined;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit(selected);
  };

  return (
    <div className="space-y-4">
      <section
        aria-label="Predict next over"
        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold">Over Prediction</h2>
          {openInfo?.open && (
            <Badge variant="default" className="tabular-nums">
              Inn {openInfo.innings} · Over {openInfo.over}
            </Badge>
          )}
        </div>

        {!openInfo || !openInfo.open ? (
          <p className="text-sm text-[var(--text-secondary)]">
            No open overs right now. Predictions open when the next round starts.
          </p>
        ) : (
          <>
            <p className="text-xs text-[var(--text-secondary)] tabular-nums">
              Locks when over {openInfo.over} starts:{' '}
              <strong className="text-[var(--text-primary)]">
                {ballsLeftInOver} {ballsLeftInOver === 1 ? 'ball' : 'balls'} left (~{estSecondsLeft}s)
              </strong>
            </p>

            {errorMsg && (
              <p role="alert" className="text-xs text-[var(--danger)] font-medium">
                {errorMsg}
              </p>
            )}

            {disabled ? (
              <div
                role="status"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs text-[var(--text-secondary)]"
              >
                {disabledReason ?? 'Predictions are unavailable while offline.'}
              </div>
            ) : !isLoggedIn ? (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-sm flex items-center justify-between gap-2">
                <span>Log in to predict over runs and earn points.</span>
                {loginCta}
              </div>
            ) : targetPred ? (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-sm flex items-center justify-between gap-2">
                <span>
                  Your pick for Over {targetPred.over}:{' '}
                  <strong className="font-display text-base">{targetPred.bucket}</strong>
                </span>
                <Badge variant={targetPred.state === 'scored' && targetPred.points > 0 ? 'primary' : 'default'}>
                  {targetPred.state === 'open'
                    ? 'Submitted'
                    : targetPred.state === 'locked'
                      ? 'Over already started'
                      : `Scored: +${targetPred.points} pts`}
                </Badge>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3">
                <fieldset>
                  <legend className="text-xs font-medium text-[var(--text-secondary)] mb-2">
                    How many runs in Over {openInfo.over}?
                  </legend>
                  <div className="grid grid-cols-3 gap-2">
                    {BUCKETS.map((b) => {
                      const active = selected === b.value;
                      return (
                        <label
                          key={b.value}
                          className={`min-h-[56px] flex flex-col items-center justify-center rounded-xl border px-2 py-2 cursor-pointer transition-all ${
                            active
                              ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-ink)]'
                              : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--primary)]'
                          }`}
                        >
                          <input
                            type="radio"
                            name="prediction-bucket"
                            value={b.value}
                            checked={active}
                            onChange={() => setSelected(b.value)}
                            className="sr-only"
                          />
                          <span className="font-display text-lg font-extrabold leading-none">
                            {b.label}
                          </span>
                          <span className="text-[10px] opacity-80 mt-0.5">{b.sub}</span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>

                <Button type="submit" disabled={submitting} className="w-full">
                  {submitting ? 'Submitting...' : `Lock in ${selected}`}
                </Button>
              </form>
            )}
          </>
        )}
      </section>

      {isLoggedIn && (
        <section
          aria-label="My predictions"
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2"
        >
          <h3 className="text-sm font-bold">My Predictions (Round {openInfo?.round ?? 1})</h3>
          {myPredictions.length === 0 ? (
            <p className="text-xs text-[var(--text-secondary)]">No predictions yet this round.</p>
          ) : (
            <ul className="space-y-1.5 text-xs">
              {myPredictions.map((p) => (
                <li
                  key={`${p.round}-${p.innings}-${p.over}`}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 tabular-nums"
                >
                  <span>
                    Inn {p.innings} · Over {p.over} — <strong>{p.bucket}</strong>
                  </span>
                  <span className="font-semibold">
                    {p.state === 'scored'
                      ? `${p.actualRuns ?? 0} runs · +${p.points} pts`
                      : p.state === 'locked'
                        ? 'Locked'
                        : 'Open'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
