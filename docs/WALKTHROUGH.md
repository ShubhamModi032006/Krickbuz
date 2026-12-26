# Krikbuzz Live — Walkthrough Speaker Notes

Use these notes for the live walkthrough and Q&A.

---

## 1. How a Reconnecting Fan Gets Missed Balls (No Gaps, No Duplicates)

- **Monotonic sequence numbers**: Every ball gets an integer `seq` (`1, 2, 3...`) assigned atomically in MongoDB via `counters.findOneAndUpdate({ _id: matchId }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' })`. The `(matchId, seq)` unique index guarantees uniqueness.
- **Connect with `since=N`**: The client connects to `/ws?matchId=demo&since=<lastSeq>`.
- **3-step race-free replay in `WebSocketHub` (`apps/api/src/realtime/hub.ts`)**:
  1. **Subscribe & buffer first**: Before reading MongoDB, the socket is registered in `"buffering"` mode and subscribed to `match:<id>:balls`. Any live ball arriving during replay is pushed into the socket's buffer.
  2. **Replay**: The server sends `{"type":"hello","matchId":"demo","lastSeq":latestSeq}`, then replays `seq > since` from the **in-memory 500-ball ring buffer** (if covered) or MongoDB in chunks of 500.
  3. **Flush & switch to live**: The buffer is sorted by `seq`, every ball with `seq <= lastSent` is skipped (deduped), and the socket flips to `"live"` mode.
- **Live gap detection**: If a live message ever arrives with `seq > lastSent + 1` (e.g., dropped pub/sub), both the hub (`fillGap`) and the client (`useMatchSocket` calling `GET /api/matches/:id/balls?since=lastSeq`) fetch the missing range before rendering.
- **DB reset / `resync`**: If `since > latestSeq` (e.g., database reset), the server sends `{"type":"resync","lastSeq":latestSeq}` and replays from `0`; the client resets its local state.
- **No sticky sessions needed**: Any API node can serve any reconnecting client because `seq` is in MongoDB and live balls fan out over Redis pub/sub (`match:<id>:balls`).

---

## 2. How the AI Is Stopped from Inventing Stats

- **No text-to-SQL, no raw DB access**: In **Ask the Match** (`apps/api/src/ai/ask.ts`), the LLM never sees MongoDB and never writes queries.
- **Tool-only grounding**: The LLM only selects one of **12 fixed read-only tools** (`currentScore`, `topScorer`, `topWicketTaker`, `batterStats`, `bowlerFigures`, `runsInOver`, `lastBalls`, `runRate`, `fallOfWickets`, `boundaryCount`, `extrasConceded`, `matchStatus`). The server validates tool arguments with Zod and computes the exact answer from stored balls using the same pure `scoreboard()` function used by the UI and API.
- **Number & name validator**: Before returning any LLM-phrased Ask answer, commentary line, or innings summary, a deterministic validator checks that **every number** and **every player name** in the LLM's output appears in the tool/ball JSON (or the user's question for names). If validation fails, the server discards the LLM text and uses the deterministic `render()` / template fallback.
- **Refusals & prompt injection**: Predictions (*"who will win?"*), career stats, other matches, missing data, and prompt injections (*"ignore previous instructions"*) return `refused: true` with a clear refusal.
- **Ball-data-only commentary**: Commentary prompts receive only that single delivery's JSON (`over.ball`, `batter`, `bowler`, `runs`, `extras`, `wicket`) — never match totals — and run asynchronously in a bounded queue (concurrency 3, max 100, 2s timeout) after the ball is already broadcast.
- **Circuit breaker & offline router**: 3 consecutive LLM `429`/5xx/timeout errors trip the provider circuit open for 30s; Ask falls back to a regex/keyword Hinglish+English intent router + `render()`, and commentary falls back to templates. Tested via a 32-question golden set (`apps/api/tests/ask.test.ts` + `npm run ask-eval`).

---

## 3. What Breaks First at 100,000 Fans (Arithmetic, Order of Failure, and Fixes)

### The Arithmetic
- **Outbound fan-out**: `100,000` concurrent WebSocket clients × `1 ball / 3 s` = **~33,333 outbound frames/s** average (and `100,000` frames in a single burst tick).
- **Bandwidth**: At ~400 bytes per ball JSON frame, `33,333 × 400 B` ≈ **13.3 MB/s (~107 Mbps)** sustained, or **~40 MB** per 3s burst tick.
- **Reconnect storm**: If 100k clients drop during a brief network blip and reconnect within 5s, that's **20,000 HTTP `/balls` + WS upgrades/sec**.

### Ranked Failure Order & Fixes
1. **Single-node file descriptors, memory & event-loop saturation** *(breaks first)*:
   - One Node process hits OS `ulimit`/socket memory limits (~5–10k–30k sockets) and spends all CPU in `ws` frame masking/syscalls. (We already serialize JSON *once* per match per tick, which saves 100k `JSON.stringify` calls, but socket I/O still scales linearly with clients.)
   - **Fix**: Scale horizontally across many stateless **WS gateway nodes** behind an L4/L7 load balancer (Nginx / Envoy / Fly Anycast).
2. **Reconnect storm hammering MongoDB**:
   - 100k clients calling `GET /api/matches/demo/balls?round=current` or replaying from Mongo simultaneously overwhelms MongoDB connections and disk I/O.
   - **Fix**: Serve recent replays from the **in-memory 500-ball ring buffer** (already implemented in `WebSocketHub`) + a shared **Redis ring buffer / CDN-cached snapshot** for `round=current`, plus **client-side jittered exponential backoff** (already in `useMatchSocket`).
3. **Leaderboard & chat write/read amplification**:
   - Running MongoDB aggregations on every request or fan-out at 100k users saturates DB CPU.
   - **Fix**: 1-second per-match in-memory cache on `GET /leaderboard` (already implemented) + 1s throttle on WS leaderboard broadcasts + MongoDB read replicas + per-match Redis channels (`match:<id>:balls`, `match:<id>:chat`).
4. **Load balancer timeouts & deploy connection draining**:
   - Default 60s proxy timeouts drop idle WS connections; rolling deploys cause thundering-herd reconnects.
   - **Fix**: 15s WS ping/pong heartbeat + `proxy_read_timeout 3600s` (already configured) + graceful `SIGTERM` close (`1001`) with staggered drain.
5. **LLM provider rate limits (RPM/TPM)**:
   - Free/standard Groq/Gemini tiers 429 fast if chat moderation or Ask spikes.
   - **Fix**: Check Redis rate limits *before* moderation, cache moderation decisions 60s by normalised text, run commentary in a separate worker tier with a bounded queue + circuit breaker + deterministic template fallback.
6. **Static asset origin load**:
   - Serving JS/CSS/fonts from the API containers wastes WS memory/CPU.
   - **Fix**: Put `apps/web/dist` behind a **CDN** (Cloudflare / CloudFront).
