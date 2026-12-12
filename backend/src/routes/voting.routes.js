import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { requireRole } from '../middleware/role.middleware.js';
import * as voting from '../services/voting.service.js';

const router = Router();
// Browsing sessions and results is restricted to logged-in dashboard users too.
router.use(authenticate);
const handle = (fn, status = 200) => async (req, res, next) => {
  try { res.status(status).json({ success: true, data: await fn(req) }); }
  catch (err) {
    if (req.user && [400, 403, 409].includes(err.statusCode)) {
      try { await voting.audit(req.user, 'VOTING_ATTEMPT_DENIED', /^[a-f\d]{24}$/i.test(req.params.id || '') ? req.params.id : null, { reason: err.message, method: req.method }); } catch { /* Original validation error remains authoritative. */ }
    }
    next(err);
  }
};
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
