import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Ball } from '@krikbuzz/shared';

interface OverPoint {
  over: number;
  label: string;
  runs: number;
  cumulative: number;
  wickets: number;
}

function buildOverSeries(balls: readonly Ball[], innings: 1 | 2): OverPoint[] {
  const byOver = new Map<number, { runs: number; wickets: number }>();
  for (const b of balls) {
    if (b.innings !== innings) continue;
    const entry = byOver.get(b.over) ?? { runs: 0, wickets: 0 };
    entry.runs += b.runs;
    if (b.wicket) entry.wickets += 1;
    byOver.set(b.over, entry);
  }
  const overs = Array.from(byOver.keys()).sort((a, b) => a - b);
  let cumulative = 0;
  return overs.map((over) => {
    const e = byOver.get(over)!;
    cumulative += e.runs;
    return {
      over,
      label: `Ov ${over + 1}`,
      runs: e.runs,
      cumulative,
      wickets: e.wickets,
    };
  });
}

export function RunWorm({ balls }: { balls: readonly Ball[] }) {
  const data = useMemo(() => {
    const inn1 = buildOverSeries(balls, 1);
    const inn2 = buildOverSeries(balls, 2);
    const maxLen = Math.max(inn1.length, inn2.length);
    return Array.from({ length: maxLen }, (_, i) => ({
      label: `Ov ${i + 1}`,
      inn1: inn1[i]?.cumulative ?? null,
      inn2: inn2[i]?.cumulative ?? null,
    }));
  }, [balls]);

  return (
    <section
      aria-label="Run worm chart"
      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 space-y-2"
    >
      <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
        Run Worm
      </h2>
      {data.length === 0 ? (
        <p className="text-xs text-[var(--text-secondary)] py-6 text-center">No overs bowled yet.</p>
      ) : (
        <>
          <div className="h-40 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--text-secondary)' }} />
                <YAxis tick={{ fontSize: 10, fill: 'var(--text-secondary)' }} width={30} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    fontSize: 12,
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="inn1"
                  name="Innings 1"
                  stroke="var(--primary)"
                  strokeWidth={2}
                  dot={false}
                />
                <Line
                  type="monotone"
                  dataKey="inn2"
                  name="Innings 2"
                  stroke="var(--text-secondary)"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <table className="sr-only">
            <caption>Cumulative runs per over</caption>
            <thead>
              <tr>
                <th>Over</th>
                <th>Innings 1</th>
                <th>Innings 2</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.label}>
                  <td>{d.label}</td>
                  <td>{d.inn1 ?? '-'}</td>
                  <td>{d.inn2 ?? '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

export function OverBars({
  balls,
  innings,
}: {
  balls: readonly Ball[];
  innings: 1 | 2;
}) {
  const data = useMemo(() => buildOverSeries(balls, innings), [balls, innings]);

  return (
    <section
      aria-label="Runs per over chart"
      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 space-y-2"
    >
      <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
        Runs Per Over (Inn {innings})
      </h2>
      {data.length === 0 ? (
        <p className="text-xs text-[var(--text-secondary)] py-6 text-center">No overs bowled yet.</p>
      ) : (
        <>
          <div className="h-36 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--text-secondary)' }} />
                <YAxis tick={{ fontSize: 10, fill: 'var(--text-secondary)' }} width={28} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="runs" name="Runs" fill="var(--primary)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <table className="sr-only">
            <caption>Runs and wickets per over</caption>
            <thead>
              <tr>
                <th>Over</th>
                <th>Runs</th>
                <th>Wickets</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.label}>
                  <td>{d.label}</td>
                  <td>{d.runs}</td>
                  <td>{d.wickets}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
