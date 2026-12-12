import { connectDB, disconnectDB } from '../config/db.js';
import { seedVotingData, removeSeededVotingTitlePrefixes } from '../services/voting-seed.service.js';

try {
  if (!await connectDB()) throw new Error('Voting seed requires a connected MongoDB replica set.');
  const result = await seedVotingData();
  const renamed = await removeSeededVotingTitlePrefixes();
  console.log(`Voting sample data: ${result.createdSessions} sessions created, ${result.skippedSessions} existing sessions preserved, ${result.createdVotes} sample ballots, ${result.createdDemoUsers} synthetic voters created.`);
  if (renamed) console.log(`Removed the Demo prefix from ${renamed} existing voting titles.`);
  console.log('Sign in as an administrator and open Community Voting in the dashboard sidebar.');
} catch (err) {
  console.error(`Voting seed failed: ${err.message}`);
  process.exitCode = 1;
} finally {
  await disconnectDB();
}
