import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { getNotifications, markNotificationsRead } from '../services/notification.service.js';

const router = Router();
router.use(authenticate);
router.get('/', async (req, res, next) => {
  try {
    const data = await getNotifications(req.user);
    res.json({ success: true, data, unreadCount: data.filter(n => !n.read).length });
  } catch (error) { next(error); }
});
router.patch('/read', async (req, res, next) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length > 100 || ids.some(id => typeof id !== 'string' || id.length > 250)) {
      return res.status(400).json({ success: false, error: { message: 'Provide up to 100 notification IDs.' } });
    }
    await markNotificationsRead(req.user, ids);
    res.json({ success: true });
  } catch (error) { next(error); }
});
export default router;
