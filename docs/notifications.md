# Dashboard notifications

All three dashboards have a notification bell with an unread count, individual read controls, and “Mark all read”. The feed refreshes every 30 seconds and when the browser window regains focus. Selecting a notification opens the relevant dashboard section.

- Donors: their own donation statuses.
- Beneficiaries: their organization verification, campaign statuses, and incoming donation statuses.
- Administrators: organizations awaiting verification, campaigns awaiting approval or under review, and recent donation statuses.

Notifications reflect the latest state of existing activity, rather than an archive of every intermediate event. The feed contains up to 100 items, with up to 50 recent donation records. A changed status or event timestamp gives an item a new unread identity. Read receipts are stored per account in MongoDB; development fallback mode keeps them in memory until the backend restarts.

## API

Both endpoints require an active authenticated account. The server determines the account and role from authentication.

- `GET /api/v1/notifications`: returns `data` and `unreadCount`.
- `PATCH /api/v1/notifications/read`: accepts `{ "ids": ["notification ID"] }`, up to 100 IDs. IDs must belong to the authenticated account's current feed. Empty arrays are accepted.

Run checks with `node --test backend/test/notifications.test.js` and `npm run build`.
