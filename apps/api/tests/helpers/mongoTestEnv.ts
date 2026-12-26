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

  if (!uri) {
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
      await mongo.client.close();
      if (memServer) {
        await memServer.stop();
      }
    },
  };
}
