import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSession, sessionStatus, eligible, publicSession } from '../src/services/voting.service.js';
import { authenticate } from '../src/middleware/auth.middleware.js';
import { validateRegister } from '../src/validators/auth.validator.js';

const voter = { id: '67abc1234567890123456781', role: 'DONOR', status: 'ACTIVE' };
const input = () => ({ title: 'Choose a priority', description: 'Community priorities', campaignId: '67abc1234567890123456799', options: ['Genuine', 'Fraud'], startDate: new Date(Date.now() - 1000).toISOString(), endDate: new Date(Date.now() + 86400000).toISOString() });
test('requires a campaign, fixed Genuine/Fraud choices and immutable donor votes', () => {
  assert.deepEqual(validateSession(input()).options.map(o => o.label), ['Genuine', 'Fraud']);
  for (const fields of [{ campaignId: null }, { allowVoteChange: true }, { options: ['A'] }, { options: ['A', ' a '] }, { endDate: 'invalid' }, { startDate: null }, { eligibility: 'ADMIN' }, { allowVoteChange: 'true' }, { eligibility: 'ALLOWLIST', eligibleUserIds: [] }, { eligibleUserIds: ['$ne'] }, { title: {} }]) {
    assert.throws(() => validateSession({ ...input(), ...fields }), e => e.statusCode === 400);
  }
});
test('session dates control upcoming, active and expired paused sessions', () => {
  const base = { status: 'PUBLISHED', startDate: new Date(1000), endDate: new Date(3000) };
  assert.equal(sessionStatus(base, new Date(500)), 'UPCOMING');
  assert.equal(sessionStatus(base, new Date(1000)), 'ACTIVE');
  assert.equal(sessionStatus(base, new Date(3000)), 'CLOSED');
  assert.equal(sessionStatus({ ...base, status: 'PAUSED' }, new Date(3000)), 'CLOSED');
  assert.equal(sessionStatus({ ...base, status: 'DRAFT' }, new Date(3000)), 'DRAFT');
});
test('eligibility rejects guests, disabled accounts and other roles', () => {
  assert.equal(eligible({ eligibility: 'ALL' }, null), false);
  assert.equal(eligible({ eligibility: 'ALL' }, { ...voter, status: 'SUSPENDED' }), false);
  assert.equal(eligible({ campaignId: '67abc1234567890123456799' }, voter, 100), true);
  assert.equal(eligible({ eligibility: 'BENEFICIARY' }, voter), false);
  assert.equal(eligible({ campaignId: '67abc1234567890123456799' }, voter, 0), false);
  assert.equal(eligible({ eligibility: 'ALLOWLIST', eligibleUserIds: [] }, voter), false);
});
test('public results hide totals, allowlists and choices until permitted', () => {
  const doc = { ...validateSession(input()), _id: '67abc1234567890123456789', status: 'PUBLISHED', revision: 1, totalVotes: 3,
    options: [{ _id: '67abc1234567890123456790', label: 'Water', count: 2 }, { _id: '67abc1234567890123456791', label: 'Health', count: 1 }] };
  const hidden = publicSession(doc, voter);
  assert.equal(hidden.totalVotes, null); assert.equal(hidden.options[0].count, undefined); assert.equal(hidden.eligibleUserIds, undefined);
  const live = publicSession({ ...doc, resultsVisibility: 'LIVE' }, voter);
  assert.equal(live.options[0].percentage, 66.67);
  const zero = publicSession({ ...doc, totalVotes: 0, resultsVisibility: 'LIVE', options: doc.options.map(o => ({ ...o, count: 0 })) }, voter);
  assert.equal(zero.options[0].percentage, 0);
  assert.equal(publicSession({ ...doc, status: 'CLOSED' }, voter).totalVotes, 3);
  assert.equal(publicSession({ ...doc, resultsVisibility: 'ADMIN_ONLY', status: 'CLOSED' }, voter).totalVotes, null);
});
test('unsigned demo administrator tokens are rejected', async () => {
  let status;
  const res = { status(code) { status = code; return this; }, json() {} };
  await authenticate({ headers: { authorization: 'Bearer demo_token_admin' } }, res, () => assert.fail('demo token accepted'));
  assert.equal(status, 401);
});
test('public registration rejects administrators', () => {
  let status;
  const res = { status(code) { status = code; return this; }, json() {} };
  validateRegister({ body: { name: 'User', email: 'user@example.org', password: 'secure-password', role: 'ADMIN' } }, res, () => assert.fail('admin registration accepted'));
  assert.equal(status, 400);
});
