import mongoose from 'mongoose';
import { config } from '../config/env.js';
import { User } from '../models/User.js';
import { hashPassword } from '../utils/auth.js';

// Explicit operator action; never invoked by server startup or public registration.
const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password, ADMIN_NAME: name = 'Bridge Administrator' } = process.env;
try {
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password || password.length < 12) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 12 characters); ADMIN_NAME is optional.');
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10000 });
  const normalizedEmail = email.trim().toLowerCase();
  if (await User.exists({ email: normalizedEmail })) throw new Error('An account with that email already exists. Existing accounts are not overwritten.');
  await User.create({ name, email: normalizedEmail, passwordHash: await hashPassword(password), role: 'ADMIN', status: 'ACTIVE' });
  console.log('Administrator created. Sign in using the supplied email and password.');
} catch (err) { console.error(err.message); process.exitCode = 1; }
finally { await mongoose.disconnect(); }
