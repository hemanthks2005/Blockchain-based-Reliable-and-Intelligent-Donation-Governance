import mongoose from 'mongoose';
import { transaction, fail, objectId, ready } from './voting.service.js';
import { getBeneficiaryById } from './beneficiary.service.js';
import { GovernanceConfig } from '../models/GovernanceConfig.js';
import { Donation } from '../models/Donation.js';
import { User } from '../models/User.js';
import { VotingSession } from '../models/VotingSession.js';
import { campaignDonationTotals, campaignBallots, recordCampaignBallot, isGenuine } from './campaign-ballot.service.js';
import { GovernanceDispute } from '../models/GovernanceDispute.js';
import { FundRequest } from '../models/FundRequest.js';
import { AuditLog } from '../models/AuditLog.js';
import { requestService } from './request.service.js';
import { donationService } from './donation.service.js';
import { logger } from '../utils/logger.js';

// In-memory store fallback for standalone dev mode
const inMemoryDisputes = new Map();
let globalReportThreshold = 2; // Configurable threshold (default 2 reports triggers freeze)

function isDbConnected() {
  return mongoose.connection.readyState === 1;
}

// Helper to record audit log
async function logGovernanceAudit({ actorId, actorRole, action, entityId, metadata, dbSession }) {
  try {
    if (isDbConnected()) {
      await AuditLog.create([{
        actorId,
        actorRole: actorRole || 'DONOR',
        action,
        entityType: 'GOVERNANCE_DISPUTE',
        entityId: entityId ? new mongoose.Types.ObjectId(entityId.toString()) : null,
        metadata: metadata || {},
        timestamp: new Date(),
      }], dbSession ? { session: dbSession } : {});
    }
    logger.info(`[GOVERNANCE AUDIT] ${action}: ${JSON.stringify(metadata)}`);
  } catch (err) {
    if (dbSession) throw err;
    logger.warn(`Could not create governance audit log: ${err.message}`);
  }
}

/**
 * 1. Get current governance configuration
 */
export async function getGovernanceConfig() {
  if (isDbConnected()) {
    const stored = await GovernanceConfig.findById('governance');
    globalReportThreshold = stored?.reportThreshold || 2;
  }
  return {
    reportThreshold: globalReportThreshold,
    votingWindowHours: 48,
    status: 'ACTIVE',
  };
}

/**
 * 2. Update governance configuration (Admin)
 */
export async function updateGovernanceConfig({ threshold, adminUserId }) {
  if (threshold === undefined) fail(400, 'A threshold is required');
  return transaction(async tx => {
  if (threshold !== undefined) {
    const parsed = Number(threshold);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1000) {
      const err = new Error('Threshold must be a positive integer greater than or equal to 1');
      err.statusCode = 400;
      throw err;
    }
    await GovernanceConfig.findOneAndUpdate({ _id: 'governance' }, { reportThreshold: parsed }, { upsert: true, session: tx });
    await GovernanceDispute.updateMany({ status: 'ACTIVE_CAMPAIGN' }, { $set: { threshold: parsed } }, { session: tx });
    await logGovernanceAudit({
      dbSession: tx,
      actorId: adminUserId,
      actorRole: 'ADMIN',
      action: 'GOVERNANCE_THRESHOLD_UPDATED',
      metadata: { newThreshold: parsed },
    });
  }
  return { reportThreshold: Number(threshold), votingWindowHours: 48, status: 'ACTIVE' };
  });
}

/**
 * Helper to find or create dispute object
 */
async function findOrCreateDispute(campaignId, campaignDoc, tx = null) {
  const cidStr = campaignId.toString();

  if (isDbConnected()) {
    let dispute = await GovernanceDispute.findOne({ campaignId }).session(tx);
    if (!dispute) {
      dispute = new GovernanceDispute({
        campaignId,
        campaignTitle: campaignDoc.title || 'Campaign Support',
        beneficiaryId: campaignDoc.beneficiaryId?._id || campaignDoc.beneficiaryId || '67abc1234567890123456791',
        beneficiaryName: campaignDoc.beneficiaryName || campaignDoc.beneficiaryId?.name || 'NGO Hope',
        status: 'ACTIVE_CAMPAIGN',
        threshold: globalReportThreshold,
        reportCount: 0,
        reports: [],
      });
      if (tx) await dispute.save({ session: tx });
    }
    return dispute;
  } else {
    let dispute = inMemoryDisputes.get(cidStr);
    if (!dispute) {
      const did = new mongoose.Types.ObjectId().toString();
      dispute = {
        _id: did,
        campaignId: cidStr,
        campaignTitle: campaignDoc.title || 'Campaign Support',
        beneficiaryId: (campaignDoc.beneficiaryId?._id || campaignDoc.beneficiaryId || '67abc1234567890123456791').toString(),
        beneficiaryName: campaignDoc.beneficiaryName || campaignDoc.beneficiaryId?.name || 'NGO Hope',
        status: 'ACTIVE_CAMPAIGN',
        reportCount: 0,
        threshold: globalReportThreshold,
        reports: [],
        frozenAt: null,
        freezeReason: null,
        evidence: {
          explanation: null,
          documents: [],
          images: [],
          videos: [],
          submittedAt: null,
          submittedBy: null,
        },
        voting: {
          startDate: null,
          endDate: null,
          votes: [],
          approveWeight: 0,
          rejectWeight: 0,
          totalWeight: 0,
          resolvedAt: null,
          resolutionResult: null,
        },
        refunds: {
          status: 'NOT_APPLICABLE',
          totalRefundAmount: 0,
          refundRecords: [],
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      inMemoryDisputes.set(cidStr, dispute);
    }
    return dispute;
  }
}

/**
 * 3. Donor reports suspicious campaign
 */
async function reportCampaignInternal({
  campaignId,
  donorId,
  donorName = 'Anonymous Donor',
  donorEmail = '',
  donorWallet = '',
  reason,
  details,
}, tx) {
  await getGovernanceConfig();
  if (typeof details !== 'string' || !details.trim() || details.length > 5000 || !['MISUSE_OF_FUNDS', 'SUSPICIOUS_ACTIVITY', 'FAKE_DOCUMENTATION', 'INACTION_NO_PROGRESS', 'OTHER'].includes(reason)) fail(400, 'A valid report reason and details are required');
  if (!campaignId || !reason || !details) {
    const err = new Error('campaignId, reason, and details are required to submit a report');
    err.statusCode = 400;
    throw err;
  }

  objectId(campaignId);
  const campaign = await requestService.getRequestById(campaignId);
  if (!campaign) {
    const err = new Error('Campaign not found');
    err.statusCode = 404;
    throw err;
  }

  const dispute = await findOrCreateDispute(campaignId, campaign, tx);

  // Check if this donor already submitted a report on this campaign
  const existingReport = donorId
    ? dispute.reports.find(
        (r) => r.donorId && r.donorId.toString() === donorId.toString()
      )
    : null;
  if (existingReport) {
    const err = new Error('You have already submitted a report for this campaign. Multiple reports from the same donor account are not allowed.');
    err.statusCode = 400;
    throw err;
  }

  const newReport = {
    _id: new mongoose.Types.ObjectId().toString(),
    donorId,
    donorName,
    donorEmail,
    donorWallet,
    reason,
    details: details.trim(),
    createdAt: new Date(),
  };

  dispute.reports.push(newReport);
  dispute.reportCount = dispute.reports.length;
  dispute.threshold = globalReportThreshold;

  let triggeredFreeze = false;

  // Check if report count reached configurable threshold
  if (dispute.reportCount >= globalReportThreshold && dispute.status === 'ACTIVE_CAMPAIGN') {
    dispute.status = 'FROZEN_PENDING_EVIDENCE';
    dispute.frozenAt = new Date();
    dispute.freezeReason = `Suspicious report threshold reached (${dispute.reportCount}/${globalReportThreshold} reports). Community concerns: ${reason}`;
    triggeredFreeze = true;

    // Freeze campaign and set status to UNDER_REVIEW
    if (isDbConnected()) {
      await FundRequest.findByIdAndUpdate(campaignId, {
        status: 'UNDER_REVIEW',
        isFrozen: true,
        freezeReason: dispute.freezeReason,
        frozenAt: dispute.frozenAt,
        reportCount: dispute.reportCount,
      }, { session: tx });
    } else {
      campaign.status = 'UNDER_REVIEW';
      campaign.isFrozen = true;
      campaign.freezeReason = dispute.freezeReason;
      campaign.frozenAt = dispute.frozenAt;
      campaign.reportCount = dispute.reportCount;
      campaign.updatedAt = new Date();
    }

    await logGovernanceAudit({
      dbSession: tx,
      actorId: donorId,
      actorRole: 'DONOR',
      action: 'CAMPAIGN_FROZEN_GOVERNANCE',
      entityId: campaignId,
      metadata: {
        campaignTitle: campaign.title,
        reportsCount: dispute.reportCount,
        threshold: globalReportThreshold,
        reason,
      },
    });
  } else {
    // Just sync report count on campaign
    if (isDbConnected()) {
      await FundRequest.findByIdAndUpdate(campaignId, {
        reportCount: dispute.reportCount,
      }, { session: tx });
    } else {
      campaign.reportCount = dispute.reportCount;
      campaign.updatedAt = new Date();
    }
  }

  if (isDbConnected()) {
    await dispute.save({ session: tx });
  } else {
    dispute.updatedAt = new Date();
    inMemoryDisputes.set(campaignId.toString(), dispute);
  }

  await logGovernanceAudit({
      dbSession: tx,
    actorId: donorId,
    actorRole: 'DONOR',
    action: 'DONOR_REPORTED_CAMPAIGN',
    entityId: campaignId,
    metadata: {
      campaignTitle: campaign.title,
      reason,
      totalReports: dispute.reportCount,
      freezeTriggered: triggeredFreeze,
    },
  });

  return {
    success: true,
    message: triggeredFreeze
      ? `Report recorded. The report threshold (${globalReportThreshold}) was reached: Campaign status is now UNDER REVIEW and funds have been frozen.`
      : `Report recorded successfully (${dispute.reportCount}/${globalReportThreshold} reports toward governance threshold).`,
    dispute: safeDispute(dispute),
    campaign,
    reportCount: dispute.reportCount,
    isFrozen: campaign.isFrozen,
    triggeredFreeze,
  };
}

/**
 * 4. Beneficiary submits evidence (documents, images, videos, explanation)
 */
async function submitEvidenceInternal(campaignId, {
  explanation,
  documents = [],
  images = [],
  videos = [],
}, beneficiaryUserId, actorRole, tx) {
  if (typeof explanation !== 'string' || !explanation.trim() || explanation.length > 10000) {
    const err = new Error('A detailed written explanation of fund usage and work progress is required');
    err.statusCode = 400;
    throw err;
  }

  objectId(campaignId);
  const campaign = await requestService.getRequestById(campaignId);
  if (!campaign) {
    const err = new Error('Campaign not found');
    err.statusCode = 404;
    throw err;
  }

  const dispute = await findOrCreateDispute(campaignId, campaign, tx);

  const owner = await getBeneficiaryById(campaign.beneficiaryId?._id || campaign.beneficiaryId);
  if (actorRole !== 'ADMIN' && String(owner?.userId) !== String(beneficiaryUserId)) fail(403, 'You cannot submit evidence for another beneficiary');
  if (dispute.status !== 'FROZEN_PENDING_EVIDENCE') fail(409, 'Evidence can only open voting for a frozen campaign awaiting evidence');
  for (const items of [documents, images, videos]) {
    if (!Array.isArray(items) || items.length > 20) fail(400, 'Invalid evidence attachments');
    for (const item of items) {
      if (!item || typeof item.name !== 'string' || item.name.length > 200 || typeof item.url !== 'string' || item.url.length > 2048 || !/^https?:\/\//i.test(item.url)) fail(400, 'Evidence attachments require a name and an HTTP(S) URL');
    }
  }
  // Set evidence
  dispute.evidence = {
    explanation: explanation.trim(),
    documents: Array.isArray(documents) ? documents : [],
    images: Array.isArray(images) ? images : [],
    videos: Array.isArray(videos) ? videos : [],
    submittedAt: new Date(),
    submittedBy: beneficiaryUserId,
  };

  // Move dispute status to EVIDENCE_SUBMITTED and open voting for donors
  dispute.status = 'VOTING_OPEN';
  dispute.voting = dispute.voting || {};
  dispute.voting.startDate = new Date();
  dispute.voting.endDate = new Date(Date.now() + 48 * 3600 * 1000);
  dispute.voting.votes = dispute.voting.votes || [];
  dispute.voting.approveWeight = 0;
  dispute.voting.rejectWeight = 0;
  dispute.voting.totalWeight = 0;

  if (isDbConnected()) {
    await dispute.save({ session: tx });
  } else {
    dispute.updatedAt = new Date();
    inMemoryDisputes.set(campaignId.toString(), dispute);
  }

  await logGovernanceAudit({
      dbSession: tx,
    actorId: beneficiaryUserId,
    actorRole: 'BENEFICIARY',
    action: 'BENEFICIARY_SUBMITTED_EVIDENCE',
    entityId: campaignId,
    metadata: {
      campaignTitle: campaign.title,
      documentsCount: dispute.evidence.documents.length,
      imagesCount: dispute.evidence.images.length,
      videosCount: dispute.evidence.videos.length,
      votingRoundOpened: true,
    },
  });

  return {
    success: true,
    message: 'Evidence submitted successfully! The voting round is now open to eligible community donors.',
    dispute: safeDispute(dispute),
  };
}

/**
 * 5. Get dispute details, evidence, and donor voting eligibility
 */
export async function getDisputeDetails(campaignId, currentUserId, actorRole) {
  await ready();
  objectId(campaignId);
  const campaign = await requestService.getRequestById(campaignId);
  if (!campaign) {
    const err = new Error('Campaign not found');
    err.statusCode = 404;
    throw err;
  }

  const dispute = await findOrCreateDispute(campaignId, campaign);
  const config = await getGovernanceConfig();
  if (dispute.status === 'ACTIVE_CAMPAIGN') dispute.threshold = config.reportThreshold;

  // Calculate donor voting eligibility
  let isEligible = false;
  let donationAmount = 0;
  let hasVoted = false;
  let userVote = null;

  const ballots = await campaignBallots(campaignId);
  dispute.voting.votes = ballots;
  dispute.voting.approveWeight = ballots.filter(v => isGenuine(v.vote)).length;
  dispute.voting.rejectWeight = ballots.length - dispute.voting.approveWeight;
  dispute.voting.totalWeight = ballots.length;
  if (currentUserId) {
    const user = await User.findById(currentUserId).select('role status');
    const totals = await campaignDonationTotals(currentUserId, [campaignId]);
    donationAmount = totals.get(String(campaignId)) || 0;
    isEligible = user?.role === 'DONOR' && user.status === 'ACTIVE' && donationAmount > 0;
    const previous = ballots.find(v => String(v.donorId) === String(currentUserId));
    hasVoted = !!previous;
    userVote = previous?.vote || null;
  }

  let voterDetails;
  if (actorRole === 'ADMIN') {
    const donations = await Donation.find({ requestId: { $in: [String(campaignId), new mongoose.Types.ObjectId(campaignId)] },
      status: { $in: ['CONFIRMED', 'ALLOCATED', 'COMPLETED'] }, amount: { $gt: 0 } }).select('donorId').lean();
    const donorIds = [...new Set([...donations.map(d => String(d.donorId)), ...ballots.map(v => String(v.donorId))])].filter(id => /^[a-f\d]{24}$/i.test(id));
    const users = await User.find({ _id: { $in: donorIds } }).select('name role status').lean();
    const rows = users.filter(u => u.role === 'DONOR').map(u => {
      const ballot = ballots.find(v => String(v.donorId) === String(u._id));
      return { donorId: String(u._id), name: u.name, eligible: u.status === 'ACTIVE' && donations.some(d => String(d.donorId) === String(u._id)),
        choice: ballot ? (isGenuine(ballot.vote) ? 'Genuine' : 'Fraud') : null, votedAt: ballot?.votedAt || null };
    }).sort((a, b) => a.name.localeCompare(b.name));
    const eligibleDonors = rows.filter(r => r.eligible).length;
    voterDetails = { rows, eligibleDonors, totalVotes: ballots.length,
      genuinePercentage: ballots.length ? Number((dispute.voting.approveWeight / ballots.length * 100).toFixed(1)) : 0,
      fraudPercentage: ballots.length ? Number((dispute.voting.rejectWeight / ballots.length * 100).toFixed(1)) : 0 };
  }

  return {
    campaign,
    ...(actorRole === 'ADMIN' ? { voterDetails } : {}),
    dispute: safeDispute(dispute, actorRole === 'ADMIN'),
    eligibility: {
      isEligible,
      donationAmount,
      votingPower: isEligible ? 1 : 0,
      hasVoted,
      userVote,
    },
  };
}

/**
 * 6. Cast one final campaign vote (Genuine / Fraud)
 */
async function castVoteInternal(campaignId, {
  donorId,
  donorName = 'Community Donor',
  donorWallet = '',
  vote, // 'GENUINE' | 'FRAUD'
}, tx) {
  if (!['GENUINE', 'FRAUD'].includes(vote)) {
    const err = new Error('Vote must be either "GENUINE" or "FRAUD"');
    err.statusCode = 400;
    throw err;
  }

  objectId(campaignId);
  const campaign = await requestService.getRequestById(campaignId);
  if (!campaign) {
    const err = new Error('Campaign not found');
    err.statusCode = 404;
    throw err;
  }

  const dispute = await findOrCreateDispute(campaignId, campaign, tx);

  if (dispute.status !== 'VOTING_OPEN' && dispute.status !== 'EVIDENCE_SUBMITTED') {
    const err = new Error(`Voting is not active for this campaign. Current governance status: ${dispute.status}`);
    err.statusCode = 400;
    throw err;
  }

  if (!dispute.voting?.startDate || new Date(dispute.voting.startDate) > new Date() || !dispute.voting?.endDate || new Date(dispute.voting.endDate) <= new Date()) fail(409, 'The voting period is not active');
  await recordCampaignBallot(campaignId, donorId, vote, tx);
  const weight = 1;
  dispute.voting.votes = await campaignBallots(campaignId, tx);

  // Count one vote per donor
  let approveWeight = 0;
  let rejectWeight = 0;

  for (const v of dispute.voting.votes) {
    if (isGenuine(v.vote)) approveWeight++;
    else rejectWeight++;
  }

  dispute.voting.approveWeight = approveWeight;
  dispute.voting.rejectWeight = rejectWeight;
  dispute.voting.totalWeight = approveWeight + rejectWeight;

  if (isDbConnected()) {
    await dispute.save({ session: tx });
  } else {
    dispute.updatedAt = new Date();
    inMemoryDisputes.set(campaignId.toString(), dispute);
  }

  await logGovernanceAudit({
      dbSession: tx,
    actorId: donorId,
    actorRole: 'DONOR',
    action: 'GOVERNANCE_VOTE_CAST',
    entityId: campaignId,
    metadata: {
      campaignTitle: campaign.title,
      vote,
      weight,
      approveWeight,
      rejectWeight,
      totalVotes: dispute.voting.votes.length,
    },
  });

  return {
    success: true,
    message: `Your ${vote === 'GENUINE' ? 'Genuine' : 'Fraud'} vote has been recorded. Each donor has one final vote per campaign.`,
    voting: safeDispute(dispute).voting,
    dispute: safeDispute(dispute),
  };
}

/**
 * 7. Finalize Governance Voting (Calculate donor result & Resume or Refund)
 */
async function finalizeDisputeInternal(campaignId, adminUserId, tx) {
  objectId(campaignId);
  const campaign = await requestService.getRequestById(campaignId);
  if (!campaign) {
    const err = new Error('Campaign not found');
    err.statusCode = 404;
    throw err;
  }

  const dispute = await findOrCreateDispute(campaignId, campaign, tx);

  if (!['ACTIVE_CAMPAIGN', 'VOTING_OPEN', 'EVIDENCE_SUBMITTED'].includes(dispute.status)) fail(409, 'Only active campaign reviews or open voting disputes can be finalized');
  const ballots = await campaignBallots(campaignId, tx);
  if (!ballots.length) fail(409, 'Cannot resolve a dispute without any votes');
  const approveWeight = ballots.filter(v => isGenuine(v.vote)).length;
  const rejectWeight = ballots.length - approveWeight;
  dispute.voting.votes = ballots;
  dispute.voting.approveWeight = approveWeight;
  dispute.voting.rejectWeight = rejectWeight;
  dispute.voting.totalWeight = approveWeight + rejectWeight;

  // Retain the existing tie-break policy for nonempty rounds.
  const isApproved = approveWeight >= rejectWeight;

  dispute.voting = dispute.voting || {};
  dispute.voting.resolvedAt = new Date();
  dispute.voting.resolutionResult = isApproved ? 'APPROVED' : 'REJECTED';
  await VotingSession.updateMany({ campaignId, status: { $ne: 'DRAFT' } },
    { $set: { status: 'CLOSED', closedAt: dispute.voting.resolvedAt }, $inc: { revision: 1 } }, { session: tx });

  let refundSummary = null;

  if (isApproved) {
    // 1. APPROVED FLOW: Unfreeze campaign, resume fund release
    dispute.status = 'RESOLVED_APPROVED';

    if (isDbConnected()) {
      await FundRequest.findByIdAndUpdate(campaignId, {
        status: 'APPROVED',
        isFrozen: false,
        freezeReason: null,
      }, { session: tx });
    } else {
      campaign.status = 'APPROVED';
      campaign.isFrozen = false;
      campaign.freezeReason = null;
      campaign.updatedAt = new Date();
    }

    await logGovernanceAudit({
      dbSession: tx,
      actorId: adminUserId,
      actorRole: 'ADMIN',
      action: 'DISPUTE_RESOLVED_APPROVED',
      entityId: campaignId,
      metadata: {
        campaignTitle: campaign.title,
        approveWeight,
        rejectWeight,
        actionTaken: 'Campaign status restored to APPROVED; disbursements resumed.',
      },
    });
  } else {
    // 2. REJECTED FLOW: Stop fund release, terminate campaign, initiate refund process
    dispute.status = 'RESOLVED_REJECTED';

    if (isDbConnected()) {
      await FundRequest.findByIdAndUpdate(campaignId, {
        status: 'REJECTED',
        isFrozen: true,
        refundStatus: 'INITIATED',
        freezeReason: 'Governance dispute REJECTED by community majority. Refund initiated.',
      }, { session: tx });
    } else {
      campaign.status = 'REJECTED';
      campaign.isFrozen = true;
      campaign.refundStatus = 'INITIATED';
      campaign.freezeReason = 'Governance dispute REJECTED by community majority. Refund initiated.';
      campaign.updatedAt = new Date();
    }

    // Queue real refunds for the payment/blockchain integration; never fabricate transactions.
    const campaignDonations = await donationService.getDonationsForCampaign(campaignId);
    const refundRecords = campaignDonations.filter(d => ['CONFIRMED', 'ALLOCATED', 'COMPLETED'].includes(d.status)).map(d => ({
      donationId: d._id,
      donorId: d.donorId?._id || d.donorId,
      donorName: d.donorName || 'Donor',
      donorEmail: d.donorEmail,
      donorWallet: d.walletAddress,
      amount: Number(d.amount || 0),
      amountEth: Number(d.amountEth || 0),
      status: 'PENDING',
      refundedAt: null,
    }));
    const totalRefunded = refundRecords.reduce((sum, r) => sum + r.amount, 0);
    dispute.refunds = { status: 'INITIATED', totalRefundAmount: totalRefunded, refundRecords };
    refundSummary = { status: 'INITIATED', totalRefundAmount: totalRefunded, pendingCount: refundRecords.length };

    await logGovernanceAudit({
      dbSession: tx,
      actorId: adminUserId,
      actorRole: 'ADMIN',
      action: 'DISPUTE_RESOLVED_REJECTED_REFUND_INITIATED',
      entityId: campaignId,
      metadata: {
        campaignTitle: campaign.title,
        approveWeight,
        rejectWeight,
        totalDonorsRefunded: refundRecords.length,
        totalRefundAmount: totalRefunded,
      },
    });
  }

  if (isDbConnected()) {
    await dispute.save({ session: tx });
  } else {
    dispute.updatedAt = new Date();
    inMemoryDisputes.set(campaignId.toString(), dispute);
  }

  return {
    success: true,
    result: dispute.voting.resolutionResult,
    isApproved,
    message: isApproved
      ? `Governance dispute resolved as APPROVED (${approveWeight} vs ${rejectWeight} votes). Campaign is unfrozen and disbursements have resumed.`
      : `Governance dispute resolved as REJECTED (${rejectWeight} vs ${approveWeight} votes). Fund release permanently halted. Refund review queued for ${dispute.refunds.refundRecords.length} donors.`,
    dispute: safeDispute(dispute),
    campaign,
    refundSummary,
  };
}

/**
 * 8. List all governance disputes
 */
export async function getAllDisputes({ status, actorRole } = {}) {
  const config = await getGovernanceConfig();
  if (isDbConnected()) {
    const filter = status ? { status } : {};
    const docs = await GovernanceDispute.find(filter)
      .populate('campaignId', 'title description requestedAmount approvedAmount collectedAmount status isFrozen')
      .populate('beneficiaryId', 'name')
      .sort({ updatedAt: -1 });
    // Post-donation reviews exist even when nobody has reported the campaign.
    // Include supported campaigns for admins without creating dispute records on reads.
    if (actorRole === 'ADMIN' && (!status || status === 'ACTIVE_CAMPAIGN')) {
      const supported = await Donation.distinct('requestId', { status: { $in: ['CONFIRMED', 'ALLOCATED', 'COMPLETED'] }, amount: { $gt: 0 } });
      const known = new Set(docs.map(d => String(d.campaignId?._id || d.campaignId)));
      const missing = supported.map(String).filter(id => /^[a-f\d]{24}$/i.test(id) && !known.has(id));
      const campaigns = await FundRequest.find({ _id: { $in: missing } }).populate('beneficiaryId', 'name').lean();
      for (const campaign of campaigns) docs.push(new GovernanceDispute({ campaignId: campaign._id, campaignTitle: campaign.title,
        beneficiaryId: campaign.beneficiaryId?._id || campaign.beneficiaryId,
        beneficiaryName: campaign.beneficiaryName || campaign.beneficiaryId?.name || 'Beneficiary',
        status: 'ACTIVE_CAMPAIGN', threshold: config.reportThreshold, reportCount: 0, reports: [] }));
    }
    const results = await Promise.all(docs.map(async doc => {
      if (doc.status === 'ACTIVE_CAMPAIGN') doc.threshold = config.reportThreshold;
      const ballots = await campaignBallots(doc.campaignId?._id || doc.campaignId);
      doc.voting.votes = ballots;
      doc.voting.approveWeight = ballots.filter(v => isGenuine(v.vote)).length;
      doc.voting.rejectWeight = ballots.length - doc.voting.approveWeight;
      doc.voting.totalWeight = ballots.length;
      const result = safeDispute(doc, actorRole === 'ADMIN');
      result.voting.lastVoteAt = ballots.length ? new Date(Math.max(...ballots.map(v => +new Date(v.votedAt)))).toISOString() : null;
      return result;
    }));
    return results.sort((a, b) => (+new Date(b.voting.lastVoteAt || b.updatedAt || b.createdAt) || 0) - (+new Date(a.voting.lastVoteAt || a.updatedAt || a.createdAt) || 0));
  } else {
    let list = Array.from(inMemoryDisputes.values());
    if (status) {
      list = list.filter((d) => d.status === status);
    }
    return list.map(doc => safeDispute(doc, actorRole === 'ADMIN'));
  }
}

function safeDispute(doc, isAdmin = false) {
  const data = doc.toObject ? doc.toObject() : structuredClone(doc);
  if (data.voting) { data.voting.voteCount = data.voting.votes?.length || 0; delete data.voting.votes; }
  if (!isAdmin) data.reports = (data.reports || []).map(r => ({ reason: r.reason, createdAt: r.createdAt }));
  if (!isAdmin && data.refunds) data.refunds.refundRecords = (data.refunds.refundRecords || []).map(r => ({ amount: r.amount, status: r.status, txHash: r.txHash, refundedAt: r.refundedAt }));
  if (data.evidence) delete data.evidence.submittedBy;
  return data;
}
export function reportCampaign(args) { objectId(args.campaignId); return transaction(tx => reportCampaignInternal(args, tx)); }
export function submitEvidence(id, evidence, userId, role) { objectId(id); return transaction(tx => submitEvidenceInternal(id, evidence, userId, role, tx)); }
export function castVote(id, ballot) { objectId(id); return transaction(tx => castVoteInternal(id, ballot, tx)); }
export function finalizeDispute(id, userId) { objectId(id); return transaction(tx => finalizeDisputeInternal(id, userId, tx)); }

export const governanceService = {
  getGovernanceConfig,
  updateGovernanceConfig,
  reportCampaign,
  submitEvidence,
  getDisputeDetails,
  castVote,
  finalizeDispute,
  getAllDisputes,
};

export default governanceService;
