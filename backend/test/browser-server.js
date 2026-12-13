// Isolated, local-only server for manual browser acceptance testing.
// Test data is discarded on shutdown; application data is never touched.
import path from 'node:path';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex');
const replica = await MongoMemoryReplSet.create({
  replSet: { count: 1 },
  binary: { version: process.env.MONGOMS_VERSION || '8.3.16', downloadDir: path.resolve('node_modules/.cache/mongodb-memory-server') },
});
process.env.MONGODB_URI = replica.getUri('bridge_browser_test');
await mongoose.connect(process.env.MONGODB_URI);
const { User } = await import('../src/models/User.js');
const { hashPassword } = await import('../src/utils/auth.js');
const { default: app } = await import('../src/app.js');
await User.init();
for (const [role, email] of [['ADMIN', 'voting-admin@example.test'], ['DONOR', 'voting-donor@example.test'], ['BENEFICIARY', 'voting-beneficiary@example.test']]) {
  await User.create({ name: `Browser Test ${role}`, email, role, status: 'ACTIVE', passwordHash: await hashPassword('BridgeVotingTest!2026') });
}
// Only this disposable database receives the browser acceptance-test fixtures.
const { Beneficiary } = await import('../src/models/Beneficiary.js');
const { FundRequest } = await import('../src/models/FundRequest.js');
const { Donation } = await import('../src/models/Donation.js');
const { GovernanceDispute } = await import('../src/models/GovernanceDispute.js');
await Promise.all([Beneficiary.init(), FundRequest.init(), Donation.init(), GovernanceDispute.init()]);
const fixtureDonor = await User.findOne({ email: 'voting-donor@example.test' });
const fixtureOwner = await User.findOne({ email: 'voting-beneficiary@example.test' });
const fixtureBeneficiary = await Beneficiary.create({ userId: fixtureOwner._id, name: 'Community Support Foundation', contactEmail: 'foundation@example.test', verificationStatus: 'VERIFIED' });
const fixtureCampaigns = [];
for (const [index, title] of ['Clean water for villages', 'School supplies programme', 'Community health support', 'Unrelated campaign'].entries()) {
  fixtureCampaigns.push(await FundRequest.create({ beneficiaryId: fixtureBeneficiary._id, beneficiaryName: fixtureBeneficiary.name, title, description: 'Disposable browser test campaign.', purpose: title, requestedAmount: 10000,
    status: index < 2 ? 'UNDER_REVIEW' : 'APPROVED', isFrozen: index < 2 }));
}
for (let index = 0; index < 12; index++) {
  const campaignIndex = index % 3;
  await Donation.create({ donorId: fixtureDonor._id, donorName: fixtureDonor.name, requestId: fixtureCampaigns[campaignIndex]._id, requestTitle: fixtureCampaigns[campaignIndex].title,
    beneficiaryId: fixtureBeneficiary._id, beneficiaryName: fixtureBeneficiary.name, amount: [250, 400, 150][campaignIndex], amountEth: .001, paymentMethod: 'RAZORPAY',
    status: campaignIndex < 2 ? 'CONFIRMED' : index === 11 ? 'FAILED' : 'CREATED', razorpayPaymentId: campaignIndex < 2 ? `pay_browser_fixture_${index + 1}` : null,
    createdAt: new Date(Date.now() - index * 86400000) });
}
for (const [index, status] of ['FROZEN_PENDING_EVIDENCE', 'VOTING_OPEN', 'RESOLVED_APPROVED', 'VOTING_OPEN'].entries()) {
  await GovernanceDispute.create({ campaignId: fixtureCampaigns[index]._id, campaignTitle: fixtureCampaigns[index].title, beneficiaryId: fixtureBeneficiary._id, beneficiaryName: fixtureBeneficiary.name,
    status, reportCount: 3, threshold: 3,
    evidence: status === 'VOTING_OPEN' ? { explanation: 'The beneficiary supplied project records for donor review.', submittedAt: new Date() } : {},
    voting: { startDate: new Date(Date.now() - 3600000), endDate: new Date(Date.now() + 86400000), votes: [] } });
}
if (process.env.FINALIZATION_TEST === '1') {
  const { CampaignBallot } = await import('../src/models/CampaignBallot.js');
  await CampaignBallot.init();
  for (const [index, choice] of ['GENUINE', 'FRAUD'].entries()) {
    await FundRequest.updateOne({ _id: fixtureCampaigns[index]._id }, { status: 'APPROVED', isFrozen: false });
    await GovernanceDispute.updateOne({ campaignId: fixtureCampaigns[index]._id }, { status: 'ACTIVE_CAMPAIGN' });
    await CampaignBallot.create({ campaignId: fixtureCampaigns[index]._id, donorId: fixtureDonor._id, choice });
  }
}
const port = Number(process.env.BROWSER_TEST_PORT || 15050);
const server = app.listen(port, '127.0.0.1', () => console.log(`Isolated browser test API ready at http://127.0.0.1:${port}`));
async function shutdown() {
  await new Promise(resolve => server.close(resolve));
  await mongoose.disconnect();
  await replica.stop();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
