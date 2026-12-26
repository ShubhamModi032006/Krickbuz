import { WebSocket } from 'ws';

interface CliArgs {
  url: string;
  clients: number;
  duration: number;
  adminEmail?: string;
  adminPassword?: string;
  burst: number;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    url: 'ws://localhost:4000',
    clients: 50,
    duration: 15,
    burst: 0,
  };

  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    const val = argv[i + 1];
    if (key === '--url' && val) {
      args.url = val;
      i++;
    } else if (key === '--clients' && val) {
      args.clients = Number.parseInt(val, 10);
      i++;
    } else if (key === '--duration' && val) {
      args.duration = Number.parseInt(val, 10);
      i++;
    } else if (key === '--admin-email' && val) {
      args.adminEmail = val;
      i++;
    } else if (key === '--admin-password' && val) {
      args.adminPassword = val;
      i++;
    } else if (key === '--burst' && val) {
      args.burst = Number.parseInt(val, 10);
      i++;
    }
  }
  return args;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx]!;
}

interface ClientTracker {
  id: number;
  ws: WebSocket;
  lastSeq: number;
  seenSeqs: number[];
  errors: string[];
  killedForReconnect: boolean;
  reconnected: boolean;
  reconnectFromSeq: number;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const httpBase = args.url.replace(/^ws:/, 'http:').replace(/^wss:/, 'https:');

  console.log(`Loadtest starting: url=${args.url}, clients=${args.clients}, duration=${args.duration}s`);

  // Fetch current scoreboard to get latest seq
  const ballsRes = await fetch(`${httpBase}/api/matches/demo/balls?since=0`);
  if (!ballsRes.ok) {
    throw new Error(`Failed to fetch initial balls: ${ballsRes.status}`);
  }
  const ballsJson = (await ballsRes.json()) as { balls: Array<{ seq: number }> };
  const startSince =
    ballsJson.balls.length > 0 ? ballsJson.balls[ballsJson.balls.length - 1]!.seq : 0;

  const clockLatencies: number[] = [];
  const seqTimes = new Map<number, number[]>();
  const trackers: ClientTracker[] = [];

  const attachClient = (id: number, since: number, tracker?: ClientTracker): Promise<ClientTracker> => {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${args.url}/ws?matchId=demo&since=${since}`);
      const state: ClientTracker = tracker ?? {
        id,
        ws,
        lastSeq: since,
        seenSeqs: [],
        errors: [],
        killedForReconnect: false,
        reconnected: false,
        reconnectFromSeq: since,
      };
      state.ws = ws;

      ws.on('message', (raw) => {
        const recvAt = Date.now();
        const msg = JSON.parse(raw.toString()) as {
          type: string;
          seq?: number;
          ts?: string;
        };
        if (msg.type === 'ball' && typeof msg.seq === 'number') {
          if (msg.seq <= state.lastSeq) {
            state.errors.push(`Duplicate/out-of-order seq ${msg.seq} (last=${state.lastSeq})`);
          } else if (state.lastSeq > 0 && msg.seq > state.lastSeq + 1) {
            state.errors.push(`Gap detected: jumped from ${state.lastSeq} to ${msg.seq}`);
          }
          state.lastSeq = msg.seq;
          state.seenSeqs.push(msg.seq);

          if (!state.killedForReconnect) {
            if (msg.ts) {
              const ballTime = Date.parse(msg.ts);
              if (!Number.isNaN(ballTime)) {
                clockLatencies.push(Math.max(0, recvAt - ballTime));
              }
            }
            let arr = seqTimes.get(msg.seq);
            if (!arr) {
              arr = [];
              seqTimes.set(msg.seq, arr);
            }
            arr.push(recvAt);
          }
        }
      });

      ws.once('open', () => resolve(state));
      ws.once('error', reject);
    });
  };

  for (let i = 0; i < args.clients; i++) {
    trackers.push(await attachClient(i, startSince));
  }
  console.log(`Connected ${trackers.length} clients (since=${startSince})`);

  // Optional admin burst
  if (args.adminEmail && args.adminPassword) {
    const loginRes = await fetch(`${httpBase}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: args.adminEmail, password: args.adminPassword }),
    });
    if (loginRes.ok) {
      const { token } = (await loginRes.json()) as { token: string };
      const burstCount = args.burst > 0 ? args.burst : 60;
      await fetch(`${httpBase}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ balls: burstCount }),
      });
      console.log(`Triggered admin burst of ${burstCount} balls`);
    }
  }

  // Mid-run reconnect test: kill 10 random clients after ~40% of duration
  const killCount = Math.min(10, trackers.length);
  const midMs = Math.max(1000, Math.floor((args.duration * 1000) * 0.4));
  await new Promise((r) => setTimeout(r, midMs));

  const victims = trackers.slice(0, killCount);
  for (const v of victims) {
    v.killedForReconnect = true;
    v.reconnectFromSeq = v.lastSeq;
    v.ws.terminate();
  }
  console.log(`Killed ${victims.length} clients for reconnect test; waiting 2.5s before reconnecting...`);

  await new Promise((r) => setTimeout(r, 2500));

  for (const v of victims) {
    await attachClient(v.id, v.reconnectFromSeq, v);
    v.reconnected = true;
  }
  console.log(`Reconnected ${victims.length} clients`);

  const remainingMs = Math.max(1000, args.duration * 1000 - midMs - 2500);
  await new Promise((r) => setTimeout(r, remainingMs));

  for (const t of trackers) {
    t.ws.close();
  }

  // Compute spread per seq (last - first)
  const spreads: number[] = [];
  for (const times of seqTimes.values()) {
    if (times.length >= 2) {
      const minT = Math.min(...times);
      const maxT = Math.max(...times);
      spreads.push(maxT - minT);
    }
  }

  clockLatencies.sort((a, b) => a - b);
  spreads.sort((a, b) => a - b);

  const clientErrors = trackers.flatMap((t) => t.errors.map((e) => `Client ${t.id}: ${e}`));
  const totalBallsReceived = trackers.reduce((acc, t) => acc + t.seenSeqs.length, 0);
  const reconnectPassed = victims.every((v) => v.reconnected && v.errors.length === 0);

  console.log('\n--- Load Test Results ---');
  console.log(`Total ball deliveries received: ${totalBallsReceived}`);
  console.log(
    `Clock latency (ms): p50=${percentile(clockLatencies, 50)}, p95=${percentile(clockLatencies, 95)}, p99=${percentile(clockLatencies, 99)}, max=${clockLatencies[clockLatencies.length - 1] ?? 0}`
  );
  console.log(
    `Fanout spread (ms): p50=${percentile(spreads, 50)}, p95=${percentile(spreads, 95)}, p99=${percentile(spreads, 99)}, max=${spreads[spreads.length - 1] ?? 0}`
  );
  console.log(`Reconnect test (${victims.length} clients): ${reconnectPassed ? 'PASS' : 'FAIL'}`);
  console.log(`Sequence errors: ${clientErrors.length}`);
  if (clientErrors.length > 0) {
    console.error(clientErrors.slice(0, 10).join('\n'));
  }

  const maxSpread = spreads[spreads.length - 1] ?? 0;
  const maxClock = clockLatencies[clockLatencies.length - 1] ?? 0;
  if (clientErrors.length > 0 || !reconnectPassed || maxSpread > 1000 || maxClock > 1000) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
