import mongoose from 'mongoose';

const { Schema } = mongoose;
const votingSessionSchema = new Schema({
  campaignId: { type: Schema.Types.ObjectId, ref: 'FundRequest', index: true },
  campaignTitle: { type: String, default: '' },
  title: { type: String, required: true, maxlength: 160 },
  description: { type: String, required: true, maxlength: 5000 },
  options: [{ label: { type: String, required: true, maxlength: 200 }, count: { type: Number, default: 0, min: 0 } }],
  creatorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ['DRAFT', 'PUBLISHED', 'PAUSED', 'CLOSED'], default: 'DRAFT', index: true },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  eligibility: { type: String, enum: ['ALL', 'DONOR', 'BENEFICIARY', 'ALLOWLIST'], default: 'ALL' },
  eligibleUserIds: [{ type: Schema.Types.ObjectId, ref: 'User', select: false }],
  allowVoteChange: { type: Boolean, default: false },
  resultsVisibility: { type: String, enum: ['LIVE', 'AFTER_CLOSE', 'ADMIN_ONLY'], default: 'AFTER_CLOSE' },
  totalVotes: { type: Number, default: 0, min: 0 },
  revision: { type: Number, default: 0 },
  closedAt: Date,
}, { timestamps: true });
votingSessionSchema.index({ status: 1, startDate: 1, endDate: 1 });
const voteSchema = new Schema({
  sessionId: { type: Schema.Types.ObjectId, ref: 'VotingSession', required: true },
  voterId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  optionId: { type: Schema.Types.ObjectId, required: true },
}, { timestamps: true });
voteSchema.index({ sessionId: 1, voterId: 1 }, { unique: true });
voteSchema.index({ sessionId: 1, optionId: 1 });
export const VotingSession = mongoose.model('VotingSession', votingSessionSchema);
export const Vote = mongoose.model('Vote', voteSchema);
