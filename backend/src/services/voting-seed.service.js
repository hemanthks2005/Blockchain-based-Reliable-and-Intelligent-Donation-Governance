import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { VotingSession, Vote } from '../models/VotingSession.js';
import { AuditLog } from '../models/AuditLog.js';
import { ready, transaction, fail } from './voting.service.js';
import { hashPassword } from '../utils/auth.js';

const namespace = 'bridge-voting-demo-v1';
const idFor = key => new mongoose.Types.ObjectId(crypto.createHash('sha256').update(`${namespace}:${key}`).digest('hex').slice(0, 24));
const hour = 3600000;

function samples(now) {
  const date = offset => new Date(now.getTime() + offset * hour);
  return [
    { key: 'community-priorities', title: 'Community funding priorities', description: 'Choose the next focus area. Live results and vote changes are enabled.',
      options: ['Clean water', 'Education', 'Healthcare'], status: 'PUBLISHED', startDate: date(-24), endDate: date(168), resultsVisibility: 'LIVE', allowVoteChange: true, choices: [0, 0, 0, 1, 1, 2] },
    { key: 'donor-review', title: 'Donor transparency review', description: 'A donor-only session with results hidden until closing. Cast a vote to try the workflow.',
      options: ['Monthly reports', 'Quarterly reports', 'Milestone reports'], status: 'PUBLISHED', startDate: date(-2), endDate: date(120), eligibility: 'DONOR', resultsVisibility: 'AFTER_CLOSE', choices: [] },
    { key: 'upcoming', title: 'Next community outreach event', description: 'A scheduled session that opens tomorrow. Administrators can also start it early.',
      options: ['School supply drive', 'Health awareness camp', 'Village cleanup'], status: 'PUBLISHED', startDate: date(24), endDate: date(192), resultsVisibility: 'AFTER_CLOSE', choices: [] },
    { key: 'paused', title: 'Volunteer programme schedule', description: 'Voting is paused while the schedule is reviewed. Administrators can resume it.',
      options: ['Weekend activities', 'Weekday activities'], status: 'PAUSED', startDate: date(-48), endDate: date(168), resultsVisibility: 'LIVE', choices: [0, 1] },
    { key: 'closed', title: 'Completed relief-kit selection', description: 'A completed example with six sample ballots and final results. Voting is closed.',
      options: ['Food essentials', 'Medical supplies', 'School essentials'], status: 'CLOSED', startDate: date(-240), endDate: date(-24), closedAt: date(-24), resultsVisibility: 'AFTER_CLOSE', choices: [0, 0, 1, 1, 1, 2] },
    { key: 'draft', title: 'Beneficiary support priorities', description: 'An unpublished draft visible only to administrators. Edit the options and dates before publishing.',
      options: ['Training sessions', 'Documentation support', 'Project planning'], status: 'DRAFT', startDate: date(48), endDate: date(216), eligibility: 'BENEFICIARY', resultsVisibility: 'ADMIN_ONLY', choices: [] },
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

    // Separate synthetic voters; existing members and their credentials are never modified.
    // Each random password is discarded, so the seeder supplies no usable login credentials.
    const voters = [];
    const passwordHash = await hashPassword(crypto.randomBytes(48).toString('base64url'));
    for (let index = 0; index < 6; index++) {
      const _id = idFor(`voter:${index}`);
      const email = `bridge-voting-demo-${index + 1}@example.test`;
      const user = await User.findById(_id).select('email role').session(tx);
      if (user && (user.email !== email || user.role !== 'DONOR')) fail(409, 'A demo voter identifier conflicts with an existing account. No data was changed.');
      if (!user) {
        if (await User.exists({ email }).session(tx)) fail(409, 'A demo email already belongs to another account. No data was changed.');
        await User.create([{ _id, name: `[Demo] Community Voter ${index + 1}`, email, role: 'DONOR', status: 'ACTIVE',
          passwordHash, bio: 'Synthetic voting sample account; no login credentials are issued.' }], { session: tx });
        summary.createdDemoUsers++;
      }
      voters.push(_id);
    }

    for (const sample of pending) {
      const { key, choices, options: labels, title, description, ...fields } = sample;
      const options = labels.map((label, index) => ({ _id: idFor(`option:${key}:${index}`), label, count: choices.filter(choice => choice === index).length }));
      const sessionId = idFor(`session:${key}`);
      const [doc] = await VotingSession.create([{ _id: sessionId, creatorId: admin._id,
        title, description: `SAMPLE DATA — not a real community decision. ${description}`,
        eligibility: 'ALL', eligibleUserIds: [], allowVoteChange: false, ...fields, options, totalVotes: choices.length,
        createdAt: now, updatedAt: now,
      }], { session: tx });
      const ballots = choices.map((optionIndex, index) => ({ sessionId, voterId: voters[index], optionId: options[optionIndex]._id,
        createdAt: new Date(+doc.startDate + (index + 1) * 60000), updatedAt: new Date(+doc.startDate + (index + 1) * 60000) }));
      if (ballots.length) await Vote.insertMany(ballots, { session: tx, ordered: true });
      await AuditLog.create([{ actorId: null, actorRole: 'SYSTEM', action: 'VOTING_DEMO_SEEDED', entityType: 'VOTING_SESSION',
        entityId: sessionId, metadata: { seed: namespace, sampleData: true, initialState: doc.status, sampleBallots: ballots.length }, timestamp: now }], { session: tx });
      summary.createdSessions++;
      summary.createdVotes += ballots.length;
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
