import { verifyToken } from '../utils/auth.js';
import { getUserById } from '../services/auth.service.js';

async function resolveUser(req) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return null;
  let decoded;
  try { decoded = verifyToken(header.slice(7)); } catch { return null; }
  if (!decoded || typeof decoded.id !== 'string' || !/^[a-f\d]{24}$/i.test(decoded.id)) return null;
  const user = await getUserById(decoded.id);
  return user?.status === 'ACTIVE' ? user : null;
}
export async function authenticate(req, res, next) {
  try {
    const user = await resolveUser(req);
    if (!user) return res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Please sign in with an active account.' } });
    req.user = user; next();
  } catch (err) { next(err); }
}
export async function optionalAuth(req, res, next) {
  try { req.user = await resolveUser(req); next(); } catch (err) { next(err); }
}
