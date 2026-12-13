import mongoose from 'mongoose';
import { Donation } from '../models/Donation.js';
import { FundRequest } from '../models/FundRequest.js';
import { GovernanceDispute } from '../models/GovernanceDispute.js';
import { VotingSession, Vote } from '../models/VotingSession.js';
import { CampaignBallot } from '../models/CampaignBallot.js';
import { ready, sessionStatus } from './voting.service.js';
import { isGenuine } from './campaign-ballot.service.js';

// One bulk lookup for the current donor, including campaigns without an open vote.
export async function donorVotingOverview(user) {
  await ready();
  const userId = String(user.id || user._id);
  const donations = await Donation.find({ donorId: { $in: [userId, new mongoose.Types.ObjectId(userId)] } })
    .select('requestId requestTitle amount status createdAt').lean().maxTimeMS(10000);
  const confirmed = donations.filter(d => ['CONFIRMED', 'ALLOCATED', 'COMPLETED'].includes(d.status) && Number(d.amount) > 0);
  const grouped = new Map();
  for (const d of confirmed) {
    const id = String(d.requestId?._id || d.requestId);
    if (!/^[a-f\d]{24}$/i.test(id)) continue;
    const group = grouped.get(id) || { campaignId: id, title: d.requestTitle || 'Supported campaign', donationAmount: 0, donationCount: 0 };
    group.donationAmount += Number(d.amount); group.donationCount++;
    grouped.set(id, group);
  }
  const ids = [...grouped.keys()];
  const [campaigns, disputes, sessions, ballots, oldVotes] = ids.length ? await Promise.all([
    FundRequest.find({ _id: { $in: ids } }).select('title status').lean().maxTimeMS(10000),
    GovernanceDispute.find({ campaignId: { $in: ids } }).select('campaignId status voting.startDate voting.endDate voting.votes.donorId voting.votes.vote').lean().maxTimeMS(10000),
    VotingSession.find({ campaignId: { $in: ids }, status: { $ne: 'DRAFT' } }).select('campaignId status startDate endDate options').lean().maxTimeMS(10000),
    CampaignBallot.find({ campaignId: { $in: ids }, donorId: userId }).select('campaignId choice').lean().maxTimeMS(10000),
    Vote.find({ voterId: userId }).select('sessionId optionId').lean().maxTimeMS(10000),
  ]) : [[], [], [], [], []];
  const now = new Date();
  const opportunities = [...grouped.values()].map(group => {
    const campaign = campaigns.find(c => String(c._id) === group.campaignId);
    const dispute = disputes.find(d => String(d.campaignId) === group.campaignId);
    const related = sessions.filter(s => String(s.campaignId) === group.campaignId);
    const recorded = ballots.find(b => String(b.campaignId) === group.campaignId);
    const oldDisputeVote = dispute?.voting?.votes?.find(v => String(v.donorId) === userId);
    const oldSessionVote = oldVotes.find(v => related.some(s => String(s._id) === String(v.sessionId)));
    const oldLabel = oldSessionVote && related.find(s => String(s._id) === String(oldSessionVote.sessionId))?.options.find(o => String(o._id) === String(oldSessionVote.optionId))?.label;
    const choice = recorded?.choice || oldDisputeVote?.vote || (['Genuine', 'Fraud'].includes(oldLabel) ? oldLabel.toUpperCase() : null);
    const result = { ...group, title: campaign?.title || group.title, isEligible: !!campaign, hasVoted: !!choice,
      userVote: choice ? (isGenuine(choice) ? 'Genuine' : 'Fraud') : null, state: 'NOT_OPEN', source: null, sessionId: null,
      message: 'Your donation is confirmed. Voting has not been opened for this campaign yet.' };
    if (!campaign) return { ...result, state: 'UNAVAILABLE', message: 'The campaign record is unavailable. Your donation is still recorded.' };
    if (choice) return { ...result, state: 'VOTED', message: `Your ${result.userVote} vote is recorded and final.` };
    if (['RESOLVED_APPROVED', 'RESOLVED_REJECTED'].includes(dispute?.status)) return { ...result, state: 'CLOSED', message: 'This campaign review has already been resolved.' };
    const active = related.find(s => sessionStatus(s, now) === 'ACTIVE' && s.options.length === 2 && s.options[0].label === 'Genuine' && s.options[1].label === 'Fraud');
    if (active) return { ...result, state: 'OPEN', source: 'SESSION', sessionId: String(active._id), endDate: active.endDate, message: 'You can now cast your one final vote.' };
    if (['VOTING_OPEN', 'EVIDENCE_SUBMITTED'].includes(dispute?.status) && dispute.voting?.startDate && dispute.voting?.endDate && new Date(dispute.voting.startDate) <= now && new Date(dispute.voting.endDate) > now) {
      return { ...result, state: 'OPEN', source: 'DISPUTE', endDate: dispute.voting.endDate, message: 'Review the evidence and cast your one final vote.' };
    }
    const upcoming = related.filter(s => sessionStatus(s, now) === 'UPCOMING').sort((a, b) => new Date(a.startDate) - new Date(b.startDate))[0];
    if (upcoming) return { ...result, state: 'UPCOMING', sessionId: String(upcoming._id), startDate: upcoming.startDate, message: 'Your campaign vote is scheduled and will open at the listed time.' };
    if (related.some(s => sessionStatus(s, now) === 'PAUSED')) return { ...result, state: 'PAUSED', message: 'An administrator has paused voting for this campaign.' };
    if (dispute?.status === 'FROZEN_PENDING_EVIDENCE') return { ...result, state: 'AWAITING_EVIDENCE', source: 'DISPUTE', message: 'The beneficiary must submit evidence before voting can open.' };
    if (related.some(s => sessionStatus(s, now) === 'CLOSED') || (dispute?.voting?.endDate && new Date(dispute.voting.endDate) <= now)) return { ...result, state: 'CLOSED', message: 'The voting period for this campaign has ended.' };
    return result;
  });
  const rank = { OPEN: 0, UPCOMING: 1, AWAITING_EVIDENCE: 2, NOT_OPEN: 3, PAUSED: 4, VOTED: 5, CLOSED: 6, UNAVAILABLE: 7 };
  opportunities.sort((a, b) => rank[a.state] - rank[b.state] || a.title.localeCompare(b.title));
  return { totalDonations: donations.length, confirmedDonations: confirmed.length,
    totalPaidAmount: confirmed.reduce((sum, d) => sum + Number(d.amount), 0), campaignsSupported: grouped.size,
    openVotes: opportunities.filter(c => c.state === 'OPEN').length, campaigns: opportunities };
}
