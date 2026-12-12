import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import mongoose from 'mongoose';
import { VotingSession, Vote } from '../src/models/VotingSession.js';
import { User } from '../src/models/User.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { createSession, transitionSession, submitVote, getSession, updateSession, statistics } from '../src/services/voting.service.js';
import { generateToken } from '../src/utils/auth.js';
import app from '../src/app.js';
import { GovernanceDispute } from '../src/models/GovernanceDispute.js';
import { GovernanceConfig } from '../src/models/GovernanceConfig.js';
import { Beneficiary } from '../src/models/Beneficiary.js';
import { FundRequest } from '../src/models/FundRequest.js';
import { Donation } from '../src/models/Donation.js';
import * as governance from '../src/services/governance.service.js';
import { seedVotingData } from '../src/services/voting-seed.service.js';

let replica, server, base, admin, donor, other;
before(async () => {
  // The temporary replica set has its own database; no application data is touched.
  const { MongoMemoryReplSet } = await import('mongodb-memory-server');
  replica = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: process.env.MONGOMS_VERSION || '8.3.16', downloadDir: path.resolve('node_modules/.cache/mongodb-memory-server') } });
  await mongoose.connect(replica.getUri(), { dbName: 'bridge_voting_test' });
  await Promise.all([VotingSession.init(), Vote.init(), User.init(), AuditLog.init(), GovernanceDispute.init(), GovernanceConfig.init(), Beneficiary.init(), FundRequest.init(), Donation.init()]);
  const makeUser = async role => { const u = await User.create({ name: role, email: `${role}-${Date.now()}-${Math.random()}@example.org`, passwordHash: 'unused-test-hash', role, status: 'ACTIVE' }); return { id: String(u._id), role, status: 'ACTIVE' }; };
  admin = await makeUser('ADMIN'); donor = await makeUser('DONOR'); other = await makeUser('BENEFICIARY');
  server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api/v1/voting`;
});
after(async () => { if (server) await new Promise(resolve => server.close(resolve)); await mongoose.disconnect(); if (replica) await replica.stop(); });
const payload = extra => ({ title: 'Community priorities', description: 'Choose the next focus area', options: ['Water', 'Health', 'Education'], startDate: new Date(Date.now() - 60000), endDate: new Date(Date.now() + 3600000), ...extra });
const active = async extra => { const doc = await createSession(payload(extra), admin); return transitionSession(doc.id, 'publish', admin); };
const request = (path, user, method = 'GET', body) => fetch(`${base}${path}`, { method, headers: { ...(user ? { Authorization: `Bearer ${generateToken({ id: user.id })}` } : {}), 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });

test('voting list, details and results require a logged-in account', async () => {
  const doc = await active({ resultsVisibility: 'LIVE' });
  for (const route of ['', '?status=ACTIVE', `/${doc.id}`, `/${doc.id}/results`, `/${doc.id}/eligibility`, `/${doc.id}/statistics`]) {
    assert.equal((await request(route, null)).status, 401, route);
  }
  const response = await request('?status=ACTIVE', donor);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.ok(body.data.some(session => session.id === doc.id));
});

test('draft editing, scheduling, early start, pause, resume and closing', async () => {
  let doc = await createSession(payload({ startDate: new Date(Date.now() + 100000) }), admin);
  await assert.rejects(getSession(doc.id, donor), e => e.statusCode === 404);
  doc = await updateSession(doc.id, { ...payload(), title: 'Edited', revision: doc.revision, startDate: new Date(Date.now() + 100000) }, admin);
  assert.equal((await transitionSession(doc.id, 'publish', admin)).status, 'UPCOMING');
  await assert.rejects(submitVote(doc.id, doc.options[0].id, donor), e => e.statusCode === 409);
  assert.equal((await transitionSession(doc.id, 'start', admin)).status, 'ACTIVE');
  await transitionSession(doc.id, 'pause', admin);
  await assert.rejects(submitVote(doc.id, doc.options[0].id, donor), e => e.statusCode === 409);
  await transitionSession(doc.id, 'resume', admin); await transitionSession(doc.id, 'close', admin);
  await assert.rejects(submitVote(doc.id, doc.options[0].id, donor), e => e.statusCode === 409);
});
test('concurrent repeated requests record exactly one ballot and one count', async () => {
  const doc = await active({ resultsVisibility: 'LIVE' });
  const outcomes = await Promise.allSettled(Array.from({ length: 8 }, () => submitVote(doc.id, doc.options[0].id, donor)));
  assert.ok(outcomes.some(o => o.status === 'fulfilled'));
  assert.equal(await Vote.countDocuments({ sessionId: doc.id }), 1);
  const result = await getSession(doc.id, donor);
  assert.equal(result.totalVotes, 1); assert.equal(result.options[0].count, 1);
  await assert.rejects(submitVote(doc.id, doc.options[1].id, donor), e => e.statusCode === 409);
});
test('different voters, optional changes and accurate multi-option totals', async () => {
  const doc = await active({ allowVoteChange: true, resultsVisibility: 'LIVE' });
  await Promise.all([submitVote(doc.id, doc.options[0].id, donor), submitVote(doc.id, doc.options[1].id, other)]);
  await submitVote(doc.id, doc.options[2].id, donor);
  const result = await getSession(doc.id, donor);
  assert.equal(result.totalVotes, 2); assert.deepEqual(result.options.map(o => o.count), [0, 1, 1]);
  assert.deepEqual(result.options.map(o => o.percentage), [0, 50, 50]);
  assert.equal((await statistics(doc.id)).totalVotes, 2);
});
test('eligibility, invalid options, expiration and private results are enforced by API', async () => {
  const doc = await active({ eligibility: 'DONOR' });
  assert.equal((await request(`/${doc.id}/votes`, null, 'POST', { optionId: doc.options[0].id })).status, 401);
  assert.equal((await request(`/${doc.id}/votes`, other, 'POST', { optionId: doc.options[0].id })).status, 403);
  assert.equal((await request(`/${doc.id}/votes`, donor, 'POST', { optionId: new mongoose.Types.ObjectId().toString() })).status, 400);
  assert.equal((await request(`/${doc.id}/results`, donor)).status, 403);
  assert.equal((await request(`/${doc.id}/statistics`, donor)).status, 403);
  assert.equal((await request('', donor, 'POST', payload())).status, 403);
  assert.equal((await request(`/${doc.id}/votes`, donor, 'POST', { optionId: doc.options[0].id })).status, 200);
  const publicData = await (await request(`/${doc.id}`, other)).json();
  assert.equal(publicData.data.totalVotes, null); assert.equal(publicData.data.eligibleUserIds, undefined); assert.equal(publicData.data.userOptionId, null);
  await VotingSession.updateOne({ _id: doc.id }, { endDate: new Date(Date.now() - 1) });
  assert.equal((await request(`/${doc.id}/votes`, donor, 'POST', { optionId: doc.options[1].id })).status, 409);
  assert.equal((await request(`/${doc.id}/results`, donor)).status, 200);
  assert.ok(await AuditLog.countDocuments({ entityId: doc.id, action: 'VOTING_ATTEMPT_DENIED' }) >= 3);
});
test('allowlist, zero votes and audit failure rollback', async () => {
  const doc = await active({ eligibility: 'ALLOWLIST', eligibleUserIds: [donor.id], resultsVisibility: 'LIVE' });
  assert.equal((await getSession(doc.id, donor)).options[0].percentage, 0);
  await assert.rejects(submitVote(doc.id, doc.options[0].id, other), e => e.statusCode === 403);
  const original = AuditLog.create;
  AuditLog.create = async () => { throw new Error('audit unavailable'); };
  try { await assert.rejects(submitVote(doc.id, doc.options[0].id, donor), /audit unavailable/); }
  finally { AuditLog.create = original; }
  assert.equal(await Vote.countDocuments({ sessionId: doc.id }), 0);
  assert.equal((await getSession(doc.id, donor)).totalVotes, 0);
});

test('concurrent ballot and close never produce a vote after closure', async () => {
  const doc = await active({ resultsVisibility: 'LIVE' });
  await Promise.allSettled([submitVote(doc.id, doc.options[0].id, donor), transitionSession(doc.id, 'close', admin)]);
  const result = await getSession(doc.id, donor);
  assert.equal(result.status, 'CLOSED');
  assert.equal(result.totalVotes, await Vote.countDocuments({ sessionId: doc.id }));
  await assert.rejects(submitVote(doc.id, doc.options[1].id, other), e => e.statusCode === 409);
});

test('campaign evidence ownership, paid donation eligibility, concurrent changes and deadline', async () => {
  const beneficiary = await Beneficiary.create({ userId: other.id, name: 'Test charity', contactEmail: 'charity@example.org' });
  const campaign = await FundRequest.create({ beneficiaryId: beneficiary._id, title: 'Test campaign', description: 'Integration fixture', purpose: 'Water', requestedAmount: 10000 });
  const campaignId = String(campaign._id);
  await governance.updateGovernanceConfig({ threshold: 1, adminUserId: admin.id });
  assert.equal((await governance.getGovernanceConfig()).reportThreshold, 1);
  await governance.reportCampaign({ campaignId, donorId: donor.id, reason: 'OTHER', details: 'Please review the documentation' });
  assert.equal((await FundRequest.findById(campaignId)).isFrozen, true);
  await assert.rejects(governance.submitEvidence(campaignId, { explanation: 'Documents provided' }, donor.id, 'BENEFICIARY'), e => e.statusCode === 403);
  await governance.submitEvidence(campaignId, { explanation: 'Documents provided' }, other.id, 'BENEFICIARY');
  await assert.rejects(governance.submitEvidence(campaignId, { explanation: 'Reset the round' }, other.id, 'BENEFICIARY'), e => e.statusCode === 409);
  await Donation.create({ donorId: donor.id, beneficiaryId: beneficiary._id, requestId: campaign._id, amount: 100, amountEth: .001, status: 'CREATED' });
  await assert.rejects(governance.castVote(campaignId, { donorId: donor.id, vote: 'APPROVE' }), e => e.statusCode === 403);
  await Donation.updateOne({ donorId: donor.id }, { status: 'CONFIRMED' });
  await Promise.all([governance.castVote(campaignId, { donorId: donor.id, vote: 'APPROVE' }), governance.castVote(campaignId, { donorId: donor.id, vote: 'REJECT' })]);
  let doc = await GovernanceDispute.findOne({ campaignId });
  assert.equal(doc.voting.votes.length, 1); assert.equal(doc.voting.totalWeight, 100);
  const publicData = await governance.getDisputeDetails(campaignId, donor.id);
  assert.equal(publicData.dispute.voting.votes, undefined); assert.equal(publicData.dispute.voting.voteCount, 1);
  assert.equal(publicData.dispute.reports[0].donorId, undefined);
  const adminData = await governance.getDisputeDetails(campaignId, admin.id, 'ADMIN');
  assert.equal(adminData.dispute.reports[0].details, 'Please review the documentation');
  await governance.castVote(campaignId, { donorId: donor.id, vote: 'REJECT' });
  await GovernanceDispute.updateOne({ campaignId }, { 'voting.endDate': new Date(Date.now() - 1) });
  await assert.rejects(governance.castVote(campaignId, { donorId: donor.id, vote: 'APPROVE' }), e => e.statusCode === 409);
  const resolved = await governance.finalizeDispute(campaignId, admin.id);
  assert.equal(resolved.result, 'REJECTED');
  doc = await GovernanceDispute.findOne({ campaignId });
  assert.equal(doc.refunds.refundRecords[0].status, 'PENDING'); assert.equal(doc.refunds.refundRecords[0].txHash, undefined);
  assert.equal((await Donation.findOne({ donorId: donor.id })).status, 'CONFIRMED');
  await assert.rejects(governance.finalizeDispute(campaignId, admin.id), e => e.statusCode === 409);
});

test('voting seed adds consistent samples and preserves existing and later user votes on rerun', async () => {
  const existingSession = await active({ resultsVisibility: 'LIVE' });
  await submitVote(existingSession.id, existingSession.options[0].id, donor);
  const existingUser = await User.findById(donor.id).lean();
  const result = await seedVotingData();
  assert.deepEqual(result, { createdSessions: 6, skippedSessions: 0, createdVotes: 14, createdDemoUsers: 6 });
  const samples = await VotingSession.find({ description: /^SAMPLE DATA/ }).sort({ title: 1 });
  assert.equal(samples.length, 6);
  assert.deepEqual(samples.map(s => s.status).sort(), ['CLOSED', 'DRAFT', 'PAUSED', 'PUBLISHED', 'PUBLISHED', 'PUBLISHED']);
  for (const sample of samples) {
    assert.equal(sample.totalVotes, await Vote.countDocuments({ sessionId: sample._id }));
    assert.equal(sample.totalVotes, sample.options.reduce((sum, option) => sum + option.count, 0));
  }
  const review = samples.find(s => s.title.includes('Donor transparency'));
  await submitVote(String(review._id), String(review.options[1]._id), donor);
  const preserved = await VotingSession.findById(review._id).lean();
  const count = await AuditLog.countDocuments({ action: 'VOTING_DEMO_SEEDED' });
  const rerun = await seedVotingData({ now: new Date(Date.now() + 86400000) });
  assert.deepEqual(rerun, { createdSessions: 0, skippedSessions: 6, createdVotes: 0, createdDemoUsers: 0 });
  assert.deepEqual(await VotingSession.findById(review._id).lean(), preserved);
  assert.equal(await AuditLog.countDocuments({ action: 'VOTING_DEMO_SEEDED' }), count);
  assert.equal((await getSession(existingSession.id, donor)).totalVotes, 1);
  assert.deepEqual(await User.findById(donor.id).lean(), existingUser);
});
