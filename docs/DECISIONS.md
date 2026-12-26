# Architectural Decisions

## 1. Atomic `counters` Collection for Ball `seq` (No Transactions)
- **Decision**: Assign `seq` via `counters.findOneAndUpdate({ _id: matchId }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' })` plus a unique `{ matchId, seq }` index on `balls`.
- **Why**: MongoDB multi-document transactions require a replica set (which single-node local Docker/memory setups may not run). Single-document atomic `$inc` works everywhere and guarantees strictly monotonic, gap-free `seq` even under concurrent `POST /simulate` calls.

## 2. Unique Indexes & Re-check for Race-Safe Predictions
- **Decision**: Enforce one prediction per user per over with unique index `{ matchId, round, userId, innings, over }` (`11000` -> `409 ALREADY_PREDICTED`). To prevent a prediction racing with the first ball of an over, the server inserts and immediately re-checks whether any ball for `(matchId, round, innings, over)` exists, rolling back with `deleteOne` + `409 OVER_LOCKED` if a ball landed concurrently.
- **Why**: Eliminates race conditions without transactions and never trusts client clocks.

## 3. Aggregation-Based Cross-Round Leaderboard
- **Decision**: Compute leaderboard rankings directly via MongoDB aggregation over `predictions` (cached 1s in memory per match, and throttled to 1 WS broadcast/sec) across all rounds of `demo`.
- **Why**: Avoids drift-prone running-total counters while keeping 100k-fan polling cheap via the 1s cache.

## 4. Fail-Open Layered Moderation
- **Decision**: Check Redis rate limits (5/10s) *before* moderation. Layer 1 uses a normalised English/Hinglish/leetspeak blocklist; Layer 2 uses an LLM classifier with untrusted-data delimiters and strict Zod parsing. If the LLM fails or its circuit breaker is open, moderation falls back to Layer 1.
- **Why**: Keeps live fan chat available during LLM outages or free-tier 429s while still blocking explicit abuse and spam.

## 5. Native `ws` Instead of Socket.IO
- **Decision**: Attach `ws` directly to Fastify's HTTP server on `/ws`, serialize each ball JSON once per broadcast, and enforce `maxPayload: 1024`, backpressure close (`1013` > 1 MB), and 15s ping/pong heartbeat.
- **Why**: Lower memory/CPU overhead per connection, explicit control over `since=seq` replay buffering, and zero protocol lock-in.

## 6. `localStorage` JWT Session
- **Decision**: Store JWT + public user in `localStorage` behind `apps/web/src/lib/auth.ts`.
- **Why**: Simplifies Vite dev proxy and optional cross-origin `VITE_API_URL` deployments. Trade-off: relies on strict `@fastify/helmet` CSP (`script-src 'self'`) to mitigate XSS; moving to `HttpOnly` cookies is straightforward for single-origin deployments.
