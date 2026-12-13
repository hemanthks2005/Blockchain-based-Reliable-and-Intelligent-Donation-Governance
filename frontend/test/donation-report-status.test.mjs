import { test } from 'node:test';
import assert from 'node:assert/strict';
import { donationReportStatus } from '../src/services/donation-report-status.js';
const disputes = [{ campaignId: { _id: 'campaign-a' }, status: 'RESOLVED_REJECTED', reports: [{ donorId: 'donor-a', reason: 'MISUSE_OF_FUNDS', details: 'Invoices do not match.', createdAt: '2026-12-13' }] }];
test('ledger joins report by donor and campaign, independently of payment status', () => {
  const donation = { donorId: { _id: 'donor-a' }, requestId: 'campaign-a', status: 'CONFIRMED' };
  const result = donationReportStatus(donation, disputes);
  assert.equal(result.label, 'Reported'); assert.equal(result.reason, 'Misuse of funds'); assert.equal(result.details, 'Invoices do not match.'); assert.match(result.review, /Finalized/);
  assert.equal(donationReportStatus({ ...donation, donorId: 'donor-b', donorName: 'same name' }, disputes).label, 'Not reported by this donor');
  assert.equal(donationReportStatus({ ...donation, requestId: 'campaign-b' }, disputes).label, 'Not reported by this donor');
  assert.equal(donationReportStatus(donation, null).label, 'Unavailable');
});
