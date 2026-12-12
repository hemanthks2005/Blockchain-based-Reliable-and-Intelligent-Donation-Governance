import mongoose from 'mongoose';
import dns from 'node:dns';
import { randomBytes } from 'node:crypto';
import { config } from '../config/env.js';
import { FundRequest } from '../models/FundRequest.js';
import { Beneficiary } from '../models/Beneficiary.js';
import { User } from '../models/User.js';
import { hashPassword } from '../utils/auth.js';

// Stable IDs and insert-only upserts preserve donations, reports, and review decisions on reruns.
const campaigns = [
  ['67abc1234567890123456901', 'School Kits for a Brighter Tomorrow', 'Help 150 rural students start the school year with textbooks, notebooks, school bags, and reusable stationery kits. Support will be used to purchase supplies and distribute them through local schools.', 'Textbooks, school bags, and essential classroom supplies for 150 students.', 300000, '/images/campaign_education.jpg'],
  ['67abc1234567890123456902', 'Essential Healthcare Within Reach', 'Support community health camps offering basic checkups, essential medicines, and follow-up referrals for families who live far from a clinic. The initiative aims to reach 400 residents across four villages.', 'Medical supplies, visiting clinical staff, and transport for community health camps.', 450000, '/images/campaign_healthcare.jpg'],
  ['67abc1234567890123456903', 'Clean Water for Every Home', 'Help install a community water filtration point and repair shared water storage for a village of 200 households. Local volunteers will receive training in filter maintenance and safe water handling.', 'Water filtration equipment, storage repairs, and maintenance training.', 600000, '/images/campaign_clean_water.jpg'],
  ['67abc1234567890123456904', 'Solar Lights for Safer Evenings', 'Provide 120 solar study lamps to households with unreliable electricity. Children can study after sunset, and families can reduce their reliance on kerosene lamps. The budget includes delivery and basic maintenance guidance.', 'Solar study lamps, distribution, and household maintenance guidance.', 240000, '/images/campaign_solar.jpg'],
  ['67abc1234567890123456905', 'Nutritious Meals for Families', 'Help a community kitchen prepare balanced meals for 100 families over six weeks. Contributions cover rice, pulses, fresh vegetables, cooking supplies, and local distribution.', 'Ingredients, cooking fuel, food-safe packaging, and meal distribution.', 180000, '/images/campaign_food.jpg'],
  ['67abc1234567890123456906', 'A Reading Corner in Every Classroom', 'Create welcoming reading corners in six rural classrooms with age-appropriate books, shelves, floor mats, and teacher activity guides. The project encourages daily reading and shared storytelling.', 'Children’s books, classroom shelves, reading mats, and teacher activity guides.', 150000, '/images/campaign_education.jpg'],
];

try {
  if (config.nodeEnv === 'production') throw new Error('Sample campaign seeding is available only outside production.');
  // Match the application's resolver setup for MongoDB SRV connections on Windows.
  dns.setServers(['8.8.8.8', '1.1.1.1']);
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10000 });
  let beneficiary = await Beneficiary.findOne({ contactEmail: 'campaign-samples@example.invalid' });
  if (!beneficiary) {
    const user = await User.findOneAndUpdate(
      { email: 'campaign-samples@example.invalid' },
      { $setOnInsert: { name: 'BRIDGE Sample Community', email: 'campaign-samples@example.invalid', passwordHash: await hashPassword(randomBytes(32).toString('hex')), role: 'BENEFICIARY', status: 'INACTIVE' } },
      { upsert: true, new: true, runValidators: true },
    );
    beneficiary = await Beneficiary.findOneAndUpdate(
      { userId: user._id },
      { $setOnInsert: { name: 'BRIDGE Sample Community', userId: user._id, contactEmail: user.email, description: 'Fictional beneficiary for local demonstration campaigns.', verificationStatus: 'VERIFIED', verificationRemarks: 'Sample data for local demonstration only.' } },
      { upsert: true, new: true, runValidators: true },
    );
  }
  let inserted = 0;
  for (const [id, title, description, purpose, goal, image] of campaigns) {
    const result = await FundRequest.updateOne({ _id: id }, { $setOnInsert: {
      title, description, purpose, image, isDemo: true,
      beneficiaryId: beneficiary._id, beneficiaryName: beneficiary.name,
      requestedAmount: goal, approvedAmount: goal, collectedAmount: 0, collectedEth: 0,
      status: 'APPROVED', reviewRemarks: 'Sample campaign for local demonstration only.', reviewedAt: new Date(),
      createdAt: new Date(), updatedAt: new Date(),
    } }, { upsert: true, runValidators: true, timestamps: false });
    // Repair missing metadata on earlier sample inserts without changing campaign state.
    await FundRequest.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(id), isDemo: true, createdAt: { $exists: false } },
      { $set: { createdAt: new Date(), updatedAt: new Date() } },
    );
    inserted += result.upsertedCount || 0;
  }
  console.log(`Sample campaigns: ${inserted} added, ${campaigns.length - inserted} already present. Existing campaigns and donation records were preserved.`);
} catch (error) {
  console.error(`Campaign seeding failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
