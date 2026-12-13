import mongoose from 'mongoose';
import { NotificationRead } from '../models/NotificationRead.js';
import { Beneficiary } from '../models/Beneficiary.js';
import { getAllBeneficiaries, getProfileByUserId } from './beneficiary.service.js';
import { getRequests } from './request.service.js';
import { donationService } from './donation.service.js';

const memoryReads = new Map();
const connected = () => mongoose.connection.readyState === 1;

// Stable IDs include status so a subsequent decision becomes unread again.
export function activityNotification(type, record, title, message, href, status, date) {
  const createdAt = new Date(date || record.createdAt || 0).toISOString();
  return { id: `${type}:${record._id}:${status}:${createdAt}`, title, message, href, createdAt };
}

export async function getNotifications(user) {
  const items = [];
  const add = (...args) => items.push(activityNotification(...args));
  let donations = [];
  if (user.role === 'ADMIN') {
    const [profiles, requests, result] = await Promise.all([
      getAllBeneficiaries({ status: 'PENDING_VERIFICATION', limit: 100 }),
      getRequests({ role: 'ADMIN', status: 'ALL' }),
      donationService.getAllDonations({ limit: 50 }),
    ]);
    profiles.forEach(p => add('profile', p, 'Organization awaiting verification', p.name, '/admin#verify', p.verificationStatus));
    requests.filter(r => ['PENDING', 'UNDER_REVIEW'].includes(r.status)).forEach(r =>
      add('campaign', r, r.status === 'UNDER_REVIEW' ? 'Campaign under review' : 'Campaign awaiting approval', r.title, '/admin#approve', r.status, r.reviewedAt || r.createdAt));
    donations = result.donations;
  } else if (user.role === 'BENEFICIARY') {
    // Avoid creating a profile as a side effect of reading notifications in MongoDB mode.
    const profile = connected() ? await Beneficiary.findOne({ userId: user.id }) : await getProfileByUserId(user.id);
    if (profile) {
      add('profile', profile, 'Organization verification update', `Your organization is ${profile.verificationStatus.toLowerCase().replaceAll('_', ' ')}.`, '/beneficiary#profile', profile.verificationStatus, profile.verifiedAt || profile.createdAt);
      const [requests, result] = await Promise.all([
        getRequests({ role: 'BENEFICIARY', beneficiaryId: profile._id, status: 'ALL' }),
        donationService.getBeneficiaryDonations(profile._id),
      ]);
      requests.forEach(r => add('campaign', r, 'Campaign status update', `${r.title}: ${r.status.toLowerCase().replaceAll('_', ' ')}`, '/beneficiary#campaigns', r.status, r.reviewedAt || r.updatedAt || r.createdAt));
      donations = result;
    }
  } else if (user.role === 'DONOR') {
    donations = (await donationService.getMyDonations(user.id, { limit: 50 })).donations;
  }
  const home = user.role.toLowerCase();
  donations.forEach(d => add('donation', d, user.role === 'BENEFICIARY' ? 'Donation update received' : 'Donation status update', `${d.requestTitle || 'Campaign donation'}: ${d.status.toLowerCase().replaceAll('_', ' ')}`, `/${home}#${home === 'beneficiary' ? 'transactions' : 'donations'}`, d.status, d.confirmedAt || d.updatedAt || d.createdAt));
  const data = items.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 100);
  const reads = connected()
    ? new Set((await NotificationRead.find({ userId: user.id, notificationId: { $in: data.map(n => n.id) } }).lean()).map(r => r.notificationId))
    : (memoryReads.get(String(user.id)) || new Set());
  return data.map(n => ({ ...n, read: reads.has(n.id) }));
}

export async function markNotificationsRead(user, ids) {
  const available = await getNotifications(user);
  const selected = available.filter(n => ids.includes(n.id));
  if (selected.length !== new Set(ids).size) {
    const error = new Error('Notification not found'); error.statusCode = 404; throw error;
  }
  if (connected() && selected.length) {
    await NotificationRead.bulkWrite(selected.map(n => ({ updateOne: {
      filter: { userId: user.id, notificationId: n.id },
      update: { $setOnInsert: { readAt: new Date() } }, upsert: true,
    } })));
  } else if (!connected()) {
    const reads = memoryReads.get(String(user.id)) || new Set();
    selected.forEach(n => reads.add(n.id));
    memoryReads.set(String(user.id), reads);
  }
}
