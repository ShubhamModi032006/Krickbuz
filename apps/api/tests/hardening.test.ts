import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { buildAppWithHub } from '../src/app.js';
import { loadConfig, type AppConfig } from '../src/config.js';
import { setupTestMongo, type TestMongoHandle } from './helpers/mongoTestEnv.js';

function openWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', (err) => reject(err));
  });
}

describe('7a production hardening', () => {
  let mongoHandle: TestMongoHandle;
  let config: AppConfig;

  beforeAll(async () => {
    mongoHandle = await setupTestMongo();
    config = loadConfig({
      NODE_ENV: 'test',
      MONGO_URI: 'mongodb://localhost:27017/krikbuzz-test',
      JWT_SECRET: 'test-jwt-secret-with-more-than-32-chars!!',
      SIM_ENABLED: 'false',
      WS_MAX_PER_IP: '2',
    });
  });

  afterAll(async () => {
    await mongoHandle.cleanup();
  });

  beforeEach(async () => {
    await mongoHandle.mongo.users.deleteMany({});
  });

  it('loadConfig enforces production JWT_SECRET >= 32 and MONGO_URI/MONGODB_URI', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        JWT_SECRET: 'short-secret-under-32-chars',
        MONGODB_URI: 'mongodb://localhost:27017/krikbuzz',
      })
    ).toThrow(/JWT_SECRET/);

    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        JWT_SECRET: 'a-very-secure-production-secret-that-is-32-plus-chars',
      })
    ).toThrow(/MONGO_URI/);

    const ok = loadConfig({
      NODE_ENV: 'production',
      JWT_SECRET: 'a-very-secure-production-secret-that-is-32-plus-chars',
      MONGODB_URI: 'mongodb://example:27017/krikbuzz',
    });
    expect(ok.MONGO_URI).toBe('mongodb://example:27017/krikbuzz');
  });

  it('returns security headers on /api/health and readiness on /api/ready', async () => {
    const { app } = await buildAppWithHub({ config, mongo: mongoHandle.mongo, logger: false });
    await app.ready();
    const health = await request(app.server).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ status: 'ok' });
    expect(health.headers['x-content-type-options']).toBe('nosniff');
    expect(health.headers['content-security-policy']).toContain("default-src 'self'");

    const ready = await request(app.server).get('/api/ready');
    expect(ready.status).toBe(200);
    expect(ready.body).toEqual({
      status: 'ready',
      mongo: 'ok',
      redis: 'not_configured',
    });
    await app.close();
  });

  it('enforces password min 8 chars, lowercase email, fan-only signup, and auth rate limit', async () => {
    const { app } = await buildAppWithHub({ config, mongo: mongoHandle.mongo, logger: false });
    await app.ready();

    const shortPw = await request(app.server).post('/api/auth/signup').send({
      email: 'Fan@Example.com',
      password: 'short',
      name: 'Fan',
    });
    expect(shortPw.status).toBe(400);

    const signupRes = await request(app.server).post('/api/auth/signup').send({
      email: 'Fan@Example.com',
      password: 'Password123!',
      name: 'Fan',
      role: 'admin',
    });
    expect(signupRes.status).toBe(201);
    expect(signupRes.body.user.email).toBe('fan@example.com');
    expect(signupRes.body.user.role).toBe('fan');

    for (let i = 0; i < 10; i++) {
      const badLogin = await request(app.server).post('/api/auth/login').send({
        email: 'fan@example.com',
        password: 'wrong-password',
      });
      expect(badLogin.status).toBe(401);
      expect(badLogin.body.message).toBe('Invalid email or password');
    }

    const blocked = await request(app.server).post('/api/auth/login').send({
      email: 'fan@example.com',
      password: 'wrong-password',
    });
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();

    await app.close();
  });

  it('closes WS on unexpected client messages and enforces WS_MAX_PER_IP', async () => {
    const { app } = await buildAppWithHub({ config, mongo: mongoHandle.mongo, logger: false });
    await app.listen({ port: 0, host: '127.0.0.1' });
    const addr = app.server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    const ws1 = await openWs(`ws://127.0.0.1:${port}/ws?matchId=demo`);
    const ws2 = await openWs(`ws://127.0.0.1:${port}/ws?matchId=demo`);

    const ws3Close = await new Promise<number>((resolve) => {
      const ws3 = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo`);
      ws3.on('close', (code) => resolve(code));
    });
    expect(ws3Close).toBe(1008);

    const msgClose = await new Promise<number>((resolve) => {
      ws1.on('close', (code) => resolve(code));
      ws1.send('unexpected');
    });
    expect(msgClose).toBe(1003);

    ws2.close();
    await app.close();
  });
});
