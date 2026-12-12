# Bridge voting

Sign in and use **Community Voting** in your dashboard sidebar: `/admin/voting`, `/donor/voting`, or `/beneficiary/voting`. Voting is absent from the public navigation. All voting pages and APIs require an active authenticated account; old `/voting` bookmarks redirect through sign-in to the appropriate dashboard. Administrators can create drafts, edit them, publish immediately or schedule them, start scheduled sessions early, pause/resume, and permanently close sessions. Only unpublished drafts can be edited. Scheduled sessions open automatically by server time; expiration closes voting without depending on a background job. Pausing does not extend the deadline.

Every new session is linked to one existing campaign and has exactly two choices: **Genuine** and **Fraud**. Only an active DONOR account with a positive, confirmed/allocated/completed donation to that exact campaign may vote. Donation amount and number of donations never increase voting power. A donor has one final vote per campaign, shared across dashboard voting and campaign dispute endpoints. Repeated submissions and attempted changes return HTTP 409, including simultaneous requests. Administrators and beneficiaries can review sessions but cannot cast votes.

Older unlinked polls are retained as history and cannot accept new votes. Unpublished drafts can be edited to select a campaign and use the fixed choices; published historical polls must be closed and replaced with a campaign-linked session.

Results can be live, available after closing, or restricted to administrators. Member responses contain no other voter identifiers or allowlists. Percentages represent ballot counts; zero ballots produce zero percentages. The interface refreshes every 15 seconds. Votes are authenticated, recorded in MongoDB, and are not anonymous or written to the blockchain.

## Database and startup

Voting requires MongoDB 7 configured as a replica set (Atlas is also suitable). MongoDB transactions atomically update the ballot, session totals, and audit log. Without a database or transaction support, voting returns HTTP 503 and does not accept temporary votes. Set a private `JWT_SECRET` of at least 32 characters before running Docker Compose; production startup rejects the published development secret. The supplied Docker Compose configuration initializes a single-node replica set and waits for MongoDB readiness before starting the backend.

For a locally installed MongoDB, start it with `mongod --replSet rs0 --bind_ip 127.0.0.1`, initialize it once using `mongosh --eval "rs.initiate()"`, and set `MONGODB_URI=mongodb://127.0.0.1:27017/bridge_db?replicaSet=rs0` in `backend/.env`. Existing database data is preserved. Configure a private replica set with authentication for hosting; the Compose service is a local development configuration.

Production administrators must be provisioned explicitly: set `ADMIN_EMAIL`, `ADMIN_PASSWORD` (12 or more characters), and optionally `ADMIN_NAME`, then run `npm run create-admin` in `backend`. The command creates a new account and refuses to overwrite existing accounts. Public registration cannot create administrators. Unsigned demo tokens and automatic master-administrator login are disabled. Existing signed accounts continue to work; the prototype role switch now leads to sign-in.

## Schema and integrity

- `VotingSession`: creator reference, title/description, embedded options with stable IDs and counts, start/end times, lifecycle state, eligibility and result visibility settings, total ballots, and revision. Index on status/start/end supports lifecycle queries.
- `CampaignBallot`: campaign and donor references, immutable Genuine/Fraud choice, and timestamps. A database unique index on `(campaignId, donorId)` prevents duplicate voting across sessions and endpoints. Historical campaign ballots are recognized when checking for previous votes.
- `Vote`: session and voter references, option ID, and timestamps. A database unique index on `(sessionId, voterId)` enforces one ballot across devices and requests; an additional index supports per-option queries.
- `AuditLog`: administrative events, recorded ballots without choice data, and rejected voting attempts. The session document is written by both ballots and administrative transitions, so MongoDB detects concurrent changes and retries the transaction. A ballot and its counters cannot commit if the audit write fails.

Role and active-account eligibility are evaluated at submission. Changes to eligibility settings, options, or dates are forbidden after publication. Participation statistics use the current eligible-account count, which can change if accounts are suspended or created. Admin audit views show the latest 100 events. Session lists return the latest 200 sessions.

## API

All endpoints are below `/api/v1/voting` and require authentication with signed Bearer tokens, including session lists and results.

| Method | Path | Access / purpose |
|---|---|---|
| GET | `/` | Authenticated published sessions; admins also see drafts. Optional `status` filter |
| POST | `/` | Admin: create draft |
| GET | `/:id` | Session, own eligibility/ballot, permitted results |
| PATCH | `/:id` | Admin: edit draft; include current `revision` |
| POST | `/:id/actions` | Admin: `publish`, `start`, `pause`, `resume`, `close` |
| POST | `/:id/votes` | Eligible account: submit `optionId` |
| GET | `/:id/eligibility` | Authenticated account's own eligibility and ballot state |
| GET | `/:id/results` | Enforces creator's visibility settings |
| GET | `/:id/statistics` | Admin participation and audit events |

Validation errors return 400; authentication failures 401; forbidden eligibility/results/actions 403; missing sessions 404; invalid lifecycle/duplicate changes 409; database unavailability 503.

## Existing campaign dispute voting

Campaign reporting, beneficiary evidence, and admin resolution remain available. Voting uses the same confirmed-donation rule and one final Genuine/Fraud ballot per donating donor. Old APPROVE/REJECT records are interpreted as Genuine/Fraud and count as one vote each when tallying results. Evidence is accepted only from the campaign owner or an administrator, and only while awaiting evidence. Transactions serialize updates and resolution. A zero-ballot dispute cannot be finalized; tied nonzero totals retain the existing approval rule.

Public dispute responses omit ballots and donor contact information. Rejected disputes queue **pending** refunds rather than fabricating completed blockchain transactions. This voting change does not execute payments; pending refunds require the project's real payment/blockchain processing workflow.

## Verification

### Sample voting data

Run `npm run seed:voting` from the project root (or `backend`) to add six sample campaign review sessions: two active, one upcoming, one paused, one closed, and one draft. Existing campaigns and an active administrator are required. New samples use Genuine/Fraud choices and start without ballots; the seeder never fabricates confirmed donations or casts votes on another donor's behalf. Existing samples are preserved, including older unlinked historical polls.

The seeder uses the configured MongoDB replica set and commits all new sample data in one transaction. Repeating the command skips existing sample sessions, retaining their dates, administrator changes, and any real votes subsequently submitted. Older, unchanged seed titles have their `[Demo]` prefix removed when this command runs; ballots and other session fields are retained. It never runs automatically at startup and does not reset application data. Open **Community Voting** inside the admin dashboard and select **All** to see every sample, including the draft.

Run `npm test` in `backend` and `npm run build` in `frontend`. Tests use a disposable MongoDB replica set through `mongodb-memory-server`, never the application database. The first integration run downloads MongoDB; network access is required. Tests cover lifecycle transitions, deadlines, duplicate and concurrent requests, fixed Genuine/Fraud options, immutable choices, donation eligibility, result privacy, audit rollback, authentication bypass prevention, and public administrator-registration rejection.
