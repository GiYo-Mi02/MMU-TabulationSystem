# Offline PostgreSQL conversion plan

Prepared 29 October 2026; revised for the user's requirement of no internet and no Wi-Fi, using a mix of laptops and tablets. Planning only; no application or database changes implemented.

## 1. Recommended outcome

Keep the existing React screens and routes. Replace direct Supabase access with a local Node.js/Express API backed by PostgreSQL on the event host. Serve the built frontend, API, uploaded photos, and live updates from that host.

Admin, judges, and projector devices connect by Ethernet cable to an isolated network switch. Wi-Fi is disabled on event devices; no internet uplink is connected. The host and switch must remain running, and submissions need a wired connection to the host to become official. A router is optional for local DHCP/DNS only, with its radios disabled and WAN disconnected; a switch plus assigned local addresses can operate without a router.

Size for **50 registered judges overall**, with **up to 10 assigned judges per round as a working assumption** from the user's reply. That reply also said “at least”; confirm the exact per-round limit before enforcing it. Make the round limit configurable. Fifty judge accounts do not require fifty physical stations: plan for ten wired stations shared across rounds if only ten judges work at once. Keep account/session switching explicit and do not discard a previous judge's pending drafts. Stress-test fifty client connections; provision and test fifty physical connections only if all fifty devices will remain connected.

```mermaid
flowchart LR
  A[Admin laptop / Ethernet] --> R[Isolated Ethernet switch]
  J[Judge laptops and tablets / Ethernet] --> R
  P[Projector browser / Ethernet] --> R
  R --> W[Local HTTPS endpoint]
  W --> N[Node.js API and built React app]
  N --> D[(Local PostgreSQL)]
  N --> F[Local contestant photos]
  N --> L[LAN live update stream]
  D --> B[Backups on separate storage]
  F --> B
```

Only the host needs PostgreSQL and Node.js. Judge devices use their browsers. Database credentials stay on the server; port 5432 is not opened to judges.

Two offline situations must have different behavior:

- **No internet or Wi-Fi, wired LAN working:** all admin input, photo uploads, scoring, assistance, live standings, locks, and exports continue normally.
- **A device loses LAN:** retain its drafts and pending submissions locally, show that they are not saved on the server, and reconcile on reconnect. It cannot notify admin or affect standings while disconnected. A new device cannot load an app it has never received while the host is unreachable.

## 2. Findings from this checkout

These are source observations, not a live database audit or hardware verification.

- `package.json` contains a React/Vite frontend and Supabase client, with no application API server or PostgreSQL driver. `vite.config.js` already enables LAN hosting on port 3000; database calls still go to the configured Supabase endpoint.
- `src/lib/supabase.js` creates the browser client from `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Pages and components directly query tables and subscribe to Supabase Realtime.
- `src/pages/JudgePageNew.jsx:702` submits scores by deleting **all existing rows for the judge/contestant pair**, then inserting replacements in separate batches. A failure can leave missing or partial scores; the deletion is not scoped to a round.
- `src/pages/AdminCompetitionEditor.jsx:503` edits a category by deleting its criteria and recreating them. The supplied schema cascades deletion from criteria to scores, so editing a scored rubric can remove results.
- Admin routes in `src/App.jsx` have no authentication guard; the inspected admin layout does not establish an admin session. Judge identity is looked up using a URL token. `src/lib/utils.js` currently generates those tokens with `Math.random()`.
- `src/components/admin/ContestantsList.jsx` uploads required contestant photos to Supabase Storage. Copying database rows without downloading the photos would leave an internet dependency.
- `index.html` loads fonts from Google Fonts and cdnfonts. Bundle those locally or use agreed system fallbacks.
- `src/components/ui/LiveIndicator.jsx` checks Supabase every five seconds. Replace that with host/API/database health and live-stream state.
- Score drafts in the judge page are React state. No durable score outbox or service-worker registration was found; the observed `localStorage` use is theme persistence.
- `ResultsBoard.jsx` supplies category judge assignments to the scoring library. `PublicLeaderboard.jsx`, `AdminLeaderboardDynamic.jsx`, and `RankingPage.jsx` currently supply round assignments but omit that category assignment input. Unify their input rules during migration.
- SQL files include both legacy `scores` and the current `contestant_scores` model. The unified setup also assumes Supabase publication/storage objects; it cannot simply be run unchanged on plain PostgreSQL. Some historical scripts disable RLS or permit broad access. Do not use filename order as the migration specification.
- The checkout already has uncommitted changes. Implementation must preserve them and begin with a recorded baseline.

## 3. Deployment and networking

Recommended starting arrangement, subject to a real venue test:

- Dedicated Windows host with SSD, a modern four-core CPU, and preferably 16 GB RAM. This is a planning baseline, not a measured minimum.
- Gigabit Ethernet switch, tested Cat5e/Cat6 cables, and enough ports for every simultaneously connected device. With ten judge stations plus a separate host, admin, and display, thirteen ports are needed; a 16-port switch leaves three spare if no additional infrastructure uses ports. If fifty judge devices must connect together, a 48-port plus 16-port switch pair provides 62 usable endpoint ports after one inter-switch link, before optional DHCP/DNS equipment is counted. Use a dedicated private subnet with a fixed host address, and cable the host and every client. No wireless access point is required.
- Judges have a mix of laptops and tablets. Laptops need built-in Ethernet or tested USB Ethernet adapters. Tablets need model-compatible USB-C or Lightning Ethernet adapters; where necessary use a powered adapter/hub supporting simultaneous charging. Confirm each exact tablet/OS/adapter combination actually supports Ethernet and can run a full scoring session with Wi-Fi and cellular disabled. Connector shape alone does not prove compatibility. Replace an incompatible tablet with a wired laptop for the event; do not make Wi-Fi its fallback. Inventory device models before procurement and keep spare tested adapters/cables.
- Route, label, and secure cables at each seat; test every port and adapter in the venue. Use wired shared stations across rounds where appropriate, with deliberate judge login/logout and pending-score checks between users.
- PostgreSQL as a Windows service, bound to loopback. Use a supported stable version selected during implementation; install and verify `psql`, `pg_dump`, and `pg_restore`. Do not overwrite an existing cluster.
- Node.js API as a managed background service with restart-on-failure and logs. Use a maintained Node.js LTS release, pinned dependencies, and a small `pg.Pool` initially capped at 10 connections; tune from measured behavior. Fifty browsers do not require fifty database connections.
- One local HTTPS endpoint serving React, `/api`, live events, and `/uploads`. Configure a local DNS service if desired and a trusted local certificate authority on the managed devices before the event. A fixed private IP with a matching trusted certificate avoids a DNS dependency. No public DNS is required.
- No certificate renewal, DNS resolution, login, CDN, or runtime package download may depend on internet access. Supply installers, dependencies, built assets, local certificates, and operator instructions in an offline installation bundle on removable media. Installation/reinstallation and a cold start must work with internet and Wi-Fi disabled. Any acquisition of software or existing cloud exports happens separately before this offline deployment; if internet is prohibited during preparation too, those artifacts must be supplied on offline media.
- Restrict Windows Firewall to the event LAN and the application endpoint. Keep PostgreSQL private. Configure host sleep/lid behavior for event operation and provide power protection for the host, Ethernet switches, and any local DHCP/DNS equipment.
- Store live database files and uploads outside the source checkout and outside OneDrive synchronization, for example under a dedicated `C:\TabulationData` directory. Back up intentionally rather than syncing an active PostgreSQL data directory.

HTTPS is part of the resilient browser deployment: service workers require a secure context. The `localhost` exception applies to the device itself, not a judge visiting the host's private IP. Ordinary LAN HTTP can support a connected prototype, but must not be presented as a complete offline-reload/PWA deployment. [MDN service-worker requirements](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API)

Judge links must use the configured LAN origin. The current `window.location.origin` approach would produce unusable judge links if admin opens the host through `localhost`. Also provide a visible/copyable link fallback for devices where clipboard access fails.

## 4. PostgreSQL data and migration

Preserve these ten current application tables and their IDs/relationships: `judges`, `contestants`, `rounds`, `categories`, `criteria`, `contestant_scores`, `round_judges`, `category_judges`, `settings`, and `assistance_requests`.

Before writing migrations, compare the source schema, constraints, row counts, and extensions against this checkout, using a supplied export if working without internet. Existing Supabase data and Storage objects must already be exported and available on offline media before deployment; retrieving cloud-only records cannot happen without internet. If there is no existing data to retain, create an explicitly empty event instead. Do not fabricate legacy-to-current score conversions.

Proposed supporting structures:

- `admin_users` and `sessions`: local login, password hashes, roles, revocable judge/admin sessions.
- `competition_state`: one authoritative state record containing active round, lock, generation, scoring epoch, and state revision. Expose legacy settings fields through the API during transition; avoid two independent sources of truth.
- `scorecards`: judge/contestant/round/rubric revision, submission revision, and saved timestamp for conflict detection.
- `score_requests`: unique request ID, actor, payload digest, committed result/receipt, and timestamps for retry deduplication.
- `audit_log`: actor, action, affected record, previous/new values, reason where relevant, server time, and request ID. Scores, lock changes, rubric edits, resets, and assignment changes are audited.

Preserve score uniqueness on `(contestant_id, judge_id, criterion_id)` for the current one-event model. Keep scores as fixed-precision numeric values, preserve the existing two-decimal input precision, and validate the criterion maximum in the transactional API. Add foreign-key/filter indexes based on the actual scorecard, assignment, and standings queries. Use parameterized SQL and a non-superuser application role.

Rubric and assignment rules:

- Keep existing criterion IDs on safe edits. Once a round has scores, block destructive criterion, category, judge, and contestant deletion; use deactivation/archive or an explicit audited correction procedure.
- Freeze rubric and assignment versions when scoring opens. Structural changes require a new revision while locked, followed by judge refresh/review. Do not make old scores silently refer to a different maximum or weight.
- Preserve saved historical results when a judge is deactivated. Define separately whether a deliberate disqualification should exclude their scores; do not let account status silently rewrite finalized results.
- Distinguish “no assignments configured” from “explicitly no judges assigned.” Recommended authorization: an explicit round roster is required before opening; category-specific assignments are subsets of it, otherwise inherit that roster. Freeze the expected judge set for completeness calculations.
- Verify category weights total 100% before opening a round; allow incomplete configuration while drafting. Treat a missing score as missing, and a deliberately entered zero as valid.

Migration sequence:

1. Save the source database export, photo manifest/files, schema metadata, and source/build revision.
2. Create a separate local PostgreSQL database and reviewed, versioned migrations. Exclude Supabase-owned schemas, publications, platform roles, and Storage policies from the plain-PostgreSQL baseline.
3. Import application rows preserving UUIDs, associations, settings, timestamps, and score precision. Keep any legacy `scores` export archived until its meaning is verified.
4. Download and checksum all required contestant photos, rewrite their URLs to relative `/uploads/...` paths, and report missing files. Support new uploads locally, with server-side image/type/size validation and safe filenames.
5. Compare row counts, uniqueness, foreign keys, score values, photo checksums, and independently calculated standings. Perform a restore rehearsal into a second database.
6. At cutover, lock/freeze the source, perform the final consistent export/import, then designate the local database as the sole writer for the event. Do not run cloud and local scoring concurrently.

## 5. Judge scoring: exact save and reconnect behavior

1. Judge opens the local unique link. The API exchanges the token for a scoped session, checks activation/assignment, and returns the allowed roster, rubric revision, active round, lock/epoch, and that judge's saved scorecards. Generate new tokens cryptographically on the server and store token hashes. Preserve existing links through a controlled migration or deliberately reissue them before rehearsal.
2. Every edit is saved to an IndexedDB draft keyed by installation/event generation, judge, round, contestant, and rubric revision. Restoring a draft must not overwrite newer server data silently. Live refresh must not replace an unsent local edit.
3. On Submit, persist an immutable request in the local outbox before sending it. Include request ID, contestant/round, scores, rubric revision, scoring epoch, and expected scorecard revision. Derive the judge ID from the session, never from a trusted client field.
4. Use one PostgreSQL transaction to coordinate the state lock and scorecard revision; validate round, activation, assignment, contestant eligibility, score bounds/precision, rubric, and requested revision. Upsert the permitted submitted criteria only. Do not delete scores belonging to other criteria or rounds.
5. Commit the score rows, scorecard revision, request receipt, audit, and state revision together. Return success only after commit. A failed save leaves the previous committed scorecard intact. PostgreSQL supports atomic conflict handling; the whole scorecard still needs its surrounding transaction. [PostgreSQL INSERT](https://www.postgresql.org/docs/current/sql-insert.html), [node-postgres transactions](https://node-postgres.com/features/transactions)
6. Show separate states: **Draft on this device**, **Pending server save**, **Saved on server at [time]**, and **Needs review**. Only committed receipts count as saved. Keep local writes and server saves distinguishable.
7. If a response is lost, retry the same request ID. An already committed matching request returns its original receipt without applying the scores again. Reusing an ID with different content is rejected. Check for an existing authorized receipt before treating a retry as a new submission after a lock.
8. Serialize pending requests per scorecard. If two tabs/devices edit the same judge/contestant/round, the second stale revision receives a conflict response and retains its draft. Never let an older delayed save overwrite a newer save.
9. After reconnect, refresh host state first. Replay pending requests only if generation, scoring epoch, rubric, and permissions still match. A closed/switched round, revoked judge, reset, or incompatible rubric produces a review state; keep the draft but do not silently accept it.
10. Lock/unlock and score writes use the same transactional state-lock order. Once the lock operation commits, no new score write from the previous epoch may commit. Reopening increments the epoch, so old queued requests cannot slip through later. An authorized admin can explicitly reopen and the judge can resubmit a reviewed draft as a new request.

IndexedDB is a device-side recovery buffer; PostgreSQL is the official score store. Browser storage can be cleared or unavailable. Detect persistence failures and show them instead of promising saved drafts. Provide an operator-assisted pending-score export/recovery path for a prolonged outage; manual imports require validation, deduplication, and an audit. [MDN IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API)

## 6. Admin input, displays, and live updates

All current admin functions must work through the local API:

- **Contestants:** create/edit roster fields, validate `(number, sex)` uniqueness, upload/change photos, archive safely.
- **Judges:** create/reissue local links, activate/deactivate, manage round/category assignments, report expected versus received scorecards. Support up to 50 registered judges and the confirmed per-round limit.
- **Competition editor:** create/order rounds, categories, criteria, weights, round metadata, participation/advancement/highlight limits, and assignment sets. Apply related changes in transactions; do not delete/recreate scored criteria.
- **Settings/results:** change active round and display name atomically; lock/unlock; enforce score visibility at the API; expose completion/missing-score reports; export summary and detailed CSV locally.
- **Assistance:** create/cancel the judge's own request and resolve it from admin. Show “not delivered” if LAN is down rather than claiming admin was notified.
- **Reset:** retain an explicit confirmation flow, take a recoverable backup first, run the reset transactionally, increment event generation, and invalidate old outbox requests/sessions as appropriate. No automatic replay of destructive admin actions.
- **Admin drafts:** preserve unsaved form input locally if the host becomes unavailable. Require a refreshed revision and explicit save when it returns. Do not queue round switches, locks, assignments, deletes, or resets for invisible later execution.

Add local admin authentication and server-enforced roles. Judge sessions can write only their own permitted scorecards; public sessions receive only permitted display data and never judge tokens, private notes, or hidden raw scores. Decide whether the existing judge “other judges' scores” view remains available; recommended default is admin-only until scoring is closed. Keep credentials out of logs and frontend build variables.

For live updates, replace Supabase subscriptions with a same-origin SSE connection per browser. REST handles mutations; SSE announces committed changes. Emit changes for scores, settings/state, contestants, judges, rounds, categories, criteria, both assignment tables, and assistance.

Use a transactionally incremented state revision, heartbeat/reconnect behavior, and a full authorized snapshot refresh after every reconnect. Events are refresh hints rather than the sole record of changes; a five-second revision poll catches a missed event if a commit succeeds just before the API process restarts. Debounce bursts. Do not open one stream per component or one database connection per judge. SSE supports server-to-browser updates and reconnect handling. [MDN SSE](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)

Serve the production `dist` build with SPA route fallback for direct judge/admin links. Bundle fonts/icons/images locally. Cache the application shell and the judge's authorized scoring context for reload resilience, using explicit build/cache versions; never cache mutations as successful responses. Keep cached data partitioned by identity and clear it on account change without discarding unresolved drafts silently. Deploy updates between rounds and avoid a forced service-worker takeover during scoring. Reconnect and explicit retry must work while the page is open; do not depend on browser background sync.

## 7. Scoring parity must be settled before conversion

The README describes summing raw criterion averages and dividing by the sum of criterion maxima. Current `src/lib/scoring.js` instead normalizes each criterion to a percentage and averages those percentages before applying the category weight. The judge page preview uses the raw-total formula.

Example with one judge, two criteria, and a 100%-weighted category: scores **10/10** and **10/30** produce **66.67** using current `scoring.js`, but **50.00** using the README/judge preview formula. Equal maxima can hide this difference.

Before implementation, capture fixtures from existing event rules and choose one approved scoring contract. Preserve the selected formula, category/round assignment precedence, missing-score behavior, decimal rounding, overall aggregation, gender grouping, advancement, and highlight rules across every screen and CSV. Current overall code sums category contributions across rounds; do not silently rescale it to 100.

Use a single server-side standings service based on that approved contract. The frontend may use the same pure calculation for previews, but official admin/public/export outputs come from the same committed data snapshot and scoring version. Display incomplete standings as provisional; publish finalized standings only after completeness review and locking. Specify tie behavior, including ties at advancement cutoffs, instead of relying on source row order. Any intentional rule correction is recorded separately from transport/database migration.

## 8. API and file changes to implement

Proposed API groups:

- `GET /api/health/live`, `GET /api/health/ready`: process and database readiness, build ID, instance/generation, and state revision; no secrets.
- `POST /api/auth/admin/login`, logout/session endpoints, and `POST /api/auth/judge/exchange` for local sessions.
- `GET /api/judge/bootstrap`, `GET /api/judge/scorecards`, `POST /api/judge/scorecards`, and receipt lookup by request ID.
- Admin CRUD endpoints for contestants, judges, rounds, categories/criteria, and assignments; photo upload endpoint.
- Transactional `/api/admin/state/active-round`, `/api/admin/state/lock`, visibility, backup, and reset operations with revision checks.
- Judge/admin assistance endpoints, admin/public standings endpoints, CSV exports, and `GET /api/events`.

Proposed new files/directories: `server/index.js`, `server/db.js`, `server/routes/`, `server/services/`, `database/local/`, `src/lib/api.js`, `src/lib/realtime.js`, `src/lib/offlineStore.js`, local service/backup scripts, and focused database/API/browser tests. Names are implementation targets, not existing files.

Refactor all Supabase consumers, including `JudgePageNew`, all admin components/pages, `AdminLayout`, `PublicLeaderboard`, `RankingPage`, `TestRankingPage`, and `LiveIndicator`. Preserve routes and visual layout. Retire or isolate debug/test screens from the event build. Remove the runtime Supabase import/environment requirement after the last consumer is migrated. Keep the database URL server-only; use relative browser API URLs to avoid device-specific `localhost` mistakes.

## 9. Work packages and exit criteria

Estimates are planning ranges for one developer familiar with this code, excluding venue procurement and unexpected data issues. Work is sequential where later packages depend on earlier ones.

1. **Baseline and rules — 1–2 developer days.** Record the dirty checkout, inspect the source schema/data, settle the formula and per-round judge limit, define fixtures and migration manifest. Exit: known counts, assets, and signed-off scoring/assignment contract.
2. **Local database and service foundation — 2–3 days.** Add migrations, import rehearsal, API host, connection pool, local sessions, health checks, and service startup. Exit: an actual laptop and tablet load the built app and use authenticated local reads over Ethernet with Wi-Fi/cellular disabled and no internet uplink.
3. **Admin workflows — 2–3 days.** Migrate roster/photos, judges, editor, assignments, state controls, assistance, safe reset, and exports. Exit: a complete competition can be configured locally and edits cannot erase saved scores accidentally.
4. **Judge scoring integrity — 2–3 days.** Implement scoped scorecards, atomic upserts, validation, idempotent receipts, revision conflicts, auditing, and lock races. Exit: injected failures preserve old data and retries do not duplicate or overwrite newer scores.
5. **Unified standings and LAN updates — 1–2 days.** Move official standings to the server, align assignment inputs, wire all refresh events, visibility, displays, and CSV. Exit: admin, projector, and exports agree on the same revision and fixtures.
6. **Disconnected-device recovery — 2–3 days.** Add IndexedDB drafts/outbox, reconnect review rules, local assets, app-shell caching, trusted HTTPS/device setup, and pending recovery. Exit: draft/reload/reconnect tests pass on the intended phones/tablets/laptops.
7. **Operations and event rehearsal — 2–3 days.** Add start/status/backup/restore tools, offline install bundle, recovery handbook, cable/adapter inventory, load test, and full wired-only rehearsal. Exit: the following acceptance checks pass with recorded evidence. Allow extra procurement/setup time if compatible tablet adapters or charging hubs are unavailable.

**Total estimate: 12–19 developer days**, roughly 3–4 working weeks plus contingency and event staff rehearsal. A connected-LAN milestone can be delivered earlier, but it is not the full reconnect-safe event release.

## 10. Required acceptance checks

- Physically disconnect every internet uplink and disable Wi-Fi/cellular on host and clients before cold-starting the system. Use Ethernet only. From fresh laptop/tablet clients, complete admin login, roster/photo input, judge setup, scoring, round switches, assistance, locking, displays, and CSV export. Runtime requests must stay on the host; cached internet assets must not mask dependencies. Reinstall/start from the offline bundle on a prepared spare host without downloading anything.
- Test ten physical wired judge stations plus admin/projector during a full round, including all tablet Ethernet/charging adapters, and a separate fifty-client burst/reconnect stress test. If all fifty judge devices will be connected together, test that actual fifty-device wired topology too. These are test targets, not current capacity claims.
- Size sample data using `contestants × sum over categories(assigned judges × criteria)`; e.g., 40 contestants × 5 rounds × 10 judges × 12 criteria = 24,000 score rows if all categories/criteria apply. Use the actual event size for final testing, including more than 1,000 rows so old pagination assumptions cannot truncate standings.
- Proposed healthy-wired-LAN targets: p95 score commit/ack under 1 second; visible standings update under 2 seconds through SSE; poll-based recovery within 5 seconds. Measure on venue hardware and tune or revise targets explicitly. Wired transport removes wireless dependence but does not guarantee zero latency or eliminate server/adapter faults.
- Unplug a judge's Ethernet cable/adapter before Submit, during the request, and after commit but before receipt. Reload/restart the browser with pending data. Verify no false “saved,” no duplicate logical scorecard, and no stale overwrite.
- Submit the same request twice, modify/reuse its ID, submit from two tabs, enter zero, omit a required criterion, send out-of-range scores, and spoof judge/criterion/round IDs. Expect deterministic validation/conflict responses.
- Race scoring against lock, round change, reset, deactivation, and rubric/assignment changes. Confirm no stale request becomes official after its valid epoch ends; old acknowledged receipts remain distinguishable from new writes.
- Kill/restart API and database separately. Lose an SSE event. Disconnect admin Ethernet and restart a switch. Confirm durable committed scores survive, drafts remain identifiable, and all screens refresh state after recovery.
- Compare approved scoring fixtures, unequal maxima, category-specific judges, missing scores, ties, gender divisions, and advancement cutoffs across admin/public/export outputs. Enforce visibility at the response boundary.
- Back up, restore onto the spare host, verify row counts/score receipts/photos/standings, and rehearse host-address takeover with the former host stopped. Pending requests must not replay against an unrelated database generation.

## 11. Event operation and recovery

Before the event: install and reboot-test everything with internet disconnected and Wi-Fi/cellular disabled; preload photos/assets; verify trusted HTTPS, Ethernet support, and charging on each device/adapter combination; assign the host address; label and secure cables; distribute local links; run a sample round; test a backup restore; prepare a spare host/switch/adapters/cables and named operator. Do not enable Wi-Fi as an untested fallback during scoring.

During each round: verify the frozen rubric and roster; open scoring; monitor server-committed completion and device/pending status; identify missing judge/contestant scorecards; reconcile pending submissions before locking; lock; review/export; back up; advance only after unresolved cutoff ties and missing-score exceptions are addressed.

The server cannot know pending work on a completely unreachable device. A last-seen timestamp or last-reported pending count is not proof that a judge has no unsent score. Include an explicit judge/staff confirmation step before finalization.

Use scheduled PostgreSQL custom-format dumps (proposed every 5 minutes), backups after round closure, and copies of uploads plus configuration/build metadata to separate storage. PostgreSQL dumps provide consistent database snapshots; the photo files must be included separately. Keep uploads immutable during the event and retain referenced files through the backup window. Verify backups by restoring them. [PostgreSQL SQL dumps](https://www.postgresql.org/docs/current/backup-dump.html)

Proposed recovery objectives: restart services within 5 minutes; restore a replacement host within 15–30 minutes after rehearsal. With five-minute dumps, total disk/host loss can lose roughly the last backup interval **plus backup/copy delay**. A database transaction protects atomicity and restart recovery; it does not protect against losing the only disk.

If the event requires no loss of acknowledged scores after host failure, upgrade the design to a separately powered PostgreSQL standby with an explicitly chosen synchronous replication policy and rehearsed manual failover. WAL archiving/base backups offer another recovery tier but add operational work and do not by themselves guarantee zero-loss failover. [PostgreSQL recovery documentation](https://www.postgresql.org/docs/18/continuous-archiving.html)

On host failure: stop scoring, preserve judge drafts, fence/stop the old host, restore the latest verified backup to the spare, verify the generation/receipts/results, move the configured local address, and reconcile uncertain acknowledgments before reopening. Never let two restored hosts accept writes for the same event.

After the event: archive database/photos/exports/audit/build manifest together. An optional later cloud upload is a separate controlled project; bidirectional cloud sync and multi-host disconnected scoring are outside this conversion.

## 12. Alternative and remaining decisions

Self-hosted Supabase is a valid alternative if minimizing client API changes is more important than minimizing operational services. It retains PostgreSQL, REST, Realtime, and Storage locally, but requires the supported self-hosted stack, persistent volumes, local device-reachable URLs, and offline-prepared container images. It does not automatically fix the current destructive score writes, rubric deletion, authorization, or browser draft loss. Supabase distinguishes its development CLI stack from a production self-hosted deployment. For this event scope, the custom local API is the recommended default. [Supabase self-hosting](https://supabase.com/docs/guides/self-hosting)

Resolve before implementation: the exact meaning of the per-round judge limit; whether ten shared stations or fifty simultaneously connected devices are needed; exact laptop/tablet models and wired adapter/charging support; switch/host/spare availability; actual contestant/category/round counts; existing offline exports to migrate; approved formula/tie/late-score rules; managed-device HTTPS setup; and acceptable recovery-point loss. These do not prevent planning, but they affect validation and final event acceptance.

This plan is grounded in the current source and supplied SQL. No live Supabase database, installed PostgreSQL service, tablet Ethernet adapter, switch, or multi-device runtime has been verified in this planning task.
