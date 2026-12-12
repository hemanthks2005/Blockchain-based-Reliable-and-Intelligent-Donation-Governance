import mongoose from 'mongoose';
import { VotingSession, Vote } from '../models/VotingSession.js';
import { AuditLog } from '../models/AuditLog.js';
import { User } from '../models/User.js';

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
export function eligible(session, user) {
  if (!user || user.status !== 'ACTIVE') return false;
  if (session.eligibility === 'ALL') return true;
  if (session.eligibility === 'ALLOWLIST') return session.eligibleUserIds.some(id => String(id) === String(user.id || user._id));
  return session.eligibility === user.role;
}
export function validateSession(body) {
  if (!body || typeof body !== 'object') fail(400, 'Session details are required');
  const text = (value, max, field) => {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) fail(400, `${field} is invalid (maximum ${max} characters)`);
    return value.trim();
  };
  const title = text(body.title, 160, 'Title');
  const description = text(body.description, 5000, 'Description');
  if (!Array.isArray(body.options) || body.options.length < 2 || body.options.length > 20) fail(400, 'Provide between 2 and 20 options');
  const labels = body.options.map(o => text(o, 200, 'Option'));
  if (new Set(labels.map(o => o.toLowerCase())).size !== labels.length) fail(400, 'Options must be distinct');
  const startDate = new Date(body.startDate), endDate = new Date(body.endDate);
  if (!body.startDate || !body.endDate || !Number.isFinite(+startDate) || !Number.isFinite(+endDate) || endDate <= startDate || endDate <= new Date()) fail(400, 'End date must be in the future and after the start date');
  const eligibility = body.eligibility || 'ALL';
  if (!['ALL', 'DONOR', 'BENEFICIARY', 'ALLOWLIST'].includes(eligibility)) fail(400, 'Invalid eligibility rule');
  const eligibleUserIds = body.eligibleUserIds || [];
  if (!Array.isArray(eligibleUserIds) || eligibleUserIds.length > 1000) fail(400, 'Invalid voter allowlist');
  eligibleUserIds.forEach(objectId);
  if (eligibility === 'ALLOWLIST' && !eligibleUserIds.length) fail(400, 'Allowlist must contain at least one user ID');
  const resultsVisibility = body.resultsVisibility || 'AFTER_CLOSE';
  if (!['LIVE', 'AFTER_CLOSE', 'ADMIN_ONLY'].includes(resultsVisibility)) fail(400, 'Invalid results visibility');
  if (body.allowVoteChange !== undefined && typeof body.allowVoteChange !== 'boolean') fail(400, 'Vote change setting must be a boolean');
  return { title, description, options: labels.map(label => ({ label, count: 0 })), startDate, endDate, eligibility,
    eligibleUserIds: [...new Set(eligibleUserIds)], resultsVisibility, allowVoteChange: body.allowVoteChange || false };
}
let initialized;
export async function ready() {
  if (mongoose.connection.readyState !== 1) fail(503, 'Voting requires a connected MongoDB database. No temporary ballots are accepted.');
  if (!initialized) initialized = Promise.all([VotingSession.init(), Vote.init(), AuditLog.init()]).catch(err => { initialized = null; throw err; });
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
export function publicSession(doc, user, vote) {
  const status = sessionStatus(doc);
  const isAdmin = user?.role === 'ADMIN';
  const resultsVisible = isAdmin || doc.resultsVisibility === 'LIVE' || (doc.resultsVisibility === 'AFTER_CLOSE' && status === 'CLOSED');
  return {
    id: String(doc._id), title: doc.title, description: doc.description, status, startDate: doc.startDate, endDate: doc.endDate,
    eligibility: doc.eligibility, allowVoteChange: doc.allowVoteChange, resultsVisibility: doc.resultsVisibility,
    revision: doc.revision, resultsVisible, totalVotes: resultsVisible ? doc.totalVotes : null,
    options: doc.options.map(o => ({ id: String(o._id), label: o.label, ...(resultsVisible ? { count: o.count, percentage: doc.totalVotes ? Math.round(o.count / doc.totalVotes * 10000) / 100 : 0 } : {}) })),
    isEligible: eligible(doc, user), hasVoted: !!vote, userOptionId: vote ? String(vote.optionId) : null,
    ...(isAdmin ? { eligibleUserIds: doc.eligibleUserIds.map(String) } : {}),
  };
}
export async function listSessions(user, filter) {
  await ready();
  if (filter && !['DRAFT', 'UPCOMING', 'ACTIVE', 'PAUSED', 'CLOSED'].includes(filter)) fail(400, 'Invalid status filter');
  const docs = await VotingSession.find(user?.role === 'ADMIN' ? {} : { status: { $ne: 'DRAFT' } }).select('+eligibleUserIds').sort({ createdAt: -1 }).limit(200);
  const votes = user ? await Vote.find({ voterId: user.id || user._id, sessionId: { $in: docs.map(d => d._id) } }) : [];
  return docs.map(d => publicSession(d, user, votes.find(v => String(v.sessionId) === String(d._id)))).filter(d => !filter || d.status === filter);
}
export async function getSession(id, user) {
  await ready();
  const doc = await find(id);
  if (doc.status === 'DRAFT' && user?.role !== 'ADMIN') fail(404, 'Voting session not found');
  const vote = user ? await Vote.findOne({ sessionId: id, voterId: user.id || user._id }) : null;
  return publicSession(doc, user, vote);
}
export async function createSession(body, user) {
  const fields = validateSession(body);
  return transaction(async tx => {
    const [doc] = await VotingSession.create([{ ...fields, creatorId: user.id || user._id }], { session: tx });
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
    Object.assign(doc, fields); doc.revision++;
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
    if (!eligible(doc, user)) fail(403, 'You are not eligible to vote in this session');
    const option = doc.options.id(optionId);
    if (!option) fail(400, 'Option does not belong to this voting session');
    let vote = await Vote.findOne({ sessionId: id, voterId: user.id || user._id }).session(tx);
    if (vote && String(vote.optionId) === optionId) return { session: publicSession(doc, user, vote), message: 'Your vote is already recorded.' };
    if (vote && !doc.allowVoteChange) fail(409, 'You have already voted. Vote changes are disabled.');
    if (vote) {
      const previous = doc.options.id(vote.optionId);
      if (!previous || previous.count < 1) fail(409, 'Vote counts require administrative review');
      previous.count--; vote.optionId = optionId;
      await vote.save({ session: tx });
    } else {
      [vote] = await Vote.create([{ sessionId: id, voterId: user.id || user._id, optionId }], { session: tx });
      doc.totalVotes++;
    }
    option.count++; doc.revision++;
    // Writing the session serializes ballots against administrative state changes.
    await doc.save({ session: tx });
    await audit(user, 'VOTING_BALLOT_RECORDED', doc._id, {}, tx);
    return { session: publicSession(doc, user, vote), message: 'Your vote has been recorded successfully.' };
  });
}
export async function statistics(id) {
  await ready(); const doc = await find(id);
  const criteria = { status: 'ACTIVE', ...(doc.eligibility === 'ALLOWLIST' ? { _id: { $in: doc.eligibleUserIds } } : doc.eligibility === 'ALL' ? {} : { role: doc.eligibility }) };
  const eligibleUsers = await User.countDocuments(criteria);
  const auditLogs = await AuditLog.find({ entityType: 'VOTING_SESSION', entityId: id }).sort({ timestamp: -1 }).limit(100).select('action actorRole timestamp metadata');
  return { totalVotes: doc.totalVotes, eligibleUsers, participationPercentage: eligibleUsers ? Math.round(doc.totalVotes / eligibleUsers * 10000) / 100 : 0, auditLogs };
}
