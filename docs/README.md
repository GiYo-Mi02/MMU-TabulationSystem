# MMU Tabulation System

React/Vite tabulation with a local Node.js API and PostgreSQL. Admin, judges, photos, assistance, live standings, CSV exports, and backups operate without internet over an isolated wired network.

The existing screens/routes and implemented scoring calculation are preserved. Official score saves use atomic transactions, scoped judge sessions, request receipts, and conflict detection. IndexedDB retains judge drafts and pending submissions. A generated service worker caches the application shell on localhost or trusted HTTPS.

## Run this installation

```powershell
npm.cmd run offline
```

Open `http://localhost:3000/admin` on the host. Local administrator credentials are in `%LOCALAPPDATA%\MMUTabulation\administrator.txt`. Existing event data has been copied locally and scoring is locked for review. Supabase is no longer a runtime dependency.

Read [the offline operations guide](OFFLINE_LAN_GUIDE.md) before connecting judges. It covers wired networking, trusted HTTPS, local judge links, event cutover, scoring/reconnect behavior, backup/restore, and the offline Windows host bundle. Run the commands in this documentation from the repository root.

## First installation on another prepared host

Use the generated offline bundle's `Setup.cmd` and `Start.cmd`, or install Node 24 and PostgreSQL 18 ahead of the event, install dependencies with `npm ci`, and run:

```powershell
npm.cmd run offline:setup
npm.cmd run offline:prepare
npm.cmd run offline
```

Setup creates an isolated cluster and a non-superuser application role. It refuses to replace existing configuration or database files. Data lives outside OneDrive. Do not use old Supabase setup SQL against this local database; versioned local schema lives in `database/local`.

## Useful commands

- `offline:check`: database, migration checksum, local photos, configuration.
- `offline:backup` / `offline:restore`: checksummed database-and-photo recovery.
- `offline:https -- --address <wired-host-IP>`: prepare the private event certificate and LAN origin.
- `offline:bundle`: build an offline Windows host package from prepared local assets/runtimes.
- `offline:export-source` / `offline:import-source -- <directory>`: read-only source export and empty-event-only local import.
- `test` / `test:server` / `lint`: frontend and isolated PostgreSQL/API checks.

Trusted HTTPS and a rehearsal on the actual wired devices are required for full client reload recovery. A browser that loses its host connection can retain input but cannot make it official until it reconnects.

## Documentation index

### Current operation

- [Offline operations and recovery](OFFLINE_LAN_GUIDE.md)

### Earlier implementation and planning references

These documents preserve earlier Supabase setup, UI work, mock data, and scoring investigations. Some instructions describe the app before the offline conversion. Use the offline operations guide above for the current system.

- [Frontend design and earlier verification](FRONTEND_GUIDE.md)
- [Original offline PostgreSQL conversion plan](OFFLINE_POSTGRESQL_PLAN.md)
- [Category judge assignments](CATEGORY_JUDGE_ASSIGNMENTS.md)
- [Judge category visibility](JUDGE_CATEGORY_VISIBILITY.md)
- [Competition editor guide](COMPETITION_EDITOR_GUIDE.md)
- [Dynamic scoring implementation notes](DYNAMIC_SYSTEM_COMPLETE.md)
- [Competition workflow diagram](WORKFLOW_DIAGRAM.md)
- [Mock data guide](MOCK_DATA_GUIDE.md)
- [Mock judge links](TEST_JUDGE_LINKS.md)
- [Scoring fix explanation](SCORING_FIX_EXPLANATION.md)
- [Scoring fix readiness notes](SCORING_FIX_READY.md)
- [Score normalization investigation](SCORING_NORMALIZE_FIX.md)
