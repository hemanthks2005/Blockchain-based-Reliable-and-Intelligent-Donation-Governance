// Isolated, local-only server for manual browser acceptance testing.
// Test data is discarded on shutdown; application data is never touched.
import path from 'node:path';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex');
const replica = await MongoMemoryReplSet.create({
  replSet: { count: 1 },
  binary: { version: process.env.MONGOMS_VERSION || '8.3.16', downloadDir: path.resolve('node_modules/.cache/mongodb-memory-server') },
});
process.env.MONGODB_URI = replica.getUri('bridge_browser_test');
await mongoose.connect(process.env.MONGODB_URI);
const { User } = await import('../src/models/User.js');
const { hashPassword } = await import('../src/utils/auth.js');
const { default: app } = await import('../src/app.js');
await User.init();
for (const [role, email] of [['ADMIN', 'voting-admin@example.test'], ['DONOR', 'voting-donor@example.test'], ['BENEFICIARY', 'voting-beneficiary@example.test']]) {
  await User.create({ name: `Browser Test ${role}`, email, role, status: 'ACTIVE', passwordHash: await hashPassword('BridgeVotingTest!2026') });
}
const port = Number(process.env.BROWSER_TEST_PORT || 15050);
const server = app.listen(port, '127.0.0.1', () => console.log(`Isolated browser test API ready at http://127.0.0.1:${port}`));
async function shutdown() {
  await new Promise(resolve => server.close(resolve));
  await mongoose.disconnect();
  await replica.stop();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
