import path from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { connectMongo, ensureIndexes, seedAdminUser, type MongoContext } from '../../src/db/mongo.js';

export interface TestMongoHandle {
  mongo: MongoContext;
  cleanup: () => Promise<void>;
}

export async function setupTestMongo(
  adminEmail = 'admin@krikbuzz.live',
  adminPassword = 'AdminPassword123!'
): Promise<TestMongoHandle> {
  let memServer: MongoMemoryServer | undefined;
  let uri = process.env.MONGO_URI;

  if (uri) {
    const parsed = new URL(uri);
    const baseDb = parsed.pathname.replace(/^\//, '') || 'krikbuzz_test';
    parsed.pathname = `/${baseDb}_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
    uri = parsed.toString();
  } else {
    const downloadDir = path.resolve(process.cwd(), '.mongo-cache');
    memServer = await MongoMemoryServer.create({
      binary: {
        downloadDir,
      },
      instance: {
        launchTimeout: 60000,
      },
    });
    uri = memServer.getUri();
  }

  const mongo = await connectMongo(uri);
  await mongo.db.dropDatabase();
  await ensureIndexes(mongo);
  await seedAdminUser(mongo, adminEmail, adminPassword);

  return {
    mongo,
    cleanup: async () => {
      if (!memServer) {
        await mongo.db.dropDatabase().catch(() => undefined);
      }
      await mongo.client.close();
      if (memServer) {
        await memServer.stop();
      }
    },
  };
}
