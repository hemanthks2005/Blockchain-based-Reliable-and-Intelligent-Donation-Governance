import mongoose from 'mongoose';
import { CampaignBallot } from '../models/CampaignBallot.js';
import { Donation } from '../models/Donation.js';
import { User } from '../models/User.js';
import { GovernanceDispute } from '../models/GovernanceDispute.js';
import { VotingSession, Vote } from '../models/VotingSession.js';
import { FundRequest } from '../models/FundRequest.js';

const error = (statusCode, message) => { throw Object.assign(new Error(message), { statusCode }); };
const ids = id => [String(id), new mongoose.Types.ObjectId(String(id))];
export const isGenuine = choice => ['GENUINE', 'APPROVE'].includes(choice);

export async function campaignDonationTotals(userId, campaignIds, tx = null) {
  if (!campaignIds.length) return new Map();
  const donations = await Donation.find({ donorId: { $in: ids(userId) }, requestId: { $in: campaignIds.flatMap(ids) },
    status: { $in: ['CONFIRMED', 'ALLOCATED', 'COMPLETED'] }, amount: { $gt: 0 } }).select('requestId amount').session(tx).lean();
  const totals = new Map();
  for (const d of donations) if (Number.isFinite(d.amount)) totals.set(String(d.requestId), (totals.get(String(d.requestId)) || 0) + d.amount);
  return totals;
}

// Canonical ballots also include historical records, so upgrading never permits a second vote.
export async function campaignBallots(campaignId, tx = null) {
  const ledger = await CampaignBallot.find({ campaignId }).session(tx).lean();
  const dispute = await GovernanceDispute.findOne({ campaignId }).select('voting.votes').session(tx).lean();
  const sessions = await VotingSession.find({ campaignId }).select('_id options').session(tx).lean();
  const stored = sessions.length ? await Vote.find({ sessionId: { $in: sessions.map(s => s._id) } }).session(tx).lean() : [];
  const ballots = ledger.map(v => ({ donorId: v.donorId, vote: v.choice, votedAt: v.updatedAt || v.createdAt }));
  ballots.push(...(dispute?.voting?.votes || []).map(v => ({ donorId: v.donorId, vote: isGenuine(v.vote) ? 'GENUINE' : 'FRAUD', votedAt: v.votedAt })));
  for (const v of stored) {
    const session = sessions.find(s => String(s._id) === String(v.sessionId));
    const label = session.options.find(o => String(o._id) === String(v.optionId))?.label;
    if (['Genuine', 'Fraud'].includes(label)) ballots.push({ donorId: v.voterId, vote: label.toUpperCase(), votedAt: v.createdAt });
  }
  // The current ledger supersedes historical session and dispute choices.
  const unique = new Map(ledger.map(v => [String(v.donorId), { donorId: v.donorId, vote: v.choice, votedAt: v.updatedAt || v.createdAt, weight: 1 }]));
  for (const ballot of ballots.sort((a, b) => new Date(a.votedAt) - new Date(b.votedAt))) {
    if (!unique.has(String(ballot.donorId))) unique.set(String(ballot.donorId), { ...ballot, weight: 1 });
  }
  return [...unique.values()];
}

export async function repeatDonationEligibility(campaignId, donorId, donationId, tx = null) {
  if (!donationId || !/^[a-f\d]{24}$/i.test(String(donationId))) return false;
  const latest = await Donation.findOne({ donorId: { $in: ids(donorId) }, requestId: { $in: ids(campaignId) },
    status: { $in: ['CONFIRMED', 'ALLOCATED', 'COMPLETED'] }, amount: { $gt: 0 } })
    .sort({ confirmedAt: -1, createdAt: -1, _id: -1 }).session(tx).lean();
  if (!latest || String(latest._id) !== String(donationId)) return false;
  const existing = await CampaignBallot.findOne({ campaignId, donorId }).session(tx).lean();
  if (existing?.donationId) return String(existing.donationId) !== String(donationId);
  const previous = (await campaignBallots(campaignId, tx)).find(v => String(v.donorId) === String(donorId));
  return !previous || new Date(latest.confirmedAt || latest.createdAt) > new Date(previous.votedAt);
}

export async function recordCampaignBallot(campaignId, donorId, choice, tx, donationId = null) {
  if (!await FundRequest.exists({ _id: campaignId }).session(tx)) error(404, 'Campaign not found');
  if (await GovernanceDispute.exists({ campaignId, status: { $in: ['RESOLVED_APPROVED', 'RESOLVED_REJECTED'] } }).session(tx)) error(409, 'This campaign review has already been resolved');
  const user = await User.findById(donorId).select('role status').session(tx);
  if (user?.role !== 'DONOR' || user.status !== 'ACTIVE') error(403, 'Only active donors who donated to this campaign can vote');
  const totals = await campaignDonationTotals(donorId, [campaignId], tx);
  if (!(totals.get(String(campaignId)) > 0)) error(403, 'A confirmed donation to this particular campaign is required');
  const previous = (await campaignBallots(campaignId, tx)).some(v => String(v.donorId) === String(donorId));
  if (donationId && !await repeatDonationEligibility(campaignId, donorId, donationId, tx)) error(409, 'A new confirmed donation to this campaign is required to update your review.');
  if (previous && !donationId) error(409, 'You have already voted for this campaign. Donate again to update your review.');
  await CampaignBallot.findOneAndUpdate({ campaignId, donorId }, { $set: { choice, ...(donationId ? { donationId } : {}) } }, { upsert: true, new: true, session: tx, runValidators: true });
}

export async function campaignEligibleDonorCount(campaignId) {
  if (!campaignId) return 0;
  const donations = await Donation.find({ requestId: { $in: ids(campaignId) }, amount: { $gt: 0 }, status: { $in: ['CONFIRMED', 'ALLOCATED', 'COMPLETED'] } }).select('donorId').lean();
  const donors = [...new Set(donations.map(d => String(d.donorId)))].filter(id => /^[a-f\d]{24}$/i.test(id));
  return User.countDocuments({ _id: { $in: donors }, role: 'DONOR', status: 'ACTIVE' });
}
