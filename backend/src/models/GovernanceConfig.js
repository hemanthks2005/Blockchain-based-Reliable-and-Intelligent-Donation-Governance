import mongoose from 'mongoose';
const schema = new mongoose.Schema({
  _id: { type: String, default: 'governance' },
  reportThreshold: { type: Number, default: 2, min: 1, max: 1000 },
}, { timestamps: true });
export const GovernanceConfig = mongoose.model('GovernanceConfig', schema);
