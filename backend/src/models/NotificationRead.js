import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, required: true, ref: 'User' },
  notificationId: { type: String, required: true },
  readAt: { type: Date, default: Date.now },
});
schema.index({ userId: 1, notificationId: 1 }, { unique: true });
export const NotificationRead = mongoose.model('NotificationRead', schema);
