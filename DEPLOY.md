# Deploying Krikbuzz Live

This guide deploys **Krikbuzz Live** as a single container (Fastify API + WebSocket hub + built React PWA in `apps/web/dist`) backed by **MongoDB Atlas** and **Upstash Redis**.

---

## 1. MongoDB Atlas (Free M0 Cluster)

1. Sign in to [MongoDB Atlas](https://www.mongodb.com/cloud/atlas) and create a free **M0** cluster (choose a region close to your app, e.g. `ap-south-1` Mumbai or `us-east-1`).
2. **Database Access**: create a database user (e.g. `krikbuzz_app`) with a strong password and `readWriteAnyDatabase` (or `readWrite` on `krikbuzz`).
3. **Network Access**: add `0.0.0.0/0` (required because Fly.io / Railway outbound IPs are dynamic).
4. **Connect -> Drivers**: copy the SRV connection string:
   ```text
   mongodb+srv://krikbuzz_app:<PASSWORD>@cluster0.xxxxx.mongodb.net/krikbuzz?retryWrites=true&w=majority
   ```
   > Note: `apps/api` accepts either `MONGODB_URI` or `MONGO_URI`.

---

## 2. Upstash Redis (Free Serverless Redis)

1. Sign in to [Upstash](https://upstash.com/) and create a Redis database in the same region as your app.
2. Copy the **`rediss://`** (TLS) connection URL:
   ```text
   rediss://default:<TOKEN>@<HOST>.upstash.io:6379
   ```
   Redis powers cross-instance WebSocket pub/sub (`G1`), simulator leader election, and the distributed chat/auth rate limiter.

---

## 3. Deploy from Local Folder

### Option A: Fly.io (Recommended — supports `fly scale count 2` and `min_machines_running = 1`)

1. Install `flyctl` and authenticate:
   ```powershell
   fly auth login
   ```
2. Register the app without deploying yet, using the committed `fly.toml`:
   ```powershell
   fly launch --no-deploy --copy-config
   ```
3. Generate VAPID keys for wicket push notifications (optional bonus):
   ```powershell
   npm run vapid
   ```
4. Set all secrets on Fly (never commit secrets):
   ```powershell
   fly secrets set `
     MONGODB_URI="mongodb+srv://..." `
     REDIS_URL="rediss://default:..." `
     JWT_SECRET="<at-least-32-random-characters>" `
     ADMIN_EMAIL="admin@krikbuzz.live" `
     ADMIN_PASSWORD="<strong-admin-password>" `
     GROQ_API_KEY="gsk_..." `
     GEMINI_API_KEY="AIza..." `
     VAPID_PUBLIC_KEY="..." `
     VAPID_PRIVATE_KEY="..." `
     VAPID_SUBJECT="mailto:admin@krikbuzz.live"
   ```
5. Build and deploy:
   ```powershell
   fly deploy
   ```

### Option B: Railway (No credit card required on trial)

1. Install the Railway CLI (`npm i -g @railway/cli`) and log in:
   ```powershell
   railway login
   railway init
   ```
2. Set the same environment variables (`MONGODB_URI`, `REDIS_URL`, `JWT_SECRET` >= 32 chars, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `NODE_ENV=production`, `PORT=4000`, and optional `VAPID_*`) in the Railway dashboard or with `railway variables --set ...`.
3. Deploy from your local directory using `railway.json` + `Dockerfile`:
   ```powershell
   railway up
   ```

---

## 4. Scale to 2 Instances (`G1`) & Verify Leader Election

On Fly.io, scale to 2 machines:

```powershell
fly scale count 2
```

Verify that both instances are serving and **only one** holds the simulator leader lock (`SET krik:sim-leader <instanceId> NX PX 10000`):

```powershell
for ($i = 0; $i -lt 8; $i++) {
  (Invoke-WebRequest -Uri "https://<your-app>.fly.dev/api/stats" -UseBasicParsing).Content
}
```

You should see two distinct `instanceId` values across requests, and `isLeader: true` on **only one** of them. If the leader stops, the second machine takes over within ~5–10 seconds and resumes from the last stored `seq` in MongoDB.

---

## 5. Verify the Live Link

1. Health & readiness:
   - `GET https://<your-app>/api/health` -> `{"status":"ok"}`
   - `GET https://<your-app>/api/ready` -> `{"status":"ready","mongo":"ok","redis":"ok"}`
2. Open `https://<your-app>` on your phone: the `demo` match should tick every 3 seconds, and balls should show `commentarySource: "ai"` (falling back to `"template"` only if an LLM key is missing or rate-limited).
3. Run the live contract smoke test and 50-client load test from your laptop:
   ```powershell
   npm run smoke -- --url https://<your-app> --admin-email admin@krikbuzz.live --admin-password "<admin-password>"
   npm run loadtest -- --url wss://<your-app> --clients 50 --duration 120
   ```
   > **Note on clock skew:** When running `loadtest` against a remote server, trust the **fan-out spread** metric (time between first and last client receiving each `seq`) rather than `receiveTime - ball.ts`, because your laptop and the server may have clock skew.

---

## 6. Keep Alive / Uptime Ping

- `fly.toml` sets `auto_stop_machines = "off"` and `min_machines_running = 1` so the demo simulator never sleeps.
- As an extra safeguard (especially on Railway), configure a free uptime monitor (e.g. UptimeRobot or cron-job.org) to `GET https://<your-app>/api/health` every **5 minutes**.
