# Krikbuzz Live — Architecture

## System Overview

```mermaid
flowchart LR
  Fan["Mobile / Web PWA<br/>(React + Vite + SW)"]
  LB["Nginx / Fly Proxy<br/>(/api & /ws Upgrade)"]
  API1["API Instance 1<br/>(Fastify + ws + Leader?)"]
  API2["API Instance 2<br/>(Fastify + ws + Leader?)"]
  Redis["Redis<br/>(Pub/Sub + Leader Lock + Rate Limit)"]
  Mongo["MongoDB<br/>(balls, counters, predictions, chat, users)"]
  LLM["Groq / Gemini<br/>(Circuit Breaker + Template Fallback)"]

  Fan <-->|"HTTPS + WSS"| LB
  LB <--> API1
  LB <--> API2
  API1 <-->|"match:<id>:* channels"| Redis
  API2 <-->|"match:<id>:* channels"| Redis
  API1 -->|"Atomic seq + writes"| Mongo
  API2 -->|"Reads / writes"| Mongo
  API1 -->|"Commentary / Moderation / Ask"| LLM
```

```text
[React PWA] <--HTTPS/WSS--> [Proxy] <---> [API-1 (Leader)] <---> [Redis Pub/Sub + Lock]
                                      \-> [API-2]         <---> [MongoDB]
                                                           \--> [Groq / Gemini + Fallbacks]
```

## Monorepo & Layer Boundaries
- **`packages/shared`**: Zero-dependency TypeScript types, Zod schemas, pure `scoreboard()`, and prediction scoring (`bucketOf`, `scorePrediction`). Shared identically by API, Web, and tests.
- **`packages/ui`**: Design tokens (`tokens.css`), Tailwind preset, `ThemeProvider`, Radix primitives, and props-only components. Enforced by ESLint + `boundaries.test.ts` (cannot import `apps/web`, `fetch`, `WebSocket`, or auth).
- **`apps/api`**: Fastify HTTP API, `WebSocketHub` (`/ws`), `MatchRunner` simulator + Redis leader lock, prediction scorer, Redis/in-memory rate limiter, layered moderation, AI commentary queue, Ask tool router, innings summary generator, and VAPID wicket push service.
- **`apps/web`**: `src/logic` (typed API client, auth session, `useMatchSocket` with gap backfill + offline cache, `useWicketPush`) and `src/app` (pages + adapters wiring logic to `@krikbuzz/ui`).
