import { WebSocket } from 'ws';

interface CliArgs {
  url: string;
  adminEmail?: string;
  adminPassword?: string;
}

interface CheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = { url: 'http://localhost:4000' };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = argv[i + 1];
    if (k === '--url' && v) {
      args.url = v.replace(/\/+$/, '');
      i++;
    } else if (k === '--admin-email' && v) {
      args.adminEmail = v;
      i++;
    } else if (k === '--admin-password' && v) {
      args.adminPassword = v;
      i++;
    }
  }
  return args;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const baseUrl = args.url;
  const wsBase = baseUrl.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:');
  const results: CheckResult[] = [];

  const record = (name: string, passed: boolean, detail: string) => {
    results.push({ name, passed, detail });
  };

  let fanToken = '';
  let lastWsSeq = 0;

  // 1. GET /api/health
  try {
    const res = await fetch(`${baseUrl}/api/health`);
    const body = (await res.json()) as Record<string, unknown>;
    const ok = res.status === 200 && body.status === 'ok' && Object.keys(body).length === 1;
    record('GET /api/health', ok, `status=${res.status} body=${JSON.stringify(body)}`);
  } catch (err) {
    record('GET /api/health', false, String(err));
  }

  // 2. Signup (fan role enforced even if role=admin sent) & Login
  const email = `smoke-${Date.now()}-${Math.floor(Math.random() * 10000)}@example.com`;
  const password = 'SmokePassword123!';
  try {
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, name: 'Smoke Fan', role: 'admin' }),
    });
    const signupBody = (await signupRes.json()) as {
      token?: string;
      user?: { role?: string; email?: string };
    };
    const signupOk =
      signupRes.status === 201 &&
      Boolean(signupBody.token) &&
      signupBody.user?.role === 'fan';
    record('POST /api/auth/signup (fan-only)', signupOk, `status=${signupRes.status} role=${signupBody.user?.role}`);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const loginBody = (await loginRes.json()) as { token?: string; user?: { id?: string } };
    fanToken = loginBody.token ?? '';
    record('POST /api/auth/login', loginRes.status === 200 && Boolean(fanToken), `status=${loginRes.status}`);
  } catch (err) {
    record('Auth signup/login', false, String(err));
  }

  // 3. GET /api/matches & GET /api/matches/demo/balls?since=...
  try {
    const matchesRes = await fetch(`${baseUrl}/api/matches`);
    const matchesBody = (await matchesRes.json()) as { matches?: Array<{ id: string }> };
    const hasDemo = Boolean(matchesBody.matches?.some((m) => m.id === 'demo'));
    record('GET /api/matches', matchesRes.status === 200 && hasDemo, `status=${matchesRes.status} hasDemo=${hasDemo}`);

    const ballsRes = await fetch(`${baseUrl}/api/matches/demo/balls?since=0`);
    const ballsBody = (await ballsRes.json()) as { balls?: Array<{ seq: number }> };
    const highRes = await fetch(`${baseUrl}/api/matches/demo/balls?since=999999999`);
    const highBody = (await highRes.json()) as { balls?: unknown[] };
    const ballsOk =
      ballsRes.status === 200 &&
      Array.isArray(ballsBody.balls) &&
      highRes.status === 200 &&
      Array.isArray(highBody.balls) &&
      highBody.balls.length === 0;
    record('GET /api/matches/demo/balls?since', ballsOk, `count=${ballsBody.balls?.length ?? 0}`);
  } catch (err) {
    record('Matches & balls', false, String(err));
  }

  // 4. WebSocket live ball + reconnect replay
  try {
    const seqs1 = await new Promise<number[]>((resolve, reject) => {
      const seen: number[] = [];
      const ws = new WebSocket(`${wsBase}/ws?matchId=demo&since=0`);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error(`Timeout waiting for live ball (received ${seen.length})`));
      }, 12000);

      ws.on('message', (data) => {
        const msg = JSON.parse(String(data)) as { type?: string; seq?: number };
        if (msg.type === 'ball' && typeof msg.seq === 'number') {
          seen.push(msg.seq);
          if (seen.length >= 2) {
            clearTimeout(timer);
            ws.close();
            resolve(seen);
          }
        }
      });
      ws.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    const inc1 = seqs1.every((s, idx) => idx === 0 || s > seqs1[idx - 1]!);
    lastWsSeq = seqs1[seqs1.length - 1] ?? 0;
    const reconnectSince = Math.max(0, lastWsSeq - 1);

    const seqs2 = await new Promise<number[]>((resolve, reject) => {
      const seen: number[] = [];
      const ws = new WebSocket(`${wsBase}/ws?matchId=demo&since=${reconnectSince}`);
      const timer = setTimeout(() => {
        ws.close();
        if (seen.length > 0) resolve(seen);
        else reject(new Error('Timeout on reconnect replay'));
      }, 6000);

      ws.on('message', (data) => {
        const msg = JSON.parse(String(data)) as { type?: string; seq?: number };
        if (msg.type === 'ball' && typeof msg.seq === 'number') {
          seen.push(msg.seq);
          if (seen[0] === lastWsSeq) {
            clearTimeout(timer);
            ws.close();
            resolve(seen);
          }
        }
      });
      ws.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    const wsOk = inc1 && seqs2.length > 0 && seqs2[0]! > reconnectSince;
    record(
      'WS /ws live + reconnect replay',
      wsOk,
      `initial=${seqs1.slice(-2).join(',')} reconnectSince=${reconnectSince} got=${seqs2[0]}`
    );
  } catch (err) {
    record('WS /ws live + reconnect replay', false, String(err));
  }

  // 5. Predictions (401, 400, 201, 409) & Leaderboard
  try {
    const unauthPred = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ innings: 1, over: 19, bucket: '6-10' }),
    });
    const badPred = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ innings: 1, over: 19, bucket: 'invalid' }),
    });

    const openRes = await fetch(`${baseUrl}/api/matches/demo/predictions/open`);
    const openBody = (await openRes.json()) as {
      innings: number;
      over: number;
      open: boolean;
    };

    let predCycleOk = unauthPred.status === 401 && badPred.status === 400;
    let detail = `unauth=${unauthPred.status} bad=${badPred.status}`;
    if (openBody.open) {
      const p1 = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${fanToken}`,
        },
        body: JSON.stringify({
          innings: openBody.innings,
          over: openBody.over,
          bucket: '6-10',
        }),
      });
      const p2 = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${fanToken}`,
        },
        body: JSON.stringify({
          innings: openBody.innings,
          over: openBody.over,
          bucket: '6-10',
        }),
      });
      predCycleOk = predCycleOk && p1.status === 201 && p2.status === 409;
      detail += ` create=${p1.status} dup=${p2.status}`;
    }
    record('POST /api/matches/demo/predictions', predCycleOk, detail);

    const lbRes = await fetch(`${baseUrl}/api/matches/demo/leaderboard`);
    const lbBody = (await lbRes.json()) as { leaderboard?: unknown[] };
    record(
      'GET /api/matches/demo/leaderboard',
      lbRes.status === 200 && Array.isArray(lbBody.leaderboard),
      `status=${lbRes.status}`
    );
  } catch (err) {
    record('Predictions & leaderboard', false, String(err));
  }

  // 6. Chat (201, 422 moderation, 429 rate limit on 6th within 10s)
  try {
    const okChat = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ text: 'Great match today!' }),
    });

    const badChat = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ text: 'you are a f.u.c.k.i.n.g idiot' }),
    });

    let got429 = false;
    for (let i = 0; i < 4; i++) {
      const r = await fetch(`${baseUrl}/api/matches/demo/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${fanToken}`,
        },
        body: JSON.stringify({ text: `Cheer ${i}` }),
      });
      if (r.status === 429) {
        got429 = true;
      }
    }
    const sixth = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ text: 'Sixth message' }),
    });
    if (sixth.status === 429) got429 = true;

    record(
      'POST /api/matches/demo/chat (201/422/429)',
      okChat.status === 201 && badChat.status === 422 && got429,
      `ok=${okChat.status} mod=${badChat.status} sixth=${sixth.status}`
    );
  } catch (err) {
    record('Chat 201/422/429', false, String(err));
  }

  // 7. Ask the match (answer + refusal)
  try {
    const askOk = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'What is the current score?' }),
    });
    const askOkBody = (await askOk.json()) as { answer?: string };

    const askRefuse = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Who will win the match?' }),
    });
    const askRefuseBody = (await askRefuse.json()) as { answer?: string; refused?: boolean };

    const ok =
      askOk.status === 200 &&
      typeof askOkBody.answer === 'string' &&
      askRefuse.status === 200 &&
      askRefuseBody.refused === true;
    record(
      'POST /api/matches/demo/ask',
      ok,
      `answerStatus=${askOk.status} refused=${String(askRefuseBody.refused)}`
    );
  } catch (err) {
    record('Ask the match', false, String(err));
  }

  // 8. POST /api/matches/demo/simulate (401, 403, optional 200 admin)
  try {
    const simUnauth = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ balls: 1 }),
    });
    const simFan = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ balls: 1 }),
    });

    let simAdminStatus: number | string = 'skipped';
    let adminOk = true;
    if (args.adminEmail && args.adminPassword) {
      const loginAdmin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: args.adminEmail, password: args.adminPassword }),
      });
      const adminBody = (await loginAdmin.json()) as { token?: string };
      const simAdmin = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminBody.token ?? ''}`,
        },
        body: JSON.stringify({ balls: 1 }),
      });
      simAdminStatus = simAdmin.status;
      adminOk = simAdmin.status === 200;
    }

    record(
      'POST /api/matches/demo/simulate (RBAC)',
      simUnauth.status === 401 && simFan.status === 403 && adminOk,
      `unauth=${simUnauth.status} fan=${simFan.status} admin=${simAdminStatus}`
    );
  } catch (err) {
    record('Simulate RBAC', false, String(err));
  }

  // Print table
  console.log('\n=== Krikbuzz Live Contract Smoke Test ===');
  console.log(`Target: ${baseUrl}\n`);
  for (const r of results) {
    const badge = r.passed ? 'PASS' : 'FAIL';
    console.log(`[${badge}] ${r.name.padEnd(40)} ${r.detail}`);
  }
  const failed = results.filter((r) => !r.passed).length;
  console.log(`\nSummary: ${results.length - failed}/${results.length} passed\n`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('Smoke test crashed:', err);
  process.exit(1);
});
