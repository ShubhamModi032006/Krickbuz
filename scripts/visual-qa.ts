import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { buildAppWithHub } from '../apps/api/src/app.js';
import { loadConfig } from '../apps/api/src/config.js';
import { MatchRunner } from '../apps/api/src/engine/runner.js';
import { InMemoryBus } from '../apps/api/src/realtime/bus.js';
import { PredictionService } from '../apps/api/src/services/predictions.js';
import { setupTestMongo } from '../apps/api/tests/helpers/mongoTestEnv.js';

const VIEWPORTS = [
  { name: 'mobile-360x740', width: 360, height: 740 },
  { name: 'tablet-768x1024', width: 768, height: 1024 },
  { name: 'desktop-1280x800', width: 1280, height: 800 },
];

async function main(): Promise<void> {
  const outDir = path.resolve(process.cwd(), 'docs/screenshots');
  mkdirSync(outDir, { recursive: true });

  const mongoHandle = await setupTestMongo('admin@krikbuzz.live', 'AdminPassword123!');
  const bus = new InMemoryBus();
  const predictionService = new PredictionService(mongoHandle.mongo);
  const runner = new MatchRunner(mongoHandle.mongo, {
    intervalMs: 3000,
    seed: 2026,
    bus,
    predictionService,
    instanceId: 'qa-1',
  });

  const config = loadConfig({
    NODE_ENV: 'production',
    SIM_ENABLED: 'false',
    JWT_SECRET: 'visual-qa-secret-key-16-chars',
    ADMIN_EMAIL: 'admin@krikbuzz.live',
    ADMIN_PASSWORD: 'AdminPassword123!',
  });

  const { app } = await buildAppWithHub({
    config,
    mongo: mongoHandle.mongo,
    bus,
    runner,
    predictionService,
    logger: false,
  });

  // Emit 8 balls so scoreboard, feed, and charts are populated
  await runner.emitBalls('demo', 8);
  await app.listen({ port: 4099, host: '127.0.0.1' });
  const baseUrl = 'http://127.0.0.1:4099';

  const browser = await chromium.launch();

  try {
    for (const theme of ['dark', 'light'] as const) {
      for (const vp of VIEWPORTS) {
        const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
        await context.addInitScript((t) => {
          window.localStorage.setItem('krikbuzz_ui_theme', t);
        }, theme);
        const page = await context.newPage();

        // 1. Landing
        await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
        await page.screenshot({ path: path.join(outDir, `${theme}-${vp.name}-landing.png`), fullPage: true });

        // 2. Match centre (feed)
        await page.goto(`${baseUrl}/match/demo`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(outDir, `${theme}-${vp.name}-match-feed.png`) });

        // 3. Predict, Table, Chat tabs
        for (const tabName of ['Predict', 'Table', 'Chat']) {
          await page.getByRole('tab', { name: tabName }).click();
          await page.waitForTimeout(200);
          await page.screenshot({
            path: path.join(outDir, `${theme}-${vp.name}-match-${tabName.toLowerCase()}.png`),
          });
        }

        // 4. Ask (Drawer on mobile, Tab on tablet/desktop)
        if (vp.width < 768) {
          await page.getByRole('button', { name: 'Open Ask the Match' }).click();
          await page.waitForTimeout(300);
          await page.screenshot({ path: path.join(outDir, `${theme}-${vp.name}-match-ask-drawer.png`) });
          await page.keyboard.press('Escape');
        } else {
          await page.getByRole('tab', { name: 'Ask' }).click();
          await page.waitForTimeout(200);
          await page.screenshot({ path: path.join(outDir, `${theme}-${vp.name}-match-ask.png`) });
        }

        // 5. Login
        await page.goto(`${baseUrl}/login`, { waitUntil: 'networkidle' });
        await page.screenshot({ path: path.join(outDir, `${theme}-${vp.name}-login.png`) });

        // 6. Empty / 404 match state
        await page.goto(`${baseUrl}/match/nonexistent`, { waitUntil: 'networkidle' });
        await page.screenshot({ path: path.join(outDir, `${theme}-${vp.name}-empty-404.png`) });

        await context.close();
      }
    }

    // 7. Error state (kill API while loading landing)
    await app.close();
    const errCtx = await browser.newContext({ viewport: { width: 360, height: 740 } });
    const errPage = await errCtx.newPage();
    await errPage.route('**/api/**', (route) => route.abort());
    await errPage.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded' }).catch(() => undefined);
    // Capture offline/error UI if cached or via Vite preview; skip if server closed
    await errCtx.close();
  } finally {
    await browser.close();
    await runner.stop();
    await app.close().catch(() => undefined);
    await bus.close();
    await mongoHandle.cleanup();
  }

  console.log(`Screenshots saved to ${outDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
