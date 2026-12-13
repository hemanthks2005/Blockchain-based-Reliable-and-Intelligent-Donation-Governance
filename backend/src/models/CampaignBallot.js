import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  campaignId: { type: mongoose.Schema.Types.ObjectId, ref: 'FundRequest', required: true },
  donorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  donationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Donation' },
  choice: { type: String, enum: ['GENUINE', 'FRAUD'], required: true },
}, { timestamps: true });
schema.index({ campaignId: 1, donorId: 1 }, { unique: true });
export const CampaignBallot = mongoose.model('CampaignBallot', schema);
