import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { VotingSession } from '../models/VotingSession.js';
import { AuditLog } from '../models/AuditLog.js';
import { ready, transaction, fail } from './voting.service.js';
import { FundRequest } from '../models/FundRequest.js';

const namespace = 'bridge-voting-demo-v1';
const idFor = key => new mongoose.Types.ObjectId(crypto.createHash('sha256').update(`${namespace}:${key}`).digest('hex').slice(0, 24));
const hour = 3600000;

function samples(now) {
  const date = offset => new Date(now.getTime() + offset * hour);
  return [
    { key: 'community-priorities', title: 'Community funding priorities', description: 'Review the linked campaign. Results are visible during voting.', status: 'PUBLISHED', startDate: date(-24), endDate: date(168), resultsVisibility: 'LIVE' },
    { key: 'donor-review', title: 'Donor transparency review', description: 'Campaign donors can vote; results appear after closing.', status: 'PUBLISHED', startDate: date(-2), endDate: date(120), resultsVisibility: 'AFTER_CLOSE' },
    { key: 'upcoming', title: 'Next community outreach event', description: 'A scheduled campaign review opening tomorrow.', status: 'PUBLISHED', startDate: date(24), endDate: date(192), resultsVisibility: 'AFTER_CLOSE' },
    { key: 'paused', title: 'Volunteer programme schedule', description: 'Campaign review voting is paused until an administrator resumes it.', status: 'PAUSED', startDate: date(-48), endDate: date(168), resultsVisibility: 'LIVE' },
    { key: 'closed', title: 'Completed relief-kit selection', description: 'A closed campaign review example.', status: 'CLOSED', startDate: date(-240), endDate: date(-24), closedAt: date(-24), resultsVisibility: 'AFTER_CLOSE' },
    { key: 'draft', title: 'Beneficiary support priorities', description: 'An unpublished campaign review. Confirm the campaign and dates before publishing.', status: 'DRAFT', startDate: date(48), endDate: date(216), resultsVisibility: 'ADMIN_ONLY' },
  ];
}

export async function seedVotingData({ now = new Date() } = {}) {
  if (!(now instanceof Date) || !Number.isFinite(+now)) fail(400, 'Invalid seed date');
  await ready();
  await User.init();
  return transaction(async tx => {
    const summary = { createdSessions: 0, skippedSessions: 0, createdVotes: 0, createdDemoUsers: 0 };
    const admin = await User.findOne({ role: 'ADMIN', status: 'ACTIVE' }).sort({ createdAt: 1 }).select('_id').session(tx);
    if (!admin) fail(400, 'Create an active administrator first using npm run create-admin.');
    const definitions = samples(now);
    const existing = await VotingSession.find({ _id: { $in: definitions.map(s => idFor(`session:${s.key}`)) } }).select('_id').session(tx);
    const existingIds = new Set(existing.map(s => String(s._id)));
    const pending = definitions.filter(s => !existingIds.has(String(idFor(`session:${s.key}`))));
    summary.skippedSessions = existing.length;
    if (!pending.length) return summary;

    const campaigns = await FundRequest.find({}).sort({ createdAt: 1 }).select('_id title').limit(6).session(tx);
    if (!campaigns.length) fail(400, 'Create a campaign before seeding campaign voting sessions.');
    let campaignIndex = 0;

    for (const sample of pending) {
      const { key, title, description, ...fields } = sample;
      const labels = ['Genuine', 'Fraud'];
      const campaign = campaigns[campaignIndex++ % campaigns.length];
      const options = labels.map((label, index) => ({ _id: idFor(`option:${key}:${index}`), label, count: 0 }));
      const sessionId = idFor(`session:${key}`);
      const [doc] = await VotingSession.create([{ _id: sessionId, creatorId: admin._id,
        title, description: `SAMPLE DATA — not a real community decision. ${description}`,
        ...fields, campaignId: campaign._id, campaignTitle: campaign.title, eligibility: 'DONOR', eligibleUserIds: [], allowVoteChange: false, options, totalVotes: 0,
        createdAt: now, updatedAt: now,
      }], { session: tx });
      await AuditLog.create([{ actorId: null, actorRole: 'SYSTEM', action: 'VOTING_DEMO_SEEDED', entityType: 'VOTING_SESSION',
        entityId: sessionId, metadata: { seed: namespace, sampleData: true, initialState: doc.status, sampleBallots: 0 }, timestamp: now }], { session: tx });
      summary.createdSessions++;
    }
    return summary;
  });
}

export async function removeSeededVotingTitlePrefixes() {
  return transaction(async tx => {
    let updated = 0;
    for (const sample of samples(new Date())) {
      const sessionId = idFor(`session:${sample.key}`);
      const result = await VotingSession.updateOne(
        { _id: sessionId, title: `[Demo] ${sample.title}` },
        { $set: { title: sample.title }, $inc: { revision: 1 } },
        { session: tx }
      );
      if (result.modifiedCount) {
        updated++;
        await AuditLog.create([{ actorRole: 'SYSTEM', action: 'VOTING_SAMPLE_TITLE_UPDATED', entityType: 'VOTING_SESSION',
          entityId: sessionId, metadata: { seed: namespace, title: sample.title } }], { session: tx });
      }
    }
    return updated;
  });
}
