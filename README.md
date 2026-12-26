# Krikbuzz Live

Real-time cricket match centre built with TypeScript, Fastify, WebSockets (`ws`), MongoDB, Redis, and React.

## Structure
- `apps/api`: Fastify API, WebSocket hub, match simulator, AI commentary/moderation/Q&A
- `apps/web`: React + Vite + Tailwind + PWA mobile-first client
- `packages/shared`: Shared Zod schemas, TypeScript contracts, and pure `scoreboard()` engine
- `scripts/loadtest.ts`: WebSocket fan-out latency and reconnect load tester

## Local Development
1. Copy `.env.example` to `.env`
2. Run `docker compose up --build` (or run `npm run dev:api` and `npm run dev:web` with local MongoDB & Redis)
3. Run tests: `npm test`

## Match Engine
- **Ball model**: `{ matchId, seq, innings, over, ball, legal, runs, extras: { type, runs }, wicket: { kind, playerOut } | null, batter, bowler, commentary?, ts }`. `runs` includes extras; `legal` is `false` for `wide` and `noball`.
- **Scoreboard rules**: `scoreboard(balls, innings?)` in `packages/shared` counts overs on legal balls only (`6` legal balls = `1.0`), computes `runRate = runs / (legalBalls / 6)`, excludes wides from batter balls faced, and excludes byes/leg-byes from bowler runs conceded.
- **Simulator**: `MatchRunner` ensures match `"demo"` exists, emits a ball every `SIM_INTERVAL_MS` (default `3000` ms), assigns `seq` atomically via the `counters` collection, and recovers state from stored balls on restart.
- **Environment variables**:
  - `SIM_ENABLED=true|false` (set `false` in tests to disable automatic background ticks)
  - `SIM_INTERVAL_MS=3000` (ball emission interval in milliseconds)
- **Admin trigger**: `POST /api/matches/demo/simulate` with `{ "balls": 6 }` (requires admin JWT) immediately generates balls through the same runner path.

## Realtime
- **WebSocket endpoint**: `/ws?matchId=<id>&since=<seq>` (optional `&token=<jwt>`). Unknown `matchId` closes with `1008`.
- **Message formats**:
  - `{"type":"hello","matchId":"demo","lastSeq":123}` on connect
  - `{"type":"resync","lastSeq":123}` if `since > latestSeq` (triggers full replay from `0`)
  - `{"type":"ball","seq":124,...}` for every ball in strictly increasing `seq` order
- **Gap-free replay algorithm**:
  1. Register socket in `"buffering"` mode and subscribe to the match's bus channel before reading DB.
  2. Send `hello` (and `resync` if `since > latestSeq`).
  3. Replay balls with `seq > effectiveSince` from the 500-ball ring buffer (or MongoDB in 500-ball chunks).
  4. Sort and flush buffered live balls, skipping any `seq <= lastSent`.
  5. Switch socket to `"live"` mode and broadcast pre-serialized JSON once per ball.
  6. On any live gap (`seq > lastSent + 1`), fetch missing balls from MongoDB before sending the live ball.
- **Leader election**: With `REDIS_URL` set, `MatchRunner` uses `SET krik:sim-leader <instanceId> NX PX 10000` (renewed every 3s, retried every 5s) so only one API instance emits balls; balls are published to Redis `match:<id>:balls` only after MongoDB insert succeeds.
- **Multi-instance verification**: Run `docker compose up --build` (Nginx proxies `/ws` to `api-1` and `api-2`), then hit `GET /api/stats` (`{ instanceId, isLeader, wsClients }`) and run the load test.
- **Load test**:
  ```bash
  npm run loadtest -- --url ws://localhost:4000 --clients 50 --duration 15
  ```

## Predictions
- **Lock rule**: An over locks the moment its first delivery (including a wide or no-ball) is stored in MongoDB. Predictions for any unstarted over of the current `round` are accepted; locked or completed overs return `409 OVER_LOCKED`.
- **Scoring table**:
  | Predicted vs Actual Bucket | Points |
  | --- | --- |
  | Exact match (`0-5`, `6-10`, `11+`) | 10 |
  | Adjacent (`0-5`↔`6-10`, `6-10`↔`11+`) | 3 |
  | Non-adjacent (`0-5` vs `11+`) | 0 |
- **Race handling**: Unique index `{ matchId, round, userId, innings, over }` prevents duplicate predictions (`409 ALREADY_PREDICTED`). After insert, the server re-checks for a stored ball in that over and rolls back (`deleteOne` + `409 OVER_LOCKED`) if a delivery landed concurrently. Scoring uses idempotent `updateOne({ _id, scored: false }, ...)` plus startup catch-up.
- **Leaderboard choice**: Prediction lock/uniqueness is scoped per `round`, while the **leaderboard accumulates across rounds** for `"demo"` via MongoDB aggregation over `predictions` (cached 1s in memory) and broadcasts top-10 updates on `match:<id>:leaderboard` (throttled to 1/sec).
- **Endpoints**:
  - `POST /api/matches/:id/predictions` `{ innings, over, bucket }` (auth)
  - `GET /api/matches/:id/predictions/me` (auth)
  - `GET /api/matches/:id/predictions/open`
  - `GET /api/matches/:id/leaderboard?limit=50` (optional auth for `me`)

## Chat
- **Rate limit**: 5 messages per 10 seconds per user per match (checked **before** moderation so spam never costs LLM calls). Uses an atomic Redis Lua script when `REDIS_URL` is set and an in-memory fixed-window fallback otherwise. Exceeding returns `429 { error: "RATE_LIMITED", retryAfterMs }` with `Retry-After`.
- **Two-layer moderation**:
  1. Normalised English/Hinglish/leetspeak blocklist (strips separators like `f.u.c.k`, maps `0->o`, `1->i`, `3->e`, etc.) — instant `422 MODERATION_BLOCKED`.
  2. LLM classifier (`<user_message>` untrusted-data delimiters + strict Zod JSON output) — distinguishes cricket banter (*"murder that bowler"*) from personal abuse.
- **Fail-open choice**: If the LLM fails, times out, or its circuit breaker is open, moderation falls back to Layer 1 and allows messages that pass the blocklist so live chat stays available. Blocked messages are never stored or broadcast; a SHA-256 hash is logged to `moderation_log`.

## AI Guardrails
How we stop the AI from inventing stats:
- **Tool-only data access**: In Ask the Match (`POST /api/matches/:id/ask`), the LLM never sees MongoDB and never writes queries. It only selects one of 12 fixed read-only tools (`currentScore`, `topScorer`, `batterStats`, etc.), which the server executes via `scoreboard()`.
- **Number & name validator**: Every number and player name in LLM-generated commentary, Ask answers, and innings summaries is verified against the tool/ball JSON. Any invented number or unmentioned player triggers an automatic fallback to a deterministic `render()` / template.
- **Refusals & prompt injection**: Predictions, career stats, other matches, missing data, and injection attempts (`ignore previous instructions`, `reveal system prompt`) are refused (`refused: true`).
- **Non-blocking commentary & summaries**: Balls are stored and broadcast first; commentary runs in a bounded async queue (concurrency 3, max 100 pending, 2s timeout) and innings summaries are deduplicated with a unique `{ matchId, round, innings }` index.
- **Circuit breaker**: Each LLM provider trips open for 30s after 3 consecutive `429`/5xx/timeout failures, falling back immediately to templates or the offline Hinglish/English intent router.

## Web Client
- **Structure**: Mobile-first React 18 + TypeScript + Tailwind + React Router + `vite-plugin-pwa` in `apps/web`. Routes: `/`, `/match/:id` (code-split), `/login`, `/signup`. Reuses `packages/shared` (`scoreboard()`, Zod schemas, types).
- **Auth & XSS trade-off**: JWT + user profile are stored in `localStorage` via `apps/web/src/lib/auth.ts` for simplicity across dev proxy and multi-origin deployments (`VITE_API_URL`); production deployments should keep CSP strict since `localStorage` is readable by any injected script (unlike `HttpOnly` cookies).
- **Reconnect behaviour**:
  1. `useMatchSocket` bootstraps the current round via `GET /api/matches/:id/balls?round=current` and opens `/ws?matchId=...&since=<lastSeq>`.
  2. Incoming balls are deduped (`seq <= lastSeq`); any gap (`seq > lastSeq + 1`) triggers a `GET /balls?since=lastSeq` backfill before rendering.
  3. On `resync` or round change, local state resets cleanly; commentary arriving before its ball is held in a pending map.
  4. On disconnect, reconnects with exponential backoff + jitter (`500ms` -> `10s` cap), resetting after a stable connection.
  5. Reconnects immediately when `window` fires `online` or `document.visibilityState` becomes `visible`.
- **Accessibility**: Semantic landmarks (`header`, `nav`, `main`), skip-to-content link, `role="tablist"`/`tab`/`tabpanel` with Left/Right arrow navigation, `>=44px` touch targets, `aria-describedby` form errors, text-labeled ball chips (`W`, `wd`, `nb`), `prefers-reduced-motion`, and a visually hidden `aria-live="polite"` region announcing wickets, boundaries, and over completions (plus an "Announce every ball" toggle).

### Manual Test Checklist (Chrome DevTools)
1. **Mobile layout (360px)**: Open `/match/demo` in DevTools Device Mode (`360x800`), verify sticky scoreboard, bottom tab bar, no horizontal overflow, and `tabular-nums` alignment.
2. **Offline & reconnect catch-up**: In DevTools Network tab, switch to **Offline** for ~10s (offline banner + "Offline" badge appear), then switch back to **No throttling** — verify badge returns to **Live** and all missed balls appear in order with no duplicates.
3. **Two-tab live chat**: Open `/match/demo` in two tabs logged in as two different fans, send messages, and verify instant delivery without page refresh.
4. **Chat rate limit (429)**: Send 6 messages within 10s — verify the 6th returns `429`, disables Send, and shows a live countdown.
5. **Chat moderation (422)**: Send `"f.u.c.k this"` — verify inline moderation error, toast, and that the blocked text is not appended to chat.
6. **Predictions before & after lock**: Submit a prediction for the open over, wait for the first ball of that over to arrive, and verify state transitions to locked/scored; verify submitting after over start shows the lock message.
7. **Keyboard-only navigation**: Tab from Skip-to-content link through header, scoreboard toggle, and desktop `tablist`; use Left/Right arrows to switch tabs.
8. **Screen-reader announcements**: Inspect the visually hidden `aria-live="polite"` region in Elements panel and verify it updates on wickets, boundaries (`4`/`6`), and over completions.

## UI Architecture
- **Three strict layers**:
  1. `packages/ui` (`@krikbuzz/ui`): Design tokens, Tailwind preset, `ThemeProvider`, Radix/shadcn primitives, and pure presentational components (props in, JSX out; types-only import from `@krikbuzz/shared`). Never imports from `apps/web`, `fetch`, `WebSocket`, or auth/API modules.
  2. `apps/web/src/logic`: Data hooks (`usePredictions`, `useLeaderboard`, `useChat`, `useAsk`, `useAuth`, `useOnlineStatus`), API client (`lib/api.ts`), auth (`lib/auth.ts`), and `useMatchSocket`. Never imports from `@krikbuzz/ui`.
  3. `apps/web/src/app`: Routes and containers (`MatchesPage`, `MatchCentrePage`, `AuthPages`, `NotFoundPage`) that connect logic hooks to `@krikbuzz/ui` components.
- **Boundary enforcement**: Enforced via ESLint `no-restricted-imports` in `eslint.config.mjs` and verified in `packages/ui/src/__tests__/boundaries.test.ts`.
- **Changing the theme**: Edit `packages/ui/src/tokens.css` (single file for both `[data-theme='dark']` and `[data-theme='light']` CSS variables, verified by `tokens.contrast.test.ts` for WCAG AA contrast).
- **UI Gallery**: Start `npm run dev:web` and open `http://localhost:5173/__ui` (dev-only route) to preview primitives and theme toggling.
- **Adding a component**: Create it in `packages/ui/src/components/`, export it from `packages/ui/src/index.ts`, add a unit + `jest-axe` test in `packages/ui/src/__tests__/`, and wire it via props in `apps/web/src/app/`.
