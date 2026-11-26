# Offline tabulation: Windows host and wired clients

The application now serves its React screens, API, PostgreSQL data, fonts, contestant photographs, and live updates from one local Windows host. Internet is not required at runtime. Use Ethernet for the host, judge stations, and projector; tablets need tested Ethernet/charging adapters. The switch and host must stay powered. A disconnected judge can retain drafts, but a score becomes official only when the host commits it and returns a receipt.

## This installation

- Data and immutable uploads: `%LOCALAPPDATA%\MMUTabulation`, outside OneDrive.
- Isolated PostgreSQL cluster: loopback `127.0.0.1:5544`. The existing PostgreSQL Windows service was not changed.
- Private connection configuration: `.env.offline`. Never put database/admin secrets in `VITE_` variables or share this file with judges.
- Administrator credentials: `%LOCALAPPDATA%\MMUTabulation\administrator.txt`. Sign in at `/admin`.
- The imported source event retains 27 contestants, 27 photos, 5 judges, 5 rounds, 1 category, 4 criteria, 520 score rows, 5 round assignments, and 4 assistance records. IDs, judge links, timestamps, and score values were preserved. The local event starts **locked for review**. Source Supabase records were not changed. Treat the local event as the sole writer after cutover; there is no cloud synchronization.

## Start and stop

From this checkout, using PowerShell:

```powershell
npm.cmd run offline
```

This starts the app and, if necessary, its dedicated PostgreSQL cluster. Use `http://localhost:3000/admin` on the host until trusted HTTPS is configured. Stop the app with Ctrl+C. PostgreSQL keeps its committed records and can remain running. Never kill a database process during scoring to stop the app.

After changing source files, run `npm.cmd run offline:prepare` and restart the app. `npm.cmd run dev` is a development frontend; its API proxy expects a separately running local server on port 3001. Use the offline command for event operation.

## Prepare the wired venue network

1. Cable all devices to the isolated switch. Disconnect the WAN uplink and disable Wi-Fi/cellular during rehearsal and event use. Verify every tablet adapter and charging hub.
2. Give the host a fixed private IPv4 address on that wired subnet. Check the actual venue address; the address printed on another network is not a venue configuration.
3. Allow only the application TCP port (default 3000) on the Windows **Private** event-network firewall profile, scoped to the wired subnet. Keep PostgreSQL ports 5432 and 5544 closed to clients. Do not expose this app to the public internet.
4. Disable host sleep/lid sleep for the event and arrange power protection for the host and switch. These machine/network settings require operator setup; application code does not change them automatically.

Connected LAN HTTP works without internet, but browser service workers on a remote device require trusted HTTPS. For full reload recovery on judge devices, configure a certificate matching the fixed wired address:

```powershell
npm.cmd run offline:https -- --address 192.168.50.10
```

Replace that example with the real host address. The preparation tool uses the OpenSSL supplied with Git for Windows; set `OPENSSL_BIN` if it is elsewhere. It creates a private event CA and host certificate under the private data directory, and sets `TLS_CERT`, `TLS_KEY`, and `LAN_ORIGIN` in `.env.offline`. It does **not** install a trusted root or change firewalls. Install **only** `event-ca.crt` in the managed devices' trusted certificate store according to their OS. Keep `event-ca.key` and host `.key` files private. Restart the server after changing its address or TLS configuration. Reissue the host certificate when the wired address changes.

Open the configured `LAN_ORIGIN` on every judge device, sign into its judge link, wait for the initial load and offline shell installation, and rehearse a reload with its cable disconnected. A browser certificate warning is a failed preparation check; do not bypass it. Keep the same hostname/IP, protocol, and port throughout the event because browser recovery storage belongs to that origin.

Copy judge links from `/admin/judges` **after** `LAN_ORIGIN` is configured. The app uses that address even when the admin opens localhost. Until it is configured, links use the admin browser's origin; localhost links cannot be used from another device.

## Scoring and reconnect behavior

Live updates refresh loaded data in place. The five-second health check only triggers a data refresh when the committed event revision changes or the connection recovers. Opening a form keeps its current inputs and assignment selections; a failed save keeps the form open for correction or retry.

The judge panel exposes criterion buttons, Settings, and a separate Get assistance button. Male/Female division buttons start at that division's first contestant; Next contestant advances by number within the current division and stops at its end. Criterion buttons have no ordinal labels: Entered indicates a valid device draft, Saving indicates a pending request, and Saved indicates a server acknowledgment. Valid scores autosave after about one second without input, including incomplete scorecards. Save scores remains available for an immediate complete-card save. Device drafts and pending requests stay separate from acknowledged server records. The portrait fits the full uploaded image inside a bounded frame; full-body views require full-body source photos.

- Assign judges to the round before reopening scoring. Category rosters, when present, are subsets of that round roster; otherwise categories inherit it. Round judge targets remain configurable; no arbitrary ten-judge cap was added.
- Select the active round while scoring is locked. Opening requires contestants, criteria, active assigned judges, and category weights totaling 100%.
- Editing a judge score writes a device draft to IndexedDB. Autosave first persists an immutable request containing valid entered criteria, then sends it to the host. The server validates assignments, bounds, access context, and scorecard revision and updates only submitted criteria in a transaction. Blank or invalid input does not become an invented zero. UI states distinguish draft, pending server save, acknowledged save time, and needs review. Browser storage failure is visible; export pending scores and keep the page open if persistence fails.
- A missing acknowledgment is retried with the same request ID. The host returns the original receipt if it already committed, even after scoring locks. A duplicate ID with changed content is rejected.
- Locking, reopening, switching rounds, and changing rubric/assignments invalidate old unsent access contexts. Requests with stale event generation, epoch, rubric version, or scorecard revision need review. Retained input is not silently accepted into a reopened round.
- Two tabs/devices cannot overwrite newer committed scores using an older revision. Local recovery records also use a revision check: a second tab must export its input and reload if another tab changed that judge's device record. Prefer one open tab per judge station.
- A disconnected judge cannot deliver assistance requests or update standings. Pending-score exports are recovery evidence, not official submissions; staff must reconcile them against server receipts before any manual correction.
- Private notes stay on the judge device. Judges can inspect their own submitted scores. Admin/public standings use one server snapshot and the shared scoring calculation; public API responses with hidden visibility do not contain results or raw scores, and public results never contain judge tokens.
- This conversion preserves the implemented scoring contract: normalize each criterion by its own maximum, average those percentages within its category, apply the category weight, and retain the existing completion weighting and round/gender ordering. For unequal maxima, 10/10 and 10/30 in one category produce 66.67 before any existing completion adjustment. It does not adopt the old README's raw-point formula or invent new tie/advancement rules. Review official event mechanics before final acceptance.
- Scored round rubrics and judge assignments are frozen. Deactivate a judge to remove access while retaining recorded results. Referenced contestants/judges/criteria cannot be deleted through ordinary CRUD. New unscored rounds can be configured while scoring is locked.

Before finalizing a round, have every judge/staff member confirm there is no pending device input, verify completeness and cutoff ties, lock, review/export, and back up. The server cannot know what remains on an unplugged device.

## Backup and recovery

Use the Settings **Back up event** button or:

```powershell
npm.cmd run offline:backup
```

Each timestamped directory under the private data directory's `backups` contains a PostgreSQL custom-format dump, immutable uploads, and SHA-256 manifest. Reset operations first create a backup, then reset data in one transaction, lock scoring, and rotate the event generation. Reset requests are never queued by the browser.

Copy verified backup directories to separate storage after each round and periodically during scoring. Keep `.env.offline`, private TLS material, and the application/build bundle separately and privately. An automatic timer also creates a database/photo backup every five minutes while the host application is running. A backup on the host disk does not protect against losing that disk; copy it to separate storage. The default is single-host operation, with no promise of zero acknowledged-score loss after disk destruction.

Rehearse restoration into a **new** database:

```powershell
npm.cmd run offline:restore -- "C:\path\to\timestamped-backup" mmu_restore_rehearsal
```

The command verifies checksums and refuses to overwrite an existing database. It restores the database and copies photos into `restored-mmu_restore_rehearsal\uploads` under the private data directory. It does not switch the live configuration. For an actual takeover: stop/fence the former host; select the restored database in the replacement host's private `DATABASE_URL`; set `TABULATION_DATA_DIR` to that restore directory; set `MANAGED_PG=false` if the cluster was started separately or retain the original cluster directory via `PG_DATA_DIR`; preserve the original event generation and receipts; restore TLS paths and the fixed wired address; validate counts/results/photos; then reconcile pending/uncertain saves before reopening. Never allow two restored hosts to accept scores for the same event.

To change the local admin password, set `TABULATION_ADMIN_PASSWORD` privately, run `npm.cmd run offline:password`, and remove that environment variable afterward. All existing admin sessions are revoked. This does not change Supabase credentials.

## Offline host bundle

```powershell
npm.cmd run offline:prepare
npm.cmd run offline:bundle
```

The generated `offline-bundle` folder contains built assets, the local server, installed packages, Windows x64 Node/PostgreSQL runtimes, checksums, and `Setup.cmd`, `Start.cmd`, `Backup.cmd`, and `Restore.cmd`. No npm registry access or build is needed on a replacement Windows host. Run `Setup.cmd` once on a new host and `Start.cmd` to launch it. A verified event backup and private TLS/configuration files are transferred separately; the bundle deliberately excludes them. Rehearse setup, restore, address takeover, and cold start on the actual spare machine with internet and Wi-Fi disabled. Runtime bundling on this host is not proof of driver, certificate-trust, firewall, or adapter readiness on another machine.

## Validation and acceptance

```powershell
npm.cmd run lint
npm.cmd test
npm.cmd run test:server
npm.cmd run test:judge-autosave
npm.cmd run offline:prepare
npm.cmd run offline:check
```

The API suite creates disposable separate databases and tests authorization, visibility, SQL identifier validation, explicit zero, atomic rollback, idempotency, stale revisions, lock races, assignment/deactivation, scored rubric protection, snapshot scoring, backup/restore, and 50 simultaneous streams/submissions. It never resets the imported event. The frontend suite includes IndexedDB draft reload, immutable pending-request recovery after a lost acknowledgment, existing judge interactions, and route smoke tests. Measured timings describe this computer's test load, not venue-device capacity.

Remaining operator acceptance: trusted HTTPS on actual devices; wired-only cold start; ten or the actual number of physical judge stations; tablet Ethernet/charging compatibility; host/switch power and sleep; local firewall; all screens/exports/photos; cable loss before/during/after save; a restored spare host; and an event-staff review of incomplete scores and tie/advancement mechanics. Automated browser visual review was unavailable because the browser host could not safely identify the active URL; no physical browser/device acceptance is claimed.
