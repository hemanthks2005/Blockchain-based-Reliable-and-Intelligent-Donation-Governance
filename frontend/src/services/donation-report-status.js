const id = value => String(value?._id || value?.id || value || '');
const reasons = { MISUSE_OF_FUNDS: 'Misuse of funds', SUSPICIOUS_ACTIVITY: 'Suspicious activity', FAKE_DOCUMENTATION: 'False documentation', INACTION_NO_PROGRESS: 'No project progress', OTHER: 'Other concern' };
export function donationReportStatus(donation, disputes) {
  if (!disputes) return { label: 'Unavailable', review: 'Report data could not be loaded' };
  const campaignId = id(donation.requestId);
  const donorId = id(donation.donorId);
  const dispute = disputes.find(item => campaignId && id(item.campaignId) === campaignId);
  const report = dispute?.reports?.find(item => donorId && id(item.donorId) === donorId);
  const review = { ACTIVE_CAMPAIGN: 'Monitoring reports', FROZEN_PENDING_EVIDENCE: 'Under review · Awaiting evidence', EVIDENCE_SUBMITTED: 'Evidence submitted', VOTING_OPEN: 'Voting open', RESOLVED_APPROVED: 'Finalized · Approved', RESOLVED_REJECTED: 'Finalized · Fraud' }[dispute?.status] || 'No campaign review';
  return { label: report ? 'Reported' : 'Not reported by this donor', review, reason: report ? reasons[report.reason] || report.reason : null, details: report?.details, reportedAt: report?.createdAt };
}
