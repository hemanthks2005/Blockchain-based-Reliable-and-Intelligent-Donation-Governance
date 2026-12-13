import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/role.middleware.js';
import * as voting from '../services/voting.service.js';
import { campaignDonationTotals, campaignBallots, recordCampaignBallot, repeatDonationEligibility } from '../services/campaign-ballot.service.js';
import { GovernanceDispute } from '../models/GovernanceDispute.js';
import { donorVotingOverview } from '../services/donor-voting.service.js';

const router = Router();
// Browsing sessions and results is restricted to logged-in dashboard users too.
router.use(authenticate, requireRole('ADMIN', 'DONOR'));
const handle = (fn, status = 200) => async (req, res, next) => {
  try { res.status(status).json({ success: true, data: await fn(req) }); }
  catch (err) {
    if (req.user && [400, 403, 409].includes(err.statusCode)) {
      try { await voting.audit(req.user, 'VOTING_ATTEMPT_DENIED', /^[a-f\d]{24}$/i.test(req.params.id || '') ? req.params.id : null, { reason: err.message, method: req.method }); } catch { /* Original validation error remains authoritative. */ }
    }
    next(err);
  }
};
router.get('/campaigns/:campaignId/eligibility', requireRole('DONOR'), handle(async req => {
  const id = voting.objectId(req.params.campaignId);
  const donorId = req.user.id || req.user._id;
  const totals = await campaignDonationTotals(donorId, [id]);
  const ballot = (await campaignBallots(id)).find(v => String(v.donorId) === String(donorId));
  const resolved = !!await GovernanceDispute.exists({ campaignId: id, status: { $in: ['RESOLVED_APPROVED', 'RESOLVED_REJECTED'] } });
  const canUpdate = await repeatDonationEligibility(id, donorId, req.query.donationId);
  return { canVote: totals.get(id) > 0 && (!ballot || canUpdate) && !resolved, hasVoted: !!ballot, choice: ballot?.vote, resolved };
}));
router.post('/campaigns/:campaignId/votes', requireRole('DONOR'), handle(async req => {
  const id = voting.objectId(req.params.campaignId);
  if (!['GENUINE', 'FRAUD'].includes(req.body.choice)) voting.fail(400, 'Choose Genuine or Fraud');
  return voting.transaction(async tx => {
    await recordCampaignBallot(id, req.user.id || req.user._id, req.body.choice, tx, req.body.donationId);
    await voting.audit(req.user, 'CAMPAIGN_VOTE_CAST', id, { choice: req.body.choice }, tx);
    return { choice: req.body.choice, hasVoted: true };
  });
}, 201));
router.get('/mine/campaigns', requireRole('DONOR'), handle(req => donorVotingOverview(req.user)));
router.get('/', handle(req => voting.listSessions(req.user, req.query.status)));
router.post('/', requireRole('ADMIN'), handle(req => voting.createSession(req.body, req.user), 201));
router.get('/:id', handle(req => voting.getSession(req.params.id, req.user)));
router.get('/:id/results', handle(async req => {
  const session = await voting.getSession(req.params.id, req.user);
  if (!session.resultsVisible) voting.fail(403, 'Results are not visible yet');
  return { totalVotes: session.totalVotes, options: session.options };
}));
router.get('/:id/eligibility', handle(async req => {
  const s = await voting.getSession(req.params.id, req.user);
  return { isEligible: s.isEligible, hasVoted: s.hasVoted, userOptionId: s.userOptionId };
}));
router.get('/:id/statistics', requireRole('ADMIN'), handle(req => voting.statistics(req.params.id)));
router.patch('/:id', requireRole('ADMIN'), handle(req => voting.updateSession(req.params.id, req.body, req.user)));
router.post('/:id/actions', requireRole('ADMIN'), handle(req => voting.transitionSession(req.params.id, req.body.action, req.user)));
router.post('/:id/votes', handle(req => voting.submitVote(req.params.id, req.body.optionId, req.user)));
export default router;
