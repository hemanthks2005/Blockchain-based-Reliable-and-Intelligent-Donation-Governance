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

let replica, server, base, admin, donor, secondDonor, other, fixtureCampaign, fixtureBeneficiary;
before(async () => {
  // The temporary replica set has its own database; no application data is touched.
  const { MongoMemoryReplSet } = await import('mongodb-memory-server');
  replica = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: process.env.MONGOMS_VERSION || '8.3.16', downloadDir: path.resolve('node_modules/.cache/mongodb-memory-server') } });
  await mongoose.connect(replica.getUri(), { dbName: 'bridge_voting_test' });
  await Promise.all([VotingSession.init(), Vote.init(), User.init(), AuditLog.init(), GovernanceDispute.init(), GovernanceConfig.init(), Beneficiary.init(), FundRequest.init(), Donation.init()]);
  const makeUser = async role => { const u = await User.create({ name: role, email: `${role}-${Date.now()}-${Math.random()}@example.org`, passwordHash: 'unused-test-hash', role, status: 'ACTIVE' }); return { id: String(u._id), role, status: 'ACTIVE' }; };
  admin = await makeUser('ADMIN'); donor = await makeUser('DONOR'); other = await makeUser('BENEFICIARY'); secondDonor = await makeUser('DONOR');
  fixtureBeneficiary = await Beneficiary.create({ userId: other.id, name: 'Campaign owner', contactEmail: 'owner@example.test' });
  fixtureCampaign = await FundRequest.create({ beneficiaryId: fixtureBeneficiary._id, title: 'Fixture campaign', description: 'Fixture', purpose: 'Water', requestedAmount: 1000 });
  server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api/v1/voting`;
});
after(async () => { if (server) await new Promise(resolve => server.close(resolve)); await mongoose.disconnect(); if (replica) await replica.stop(); });
const payload = extra => ({ title: 'Community priorities', description: 'Choose the next focus area', campaignId: String(fixtureCampaign._id), options: ['Genuine', 'Fraud'], startDate: new Date(Date.now() - 60000), endDate: new Date(Date.now() + 3600000), ...extra });
const active = async extra => {
  const campaign = await FundRequest.create({ beneficiaryId: fixtureBeneficiary._id, title: 'Campaign review', description: 'Fixture', purpose: 'Water', requestedAmount: 1000 });
  for (const [user, amount] of [[donor, 100], [secondDonor, 10000]]) await Donation.create({ donorId: user.id, requestId: campaign._id, beneficiaryId: fixtureBeneficiary._id, amount, amountEth: .001, status: 'CONFIRMED' });
  const doc = await createSession(payload({ ...extra, campaignId: String(campaign._id) }), admin);
  return transitionSession(doc.id, 'publish', admin);
};
const request = (path, user, method = 'GET', body) => fetch(`${base}${path}`, { method, headers: { ...(user ? { Authorization: `Bearer ${generateToken({ id: user.id })}` } : {}), 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });

test('donor history includes text and ObjectId records, paginates and ignores another donor query', async () => {
  const owner = await User.create({ name: 'History donor', email: 'history-donor@example.test', role: 'DONOR', status: 'ACTIVE', passwordHash: 'unused-test-hash' });
  for (const donorId of [owner._id, String(owner._id), secondDonor.id]) await Donation.create({ donorId, requestId: fixtureCampaign._id, beneficiaryId: fixtureBeneficiary._id, amount: 250, amountEth: .001, status: 'CONFIRMED' });
  const url = base.replace('/voting', '/donations/me');
  const headers = { Authorization: `Bearer ${generateToken({ id: String(owner._id) })}` };
  const first = await (await fetch(`${url}?page=1&limit=1&donorId=${secondDonor.id}`, { headers })).json();
  assert.equal(first.pagination.total, 2); assert.equal(first.data.length, 1);
  assert.equal(String(first.data[0].donorId), String(owner._id));
  const second = await (await fetch(`${url}?page=2&limit=1`, { headers })).json();
  assert.equal(second.data.length, 1); assert.notEqual(first.data[0]._id, second.data[0]._id);
  assert.equal((await fetch(url)).status, 401);
});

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
test('donation amounts do not increase votes and choices are final across sessions', async () => {
  const doc = await active({ resultsVisibility: 'LIVE' });
  await Promise.all([submitVote(doc.id, doc.options[0].id, donor), submitVote(doc.id, doc.options[1].id, secondDonor)]);
  await assert.rejects(submitVote(doc.id, doc.options[1].id, donor), e => e.statusCode === 409);
  const result = await getSession(doc.id, donor);
  assert.equal(result.totalVotes, 2); assert.deepEqual(result.options.map(o => o.count), [1, 1]);
  assert.deepEqual(result.options.map(o => o.percentage), [50, 50]);
  assert.equal((await statistics(doc.id)).eligibleUsers, 2);
  const second = await createSession(payload({ campaignId: doc.campaignId }), admin);
  await transitionSession(second.id, 'publish', admin);
  await assert.rejects(submitVote(second.id, second.options[0].id, donor), e => e.statusCode === 409);
  await assert.rejects(submitVote(doc.id, doc.options[0].id, admin), e => e.statusCode === 403);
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
  const publicData = await (await request(`/${doc.id}`, secondDonor)).json();
  assert.equal(publicData.data.totalVotes, null); assert.equal(publicData.data.eligibleUserIds, undefined); assert.equal(publicData.data.userOptionId, null);
  await VotingSession.updateOne({ _id: doc.id }, { endDate: new Date(Date.now() - 1) });
  assert.equal((await request(`/${doc.id}/votes`, donor, 'POST', { optionId: doc.options[1].id })).status, 409);
  assert.equal((await request(`/${doc.id}/results`, donor)).status, 200);
  assert.ok(await AuditLog.countDocuments({ entityId: doc.id, action: 'VOTING_ATTEMPT_DENIED' }) >= 2);
});
test('unpaid or other-campaign donations are ineligible and audit failures roll back ballots', async () => {
  const doc = await active({ resultsVisibility: 'LIVE' });
  const outsiderDoc = await User.create({ name: 'Other donor', email: 'other-donor@example.test', role: 'DONOR', status: 'ACTIVE', passwordHash: 'unused-test-hash' });
  const outsider = { id: String(outsiderDoc._id), role: 'DONOR', status: 'ACTIVE' };
  await Donation.create({ donorId: outsider.id, requestId: fixtureCampaign._id, beneficiaryId: fixtureBeneficiary._id, amount: 500, amountEth: .001, status: 'CONFIRMED' });
  await Donation.create({ donorId: outsider.id, requestId: doc.campaignId, beneficiaryId: fixtureBeneficiary._id, amount: 500, amountEth: .001, status: 'CREATED' });
  assert.equal((await getSession(doc.id, outsider)).isEligible, false);
  await assert.rejects(submitVote(doc.id, doc.options[0].id, outsider), e => e.statusCode === 403);
  assert.equal((await getSession(doc.id, donor)).options[0].percentage, 0);
  const original = AuditLog.create;
  AuditLog.create = async () => { throw new Error('audit unavailable'); };
  try { await assert.rejects(submitVote(doc.id, doc.options[0].id, donor), /audit unavailable/); }
  finally { AuditLog.create = original; }
  assert.equal(await Vote.countDocuments({ sessionId: doc.id }), 0);
  assert.equal((await getSession(doc.id, donor)).totalVotes, 0);
  await submitVote(doc.id, doc.options[0].id, donor);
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
  const beneficiary = fixtureBeneficiary;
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
  await assert.rejects(governance.castVote(campaignId, { donorId: donor.id, vote: 'GENUINE' }), e => e.statusCode === 403);
  await Donation.updateOne({ donorId: donor.id, requestId: campaign._id }, { status: 'CONFIRMED' });
  const results = await Promise.allSettled([governance.castVote(campaignId, { donorId: donor.id, vote: 'FRAUD' }), governance.castVote(campaignId, { donorId: donor.id, vote: 'FRAUD' })]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  let doc = await GovernanceDispute.findOne({ campaignId });
  assert.equal(doc.voting.votes.length, 1); assert.equal(doc.voting.totalWeight, 1);
  const publicData = await governance.getDisputeDetails(campaignId, donor.id);
  assert.equal(publicData.dispute.voting.votes, undefined); assert.equal(publicData.dispute.voting.voteCount, 1);
  assert.equal(publicData.dispute.reports[0].donorId, undefined);
  const adminData = await governance.getDisputeDetails(campaignId, admin.id, 'ADMIN');
  assert.equal(adminData.dispute.reports[0].details, 'Please review the documentation');
  const adminReports = await governance.getAllDisputes({ actorRole: 'ADMIN' });
  assert.equal(adminReports.find(d => String(d._id) === String(adminData.dispute._id)).reports[0].details, 'Please review the documentation');
  const publicReports = await governance.getAllDisputes({ actorRole: 'DONOR' });
  assert.equal(publicReports.find(d => String(d._id) === String(adminData.dispute._id)).reports[0].details, undefined);
  await assert.rejects(governance.castVote(campaignId, { donorId: donor.id, vote: 'GENUINE' }), e => e.statusCode === 409);
  await GovernanceDispute.updateOne({ campaignId }, { 'voting.endDate': new Date(Date.now() - 1) });
  await assert.rejects(governance.castVote(campaignId, { donorId: donor.id, vote: 'GENUINE' }), e => e.statusCode === 409);
  const resolved = await governance.finalizeDispute(campaignId, admin.id);
  assert.equal(resolved.result, 'REJECTED');
  doc = await GovernanceDispute.findOne({ campaignId });
  assert.equal(doc.refunds.refundRecords[0].status, 'PENDING'); assert.equal(doc.refunds.refundRecords[0].txHash, undefined);
  assert.equal((await Donation.findOne({ donorId: donor.id, requestId: campaign._id })).status, 'CONFIRMED');
  await assert.rejects(governance.finalizeDispute(campaignId, admin.id), e => e.statusCode === 409);
});

test('a donor cannot vote twice through the two campaign voting endpoints', async () => {
  const session = await active({ resultsVisibility: 'LIVE' });
  await GovernanceDispute.create({ campaignId: session.campaignId, campaignTitle: 'Campaign review', beneficiaryId: fixtureBeneficiary._id,
    status: 'VOTING_OPEN', voting: { startDate: new Date(Date.now() - 1000), endDate: new Date(Date.now() + 3600000), votes: [] } });
  await submitVote(session.id, session.options[0].id, donor);
  await assert.rejects(governance.castVote(session.campaignId, { donorId: donor.id, vote: 'FRAUD' }), e => e.statusCode === 409);
  await governance.castVote(session.campaignId, { donorId: secondDonor.id, vote: 'FRAUD' });
  await assert.rejects(submitVote(session.id, session.options[0].id, secondDonor), e => e.statusCode === 409);
  const result = await getSession(session.id, donor);
  assert.equal(result.totalVotes, 2); assert.deepEqual(result.options.map(o => o.count), [1, 1]);
  const detail = await governance.getDisputeDetails(session.campaignId, secondDonor.id);
  assert.equal(detail.eligibility.hasVoted, true); assert.equal(detail.eligibility.votingPower, 1);
  assert.equal(detail.dispute.voting.totalWeight, 2);
  await Donation.create({ donorId: admin.id, requestId: session.campaignId, beneficiaryId: fixtureBeneficiary._id, amount: 1000, amountEth: .001, status: 'CONFIRMED' });
  await assert.rejects(submitVote(session.id, session.options[0].id, admin), e => e.statusCode === 403);
  await governance.finalizeDispute(session.campaignId, admin.id);
  assert.equal((await getSession(session.id, donor)).status, 'CLOSED');
});

test('voting seed adds consistent samples and preserves existing and later user votes on rerun', async () => {
  const existingSession = await active({ resultsVisibility: 'LIVE' });
  await submitVote(existingSession.id, existingSession.options[0].id, donor);
  const existingUser = await User.findById(donor.id).lean();
  const result = await seedVotingData();
  assert.deepEqual(result, { createdSessions: 6, skippedSessions: 0, createdVotes: 0, createdDemoUsers: 0 });
  const samples = await VotingSession.find({ description: /^SAMPLE DATA/ }).sort({ title: 1 });
  assert.equal(samples.length, 6);
  assert.deepEqual(samples.map(s => s.status).sort(), ['CLOSED', 'DRAFT', 'PAUSED', 'PUBLISHED', 'PUBLISHED', 'PUBLISHED']);
  for (const sample of samples) {
    assert.equal(sample.totalVotes, await Vote.countDocuments({ sessionId: sample._id }));
    assert.equal(sample.totalVotes, sample.options.reduce((sum, option) => sum + option.count, 0));
  }
  const review = samples.find(s => s.title.includes('Donor transparency'));
  const seedVoter = await User.create({ name: 'Seed vote tester', email: 'seed-voter@example.test', role: 'DONOR', status: 'ACTIVE', passwordHash: 'unused-test-hash' });
  await Donation.create({ donorId: seedVoter._id, requestId: review.campaignId, beneficiaryId: fixtureBeneficiary._id, amount: 100, amountEth: .001, status: 'CONFIRMED' });
  await submitVote(String(review._id), String(review.options[1]._id), { id: String(seedVoter._id), role: 'DONOR', status: 'ACTIVE' });
  const preserved = await VotingSession.findById(review._id).lean();
  const count = await AuditLog.countDocuments({ action: 'VOTING_DEMO_SEEDED' });
  const rerun = await seedVotingData({ now: new Date(Date.now() + 86400000) });
  assert.deepEqual(rerun, { createdSessions: 0, skippedSessions: 6, createdVotes: 0, createdDemoUsers: 0 });
  assert.deepEqual(await VotingSession.findById(review._id).lean(), preserved);
  assert.equal(await AuditLog.countDocuments({ action: 'VOTING_DEMO_SEEDED' }), count);
  assert.equal((await getSession(existingSession.id, donor)).totalVotes, 1);
  assert.deepEqual(await User.findById(donor.id).lean(), existingUser);
});


test('confirmed donors vote immediately without a session and cannot vote twice', async () => {
  const campaign = await FundRequest.create({ beneficiaryId: fixtureBeneficiary._id, title: 'Immediate voting', description: 'Fixture', purpose: 'Water', requestedAmount: 1000 });
  const route = `/campaigns/${campaign.id}`;
  assert.equal((await request(`${route}/votes`, null, 'POST', { choice: 'GENUINE' })).status, 401);
  assert.equal((await request(`${route}/votes`, other, 'POST', { choice: 'GENUINE' })).status, 403);
  const donation = await Donation.create({ donorId: donor.id, requestId: campaign._id, beneficiaryId: fixtureBeneficiary._id, amount: 100, amountEth: .001, status: 'PENDING_CONFIRMATION' });
  assert.equal((await request(`${route}/eligibility`, donor)).status, 200);
  assert.equal((await request(`${route}/votes`, donor, 'POST', { choice: 'GENUINE' })).status, 403);
  donation.status = 'CONFIRMED'; await donation.save();
  assert.equal((await (await request(`${route}/eligibility`, donor)).json()).data.canVote, true);
  assert.equal((await request(`${route}/votes`, donor, 'POST', { choice: 'OTHER' })).status, 400);
  assert.equal((await request(`${route}/votes`, secondDonor, 'POST', { choice: 'FRAUD' })).status, 403);
  assert.equal((await request(`${route}/votes`, donor, 'POST', { choice: 'GENUINE' })).status, 201);
  assert.equal((await request(`${route}/votes`, donor, 'POST', { choice: 'FRAUD' })).status, 409);
  const result = (await (await request(`${route}/eligibility`, donor)).json()).data;
  assert.equal(result.hasVoted, true); assert.equal(result.choice, 'GENUINE'); assert.equal(result.canVote, false);
  const session = await createSession(payload({ campaignId: campaign.id }), admin);
  await transitionSession(session.id, 'publish', admin);
  await assert.rejects(submitVote(session.id, session.options[1].id, donor), e => e.statusCode === 409);
});


test('beneficiaries cannot access voting lists, details or campaign eligibility', async () => {
  for (const route of ['', '/mine/campaigns', `/${fixtureCampaign.id}`, `/campaigns/${fixtureCampaign.id}/eligibility`]) {
    assert.equal((await request(route, other)).status, 403);
  }
});


test('new confirmed donations replace the previous review while keeping one donor vote', async () => {
  const campaign = await FundRequest.create({ beneficiaryId: fixtureBeneficiary._id, title: 'Repeat donation review', description: 'Fixture', purpose: 'Water', requestedAmount: 1000 });
  const route = `/campaigns/${campaign.id}`;
  const makeDonation = (user, offset) => Donation.create({ donorId: user.id, requestId: campaign._id, beneficiaryId: fixtureBeneficiary._id, amount: 100, amountEth: .001, status: 'CONFIRMED', confirmedAt: new Date(Date.now() + offset) });
  const first = await makeDonation(donor, 0);
  const cast = donation => request(`${route}/votes`, donor, 'POST', { choice: 'FRAUD', donationId: donation.id });
  assert.equal((await request(`${route}/votes`, donor, 'POST', { choice: 'GENUINE', donationId: first.id })).status, 201);
  assert.equal((await cast(first)).status, 409);
  const second = await makeDonation(donor, 1000);
  const eligibility = (await (await request(`${route}/eligibility?donationId=${second.id}`, donor)).json()).data;
  assert.equal(eligibility.canVote, true); assert.equal(eligibility.hasVoted, true);
  const foreign = await makeDonation(secondDonor, 2000);
  assert.equal((await cast(foreign)).status, 409);
  assert.equal((await cast(second)).status, 201);
  assert.equal((await cast(first)).status, 409);
  assert.equal((await cast(second)).status, 409);
  const session = await createSession(payload({ campaignId: campaign.id, resultsVisibility: 'LIVE' }), admin);
  await transitionSession(session.id, 'publish', admin);
  const results = await getSession(session.id, donor);
  assert.equal(results.totalVotes, 1);
  assert.deepEqual(results.options.map(option => option.count), [0, 1]);
});


test('admin campaign details include donor participation and percentages; donors cannot see voter identities', async () => {
  const session = await active({ resultsVisibility: 'LIVE' });
  await submitVote(session.id, session.options[0].id, donor);
  const doc = await VotingSession.findById(session.id);
  const adminView = await governance.getDisputeDetails(String(doc.campaignId), admin.id, 'ADMIN');
  assert.equal(adminView.voterDetails.eligibleDonors, 2);
  assert.equal(adminView.voterDetails.totalVotes, 1);
  assert.equal(adminView.voterDetails.genuinePercentage, 100);
  assert.equal(adminView.voterDetails.fraudPercentage, 0);
  assert.equal(adminView.voterDetails.rows.find(r => r.donorId === donor.id).choice, 'Genuine');
  assert.equal(adminView.voterDetails.rows.find(r => r.donorId === secondDonor.id).choice, null);
  const donorView = await governance.getDisputeDetails(String(doc.campaignId), donor.id, 'DONOR');
  assert.equal(donorView.voterDetails, undefined);
});


test('threshold updates refresh active campaign details and lists', async () => {
  const session = await active();
  const record = await VotingSession.findById(session.id);
  const campaignId = String(record.campaignId);
  await GovernanceDispute.create({ campaignId, campaignTitle: 'Threshold campaign', beneficiaryId: fixtureBeneficiary._id, threshold: 3, status: 'ACTIVE_CAMPAIGN' });
  await governance.updateGovernanceConfig({ threshold: 5, adminUserId: admin.id });
  assert.equal((await governance.getGovernanceConfig()).reportThreshold, 5);
  assert.equal((await governance.getDisputeDetails(campaignId, admin.id, 'ADMIN')).dispute.threshold, 5);
  const list = await governance.getAllDisputes({ actorRole: 'ADMIN' });
  const saved = await GovernanceDispute.findOne({ campaignId });
  assert.equal(list.find(d => String(d._id) === String(saved._id)).threshold, 5);
  assert.equal((await GovernanceDispute.findOne({ campaignId })).threshold, 5);
});


test('post-donation reviews finalize directly and approved campaigns become available for release', async () => {
  for (const choice of ['GENUINE', 'FRAUD']) {
    const campaign = await FundRequest.create({ beneficiaryId: fixtureBeneficiary._id, title: 'Finalize campaign review', description: 'Fixture', purpose: 'Water', requestedAmount: 1000, status: 'APPROVED' });
    const donation = await Donation.create({ donorId: donor.id, requestId: campaign._id, beneficiaryId: fixtureBeneficiary._id, amount: 100, amountEth: .001, status: 'CONFIRMED' });
    assert.equal((await request(`/campaigns/${campaign.id}/votes`, donor, 'POST', { choice, donationId: donation.id })).status, 201);
    await governance.finalizeDispute(campaign.id, admin.id);
    const dispute = await GovernanceDispute.findOne({ campaignId: campaign._id });
    const saved = await FundRequest.findById(campaign.id);
    assert.equal(dispute.status, choice === 'GENUINE' ? 'RESOLVED_APPROVED' : 'RESOLVED_REJECTED');
    assert.ok(dispute.voting.resolvedAt);
    assert.equal(saved.status, choice === 'GENUINE' ? 'APPROVED' : 'REJECTED');
    assert.equal(saved.isFrozen, choice === 'FRAUD');
    if (choice === 'FRAUD') {
      const releaseUrl = base.replace('/voting', `/admin/requests/${campaign.id}/release`);
      const response = await fetch(releaseUrl, { method: 'POST', headers: { Authorization: `Bearer ${generateToken({ id: admin.id })}` } });
      assert.equal(response.status, 409);
      assert.match((await response.json()).error.message, /Only approved campaigns/);
      assert.ok(!(await FundRequest.findById(campaign.id)).releaseTxHash);
      const historyUrl = base.replace('/voting', '/donations/me?limit=100');
      const donorHeaders = { Authorization: `Bearer ${generateToken({ id: donor.id })}` };
      const history = await (await fetch(historyUrl, { headers: donorHeaders })).json();
      const item = history.data.find(d => d._id === donation.id);
      assert.equal(item.refund.amount, 100); assert.equal(item.refund.status, 'PENDING');
      assert.equal(item.refund.refundedAt, null); assert.equal(item.refund.reference, null);
      await GovernanceDispute.updateOne({ campaignId: campaign._id }, { $set: { 'refunds.refundRecords.0.status': 'PROCESSED', 'refunds.refundRecords.0.txHash': 'refund_test_reference', 'refunds.refundRecords.0.refundedAt': new Date() } });
      const completed = await (await fetch(historyUrl, { headers: donorHeaders })).json();
      assert.equal(completed.data.find(d => d._id === donation.id).refund.status, 'COMPLETED');
      assert.equal(completed.data.find(d => d._id === donation.id).refund.reference, 'refund_test_reference');

    }

    await assert.rejects(governance.finalizeDispute(campaign.id, admin.id), e => e.statusCode === 409);
  }
});


test('admin reviews include donated campaigns without reports and show latest vote timestamp', async () => {
  const campaign = await FundRequest.create({ beneficiaryId: fixtureBeneficiary._id, title: 'Solar review fixture', description: 'Fixture', purpose: 'Lights', requestedAmount: 1000, status: 'APPROVED' });
  const donation = await Donation.create({ donorId: donor.id, requestId: campaign._id, beneficiaryId: fixtureBeneficiary._id, amount: 100, amountEth: .001, status: 'CONFIRMED' });
  let list = await governance.getAllDisputes({ actorRole: 'ADMIN' });
  let row = list.find(d => String(d.campaignId?._id || d.campaignId) === campaign.id);
  assert.ok(row); assert.equal(row.voting.totalWeight, 0); assert.equal(row.voting.lastVoteAt, null);
  assert.equal(await GovernanceDispute.countDocuments({ campaignId: campaign.id }), 0);
  assert.equal((await request(`/campaigns/${campaign.id}/votes`, donor, 'POST', { choice: 'GENUINE', donationId: donation.id })).status, 201);
  list = await governance.getAllDisputes({ actorRole: 'ADMIN' });
  row = list.find(d => String(d.campaignId?._id || d.campaignId) === campaign.id);
  assert.equal(row.voting.totalWeight, 1); assert.equal(row.voting.approveWeight, 1); assert.equal(row.voting.rejectWeight, 0);
  assert.ok(Number.isFinite(+new Date(row.voting.lastVoteAt)));
});
