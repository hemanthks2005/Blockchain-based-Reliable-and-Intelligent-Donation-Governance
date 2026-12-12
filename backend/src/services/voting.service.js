import mongoose from 'mongoose';
import { VotingSession, Vote } from '../models/VotingSession.js';
import { AuditLog } from '../models/AuditLog.js';
import { User } from '../models/User.js';
import { FundRequest } from '../models/FundRequest.js';
import { CampaignBallot } from '../models/CampaignBallot.js';
import { campaignDonationTotals, campaignBallots, recordCampaignBallot, campaignEligibleDonorCount } from './campaign-ballot.service.js';

export function fail(statusCode, message) { throw Object.assign(new Error(message), { statusCode }); }
export function objectId(value) {
  if (typeof value !== 'string' || !/^[a-f\d]{24}$/i.test(value)) fail(400, 'Invalid identifier');
  return value;
}
export function sessionStatus(session, now = new Date()) {
  if (session.status === 'DRAFT') return session.status;
  if (session.status === 'CLOSED' || new Date(session.endDate) <= now) return 'CLOSED';
  if (session.status === 'PAUSED') return session.status;
  return new Date(session.startDate) > now ? 'UPCOMING' : 'ACTIVE';
}
export function eligible(session, user, donationAmount = 0) {
  return !!session.campaignId && user?.role === 'DONOR' && user.status === 'ACTIVE' && Number.isFinite(donationAmount) && donationAmount > 0;
}
export function validateSession(body) {
  if (!body || typeof body !== 'object') fail(400, 'Session details are required');
  const text = (value, max, field) => {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) fail(400, `${field} is invalid (maximum ${max} characters)`);
    return value.trim();
  };
  const title = text(body.title, 160, 'Title');
  const description = text(body.description, 5000, 'Description');
  const campaignId = objectId(body.campaignId);
  const labels = ['Genuine', 'Fraud'];
  if (body.options && (!Array.isArray(body.options) || body.options.length !== 2 || body.options.some((label, i) => label !== labels[i]))) fail(400, 'Campaign voting options must be Genuine and Fraud');
  const startDate = new Date(body.startDate), endDate = new Date(body.endDate);
  if (!body.startDate || !body.endDate || !Number.isFinite(+startDate) || !Number.isFinite(+endDate) || endDate <= startDate || endDate <= new Date()) fail(400, 'End date must be in the future and after the start date');
  if (body.eligibility && body.eligibility !== 'DONOR') fail(400, 'Only campaign donors may be eligible');
  if (body.allowVoteChange !== undefined && body.allowVoteChange !== false) fail(400, 'Campaign votes are final and cannot be changed');
  if (body.eligibleUserIds && (!Array.isArray(body.eligibleUserIds) || body.eligibleUserIds.length)) fail(400, 'Campaign eligibility is determined by confirmed donations');
  const resultsVisibility = body.resultsVisibility || 'AFTER_CLOSE';
  if (!['LIVE', 'AFTER_CLOSE', 'ADMIN_ONLY'].includes(resultsVisibility)) fail(400, 'Invalid results visibility');
  return { title, description, campaignId, options: labels.map(label => ({ label, count: 0 })), startDate, endDate,
    eligibility: 'DONOR', eligibleUserIds: [], resultsVisibility, allowVoteChange: false };
}
let initialized;
export async function ready() {
  if (mongoose.connection.readyState !== 1) fail(503, 'Voting requires a connected MongoDB database. No temporary ballots are accepted.');
  if (!initialized) initialized = Promise.all([VotingSession.init(), Vote.init(), AuditLog.init(), CampaignBallot.init()]).catch(err => { initialized = null; throw err; });
  await initialized;
}
export async function transaction(work) {
  await ready();
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(() => work(session));
  } catch (err) {
    if (err.code === 20 || /Transaction numbers are only allowed|replica set member or mongos/.test(err.message)) fail(503, 'Voting requires MongoDB configured as a replica set for transactions.');
    if (err.code === 11000) fail(409, 'A vote was submitted concurrently. Refresh to see your recorded vote.');
    throw err;
  } finally { await session.endSession(); }
}
export async function audit(user, action, id, metadata, dbSession) {
  await AuditLog.create([{ actorId: user.id || user._id, actorRole: user.role, action, entityType: 'VOTING_SESSION', entityId: id, metadata }], dbSession ? { session: dbSession } : {});
}
async function find(id, dbSession) {
  const doc = await VotingSession.findById(objectId(id)).select('+eligibleUserIds').session(dbSession || null);
  if (!doc) fail(404, 'Voting session not found');
  return doc;
}
export function publicSession(doc, user, vote, donationAmount = 0) {
  const status = sessionStatus(doc);
  const isAdmin = user?.role === 'ADMIN';
  const resultsVisible = isAdmin || doc.resultsVisibility === 'LIVE' || (doc.resultsVisibility === 'AFTER_CLOSE' && status === 'CLOSED');
  return {
    id: String(doc._id), title: doc.title, description: doc.description, status, startDate: doc.startDate, endDate: doc.endDate,
    campaignId: doc.campaignId ? String(doc.campaignId) : null, campaignTitle: doc.campaignTitle || '',
    eligibility: 'DONOR', allowVoteChange: false, resultsVisibility: doc.resultsVisibility,
    revision: doc.revision, resultsVisible, totalVotes: resultsVisible ? doc.totalVotes : null,
    options: doc.options.map(o => ({ id: String(o._id), label: o.label, ...(resultsVisible ? { count: o.count, percentage: doc.totalVotes ? Math.round(o.count / doc.totalVotes * 10000) / 100 : 0 } : {}) })),
    isEligible: eligible(doc, user, donationAmount), hasVoted: !!vote, userOptionId: vote ? String(vote.optionId) : null,
    ...(isAdmin ? { eligibleUserIds: doc.eligibleUserIds.map(String) } : {}),
  };
}
export async function listSessions(user, filter) {
  await ready();
  if (filter && !['DRAFT', 'UPCOMING', 'ACTIVE', 'PAUSED', 'CLOSED'].includes(filter)) fail(400, 'Invalid status filter');
  const docs = await VotingSession.find(user?.role === 'ADMIN' ? {} : { status: { $ne: 'DRAFT' }, campaignId: { $exists: true } }).select('+eligibleUserIds').sort({ createdAt: -1 }).limit(200);
  const votes = user ? await Vote.find({ voterId: user.id || user._id, sessionId: { $in: docs.map(d => d._id) } }) : [];
  const totals = user?.role === 'DONOR' ? await campaignDonationTotals(user.id || user._id, docs.filter(d => d.campaignId).map(d => d.campaignId)) : new Map();
  const ballotCache = new Map();
  const result = await Promise.all(docs.map(async doc => {
    const key = String(doc.campaignId);
    if (doc.campaignId && !ballotCache.has(key)) ballotCache.set(key, campaignBallots(doc.campaignId));
    const ballot = doc.campaignId ? await applyCampaignResults(doc, user, await ballotCache.get(key)) : null;
    return publicSession(doc, user, ballot || votes.find(v => String(v.sessionId) === String(doc._id)), totals.get(String(doc.campaignId)) || 0);
  }));
  return result.filter(d => !filter || d.status === filter);
}
export async function getSession(id, user) {
  await ready();
  const doc = await find(id);
  if (doc.status === 'DRAFT' && user?.role !== 'ADMIN') fail(404, 'Voting session not found');
  const vote = user ? await Vote.findOne({ sessionId: id, voterId: user.id || user._id }) : null;
  const ballot = doc.campaignId ? await applyCampaignResults(doc, user) : null;
  const totals = user?.role === 'DONOR' && doc.campaignId ? await campaignDonationTotals(user.id || user._id, [doc.campaignId]) : new Map();
  return publicSession(doc, user, ballot || vote, totals.get(String(doc.campaignId)) || 0);
}
async function applyCampaignResults(doc, user, suppliedBallots) {
  const ballots = suppliedBallots || await campaignBallots(doc.campaignId);
  doc.totalVotes = ballots.length;
  for (const option of doc.options) option.count = ballots.filter(v => v.vote === option.label.toUpperCase()).length;
  const mine = ballots.find(v => String(v.donorId) === String(user?.id || user?._id));
  const option = mine && doc.options.find(o => o.label.toUpperCase() === mine.vote);
  return option ? { optionId: option._id } : null;
}
async function checkedCampaign(fields, tx) {
  const campaign = await FundRequest.findById(fields.campaignId).select('title').session(tx);
  if (!campaign) fail(404, 'Campaign not found');
  return campaign.title;
}
export async function createSession(body, user) {
  const fields = validateSession(body);
  return transaction(async tx => {
    const campaignTitle = await checkedCampaign(fields, tx);
    const [doc] = await VotingSession.create([{ ...fields, campaignTitle, creatorId: user.id || user._id }], { session: tx });
    await audit(user, 'VOTING_CREATED', doc._id, { title: doc.title }, tx);
    return publicSession(doc, user);
  });
}
export async function updateSession(id, body, user) {
  const fields = validateSession(body);
  return transaction(async tx => {
    const doc = await find(id, tx);
    if (doc.status !== 'DRAFT') fail(409, 'Only unpublished drafts can be edited');
    if (body.revision !== doc.revision) fail(409, 'Session changed. Reload before editing.');
    const campaignTitle = await checkedCampaign(fields, tx);
    Object.assign(doc, fields, { campaignTitle }); doc.revision++;
    await doc.save({ session: tx });
    await audit(user, 'VOTING_UPDATED', doc._id, {}, tx);
    return publicSession(doc, user);
  });
}
export async function transitionSession(id, action, user) {
  if (!['publish', 'start', 'pause', 'resume', 'close'].includes(action)) fail(400, 'Invalid voting action');
  return transaction(async tx => {
    const doc = await find(id, tx);
    const status = sessionStatus(doc);
    if (action === 'publish') {
      if (!doc.campaignId || doc.options.length !== 2 || doc.options[0].label !== 'Genuine' || doc.options[1].label !== 'Fraud') fail(409, 'Edit this draft to select a campaign with Genuine / Fraud options before publishing');
      await checkedCampaign(doc, tx);
      if (doc.status !== 'DRAFT' || doc.endDate <= new Date()) fail(409, 'Only a draft with a future end date can be published');
      if (doc.eligibility === 'ALLOWLIST') {
        const count = await User.countDocuments({ _id: { $in: doc.eligibleUserIds } }).session(tx);
        if (count !== doc.eligibleUserIds.length) fail(400, 'Allowlist contains unknown users');
      }
      doc.status = 'PUBLISHED';
    } else if (action === 'close') {
      if (doc.status === 'DRAFT' || doc.status === 'CLOSED') fail(409, 'Session cannot be closed in its current state');
      doc.status = 'CLOSED'; doc.closedAt = new Date();
    } else if (action === 'pause') {
      if (status !== 'ACTIVE') fail(409, 'Only active sessions can be paused');
      doc.status = 'PAUSED';
    } else if (action === 'resume') {
      if (doc.status !== 'PAUSED' || doc.endDate <= new Date()) fail(409, 'Only unexpired paused sessions can resume');
      doc.status = 'PUBLISHED';
    } else {
      if (status !== 'UPCOMING') fail(409, 'Only upcoming sessions can be started early');
      doc.startDate = new Date();
    }
    doc.revision++;
    await doc.save({ session: tx });
    await audit(user, `VOTING_${action.toUpperCase()}`, doc._id, {}, tx);
    return publicSession(doc, user);
  });
}
export async function submitVote(id, optionId, user) {
  objectId(optionId);
  return transaction(async tx => {
    const doc = await find(id, tx);
    if (sessionStatus(doc) !== 'ACTIVE') fail(409, 'Voting is not active or the deadline has passed');
    if (!doc.campaignId || doc.options.length !== 2 || doc.options[0].label !== 'Genuine' || doc.options[1].label !== 'Fraud') fail(409, 'This older session is not configured for campaign voting');
    const option = doc.options.id(optionId);
    if (!option) fail(400, 'Option does not belong to this voting session');
    await recordCampaignBallot(doc.campaignId, user.id || user._id, option.label.toUpperCase(), tx);
    const [vote] = await Vote.create([{ sessionId: id, voterId: user.id || user._id, optionId }], { session: tx });
    doc.totalVotes++;
    option.count++; doc.revision++;
    // Writing the session serializes ballots against administrative state changes.
    await doc.save({ session: tx });
    await audit(user, 'VOTING_BALLOT_RECORDED', doc._id, {}, tx);
    return { session: publicSession(doc, user, vote, 1), message: 'Your final vote has been recorded successfully.' };
  });
}
export async function statistics(id) {
  await ready(); const doc = await find(id);
  const eligibleUsers = await campaignEligibleDonorCount(doc.campaignId);
  if (doc.campaignId) await applyCampaignResults(doc);
  const auditLogs = await AuditLog.find({ entityType: 'VOTING_SESSION', entityId: id }).sort({ timestamp: -1 }).limit(100).select('action actorRole timestamp metadata');
  return { totalVotes: doc.totalVotes, eligibleUsers, participationPercentage: eligibleUsers ? Math.round(doc.totalVotes / eligibleUsers * 10000) / 100 : 0, auditLogs };
}
