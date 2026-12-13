import test from 'node:test';
import assert from 'node:assert/strict';
import { getNotifications, markNotificationsRead, activityNotification } from '../src/services/notification.service.js';
import app from '../src/app.js';
import { registerUser } from '../src/services/auth.service.js';

const donor = { id: '67abc1234567890123456781', role: 'DONOR' };
const beneficiary = { id: '67abc1234567890123456782', role: 'BENEFICIARY' };
const admin = { id: '67abc1234567890123456783', role: 'ADMIN' };

test('each role receives relevant activity and links to its own dashboard', async () => {
  for (const user of [donor, beneficiary, admin]) {
    const items = await getNotifications(user);
    assert.ok(items.length > 0, user.role);
    assert.ok(items.every(n => n.href.startsWith(`/${user.role.toLowerCase()}#`)));
    assert.equal(new Set(items.map(n => n.id)).size, items.length);
  }
  assert.ok((await getNotifications(admin)).some(n => n.title.includes('awaiting approval')));
  assert.ok((await getNotifications(beneficiary)).some(n => n.id.startsWith('profile:')));
  assert.ok((await getNotifications(donor)).every(n => n.id.startsWith('donation:')));
});

test('read state is idempotent and isolated between users', async () => {
  const adminItems = await getNotifications(admin);
  const id = adminItems[0].id;
  await markNotificationsRead(admin, [id]);
  await markNotificationsRead(admin, [id]);
  assert.equal((await getNotifications(admin)).find(n => n.id === id).read, true);
  const otherAdmin = { ...admin, id: '67abc1234567890123456784' };
  assert.equal((await getNotifications(otherAdmin)).find(n => n.id === id).read, false);
  await assert.rejects(markNotificationsRead(donor, [id]), { statusCode: 404 });
  await assert.rejects(markNotificationsRead(admin, [id, 'unknown']), { statusCode: 404 });
});

test('marking the displayed feed read clears unread items', async () => {
  const items = await getNotifications(donor);
  await markNotificationsRead(donor, items.map(n => n.id));
  assert.ok((await getNotifications(donor)).every(n => n.read));
  assert.deepEqual(await getNotifications({ id: '67abc1234567890123456999', role: 'DONOR' }), []);
});

test('a new status generates a new notification identity', () => {
  const record = { _id: 'example', createdAt: '2026-01-01T00:00:00Z' };
  const make = status => activityNotification('campaign', record, 'Status', status, '/beneficiary#campaigns', status);
  assert.equal(make('PENDING').id, make('PENDING').id);
  assert.notEqual(make('PENDING').id, make('APPROVED').id);
});

test('notification API requires authentication and validates read requests', async () => {
  const account = await registerUser({ name: 'Notification test', email: `notifications-${Date.now()}@example.test`, password: 'StrongPassword123', role: 'DONOR' });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/v1/notifications`;
  const headers = { Authorization: `Bearer ${account.accessToken}`, 'Content-Type': 'application/json' };
  try {
    assert.equal((await fetch(url)).status, 401);
    const response = await fetch(url, { headers });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.ok(Array.isArray(body.data));
    assert.equal(body.unreadCount, body.data.filter(n => !n.read).length);
    assert.equal((await fetch(`${url}/read`, { method: 'PATCH', headers, body: JSON.stringify({ ids: 'invalid' }) })).status, 400);
    assert.equal((await fetch(`${url}/read`, { method: 'PATCH', headers, body: JSON.stringify({ ids: ['another-users-notification'] }) })).status, 404);
    assert.equal((await fetch(`${url}/read`, { method: 'PATCH', headers, body: JSON.stringify({ ids: body.data.map(n => n.id) }) })).status, 200);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
