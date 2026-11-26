# MMU Tabulation: System Audit

Date: 2026-11-26. Scope: the current working tree (offline PostgreSQL version). This is an audit only. No application code was changed.

**Evidence labels**

- **Reproduced**: confirmed by running it against a throwaway database or the scoring function.
- **Code**: found by reading the source, not run in a browser.

**Severity**: Critical (can block the event or produce wrong results), High (breaks a task or misleads the operator), Medium (slows work or confuses), Low (polish).

---

## 1. Overview

### 1.1 System health

| Check | Result |
| --- | --- |
| `npm run lint` | Pass |
| `npm test` | 55 / 55 pass |
| `npm run test:judge-autosave` | 7 / 7 pass |
| `npm run test:server` | 27 / 27 pass |
| Browser and device testing | Not done in this audit |

The passing tests do not cover the failures listed below.

The base is solid: score saving is transactional and idempotent, judges only receive their own scores, public results are hidden at the API, and judge drafts survive reloads. The main problems are in **competition setup, judge assignment, ranking rules, and admin workflow**.

### 1.2 Fix these before the next event

| # | Problem | Severity | Section |
| --- | --- | --- | --- |
| 1 | After one round has scores, its judges cannot be assigned to later rounds | Critical | J-1 |
| 2 | Deactivating a judge mid-round makes that round impossible to reopen | Critical | J-2 |
| 3 | "Advance per Gender" has no effect on who advances | Critical | C-1 |
| 4 | Judges are shown, and can score, every contestant in every round | Critical | C-2 |
| 5 | Identical totals receive different ranks (no tie rule) | Critical | R-1 |
| 6 | Judge cards show categories the judge is not assigned to | High | J-3 |
| 7 | Standings do not show contestants who have no scores yet | High | R-2 |
| 8 | New assistance requests never pop up a notification | High | O-1 |

### 1.3 Overview page (`/admin`)

You reported no issues here, and nothing here blocks the event. Optional notes only:

| ID | Severity | Note | Evidence |
| --- | --- | --- | --- |
| OV-1 | Low | "Latest submissions" sorts by first creation time, so edited scores never move to the top. It reads 10 score rows and then removes duplicates, so it often shows only one or two entries. | Code: [AdminDashboard.jsx](../src/pages/AdminDashboard.jsx#L56-L62) |
| OV-2 | Low | The setup links are static. A readiness checklist (contestants, weights 100%, judges assigned, round selected) would tell the operator what is missing. | Code |

---

## 2. Competition (`/admin/competition`)

### 2.1 How it works now

- A **round** has categories. A **category** has a weight and criteria.
- Structure can change only while scoring is locked. Once a round has any score, its rounds, categories, criteria and judge assignments are frozen.
- Within a category, each criterion is converted to a percentage of its own maximum, and those percentages are **averaged equally**.
- Three separate controls look like judge allocation: round "Judge Allocation", category "Judge Allocation", and the real assignments on the Judges page. Only the last one matters for scoring in normal use.

### 2.2 Failing

| ID | Severity | Problem | Evidence |
| --- | --- | --- | --- |
| C-1 | Critical | "Advance per Gender" is saved and displayed but never used. Advancement is cut by "Max Participants" instead. With advance = 1 and 3 contestants, all 3 appear in the next round. | Reproduced: [scoring.js](../src/lib/scoring.js#L493-L524) |
| C-2 | Critical | The judge workspace sends every contestant in every round, and the server accepts scores for eliminated ones. | Code: [app.js](../server/app.js#L169-L196), [scores.js](../server/scores.js#L39-L40) |
| C-3 | Critical (confirm the rule) | Criterion maximums do not act as weights. In a 50-point plus 10-point category, `50 + 0` and `0 + 10` both total 50. The "x/100 pts" counter suggests points are summed. | Reproduced: [scoring.js](../src/lib/scoring.js#L90-L108) |
| C-4 | High (confirm the rule) | "Overall" adds every round's weighted total with no round weighting. Two 100% rounds give totals out of 200. | Reproduced: [scoring.js](../src/lib/scoring.js#L418-L435) |
| C-5 | High | Existing criteria cannot be edited. Fixing a typo or maximum requires removing and re-adding the criterion. | Code: [CompetitionForms.jsx](../src/components/admin/CompetitionForms.jsx#L150-L176) |
| C-6 | High | A scored round cannot even be renamed, because every round edit is treated as a rubric change. | Reproduced: [data.js](../server/data.js#L243-L294) |
| C-7 | High | "Open Category" and "Convention Category" checkboxes do nothing in scoring or judging. Toggling them still invalidates judges' unsent drafts. | Code: [AdminCompetitionEditor.jsx](../src/pages/AdminCompetitionEditor.jsx#L641-L667) |
| C-8 | High | Category "Judge Allocation" is never used, yet the card says "N judges assigned". Round "Judge Allocation" is ignored once real assignments exist. | Code: [AdminCompetitionEditor.jsx](../src/pages/AdminCompetitionEditor.jsx#L1096-L1101) |
| C-9 | Medium | Move up/down works across all rounds, so moving the first or last category of a round can appear to do nothing. New categories can get duplicate order numbers after a delete. | Code: [AdminCompetitionEditor.jsx](../src/pages/AdminCompetitionEditor.jsx#L669-L700) |
| C-10 | Medium | Changing the active round updates the dropdown before saving and does not revert on failure. The real reason ("Lock scoring before switching rounds") is replaced by a generic message. | Code: [AdminCompetitionEditor.jsx](../src/pages/AdminCompetitionEditor.jsx#L702-L719) |
| C-11 | Medium | Opening the page with no rounds silently creates four sample rounds. | Code: [AdminCompetitionEditor.jsx](../src/pages/AdminCompetitionEditor.jsx#L290-L330) |
| C-12 | Medium | The category delete warning says scores will be deleted. Scored categories cannot be deleted at all, and the error shown is generic. | Code: [AdminCompetitionEditor.jsx](../src/pages/AdminCompetitionEditor.jsx#L618-L639) |
| C-13 | Low | A criterion typed but not added with "Add" is silently dropped on save. Rounds cannot be deleted. Entering 0 judges gives an unclear database error. | Code |

### 2.3 Needs optimization

- Replace the three judge controls with **one**: the round roster, plus an optional per-category restriction.
- Remove or implement `is_open`, `is_convention`, `judge_allocation`, `judge_target` and the unused duplicate columns (`participants_per_gender`, `advance_participants`, `highlight_participants`).
- Split the 1,279-line editor page into round, category and data-loading parts.
- Freeze only the fields that change results. Names and descriptions should stay editable, with the change recorded in the audit log.

### 2.4 UX improvements

1. **One round at a time.** Round tabs across the top. The selected tab shows its settings, categories, criteria and judges. This replaces the summary card, the overview grid and the repeated list.
2. **Edit criteria inline** as table rows (name, maximum, drag to reorder), with one Save per category.
3. **Assign judges inside the round**: a checklist with "Select all active judges" and "Copy panel from previous round".
4. **Show the lock state.** A banner such as "Scoring is open: lock to edit", with a lock button. Disable frozen controls and state why, instead of failing after Save.
5. **Readiness panel** per round: weights total 100%, every category has criteria, judges assigned, contestants present. Then "Set active" and "Open scoring".
6. Plain labels: "Contestants who advance (per division)" and "Highlight top N".

---

## 3. Contestants (`/admin/contestants`)

### 3.1 How it works now

Contestants are added one at a time. Name, college, sex, age, number **and photo** are all required by the form. The database only requires name, number and sex. Numbers are unique per sex.

### 3.2 Failing

| ID | Severity | Problem | Evidence |
| --- | --- | --- | --- |
| P-1 | High (missing feature) | No bulk import. Every contestant is typed by hand. | Code |
| P-2 | High | A photo is mandatory, so the roster cannot be completed before photos are ready. | Code: [ContestantsList.jsx](../src/components/admin/ContestantsList.jsx#L89-L103) |
| P-3 | Medium | Text typed while a photo is uploading is overwritten when the upload finishes. | Code: [ContestantsList.jsx](../src/components/admin/ContestantsList.jsx#L70-L76) |
| P-4 | Medium | The delete warning says scores will be removed. A scored contestant cannot be deleted, and the error is just "Failed to delete contestant". | Code: [ContestantsList.jsx](../src/components/admin/ContestantsList.jsx#L409-L431) |
| P-5 | Medium | Cancelling an edit keeps the typed draft. Reopening restores it over the saved record. | Code: [useAdminDraft.js](../src/hooks/useAdminDraft.js) |
| P-6 | Medium | Sex, number and name can change while scoring is open. Changing sex moves recorded scores to another division without a warning. | Code: [data.js](../server/data.js#L243-L249) |
| P-7 | Low | The file picker accepts any image type, but the server accepts only PNG, JPEG and WebP. The error does not say so. | Code: [app.js](../server/app.js#L456-L469) |

### 3.3 Needs optimization

- Show smaller thumbnails and keep the original photo for the judge and audience screens.
- Remove uploaded files that no contestant uses.

### 3.4 Proposed import (CSV and Excel)

| Column | Required | Accepted values |
| --- | --- | --- |
| `number` | Yes | Whole number above 0 |
| `name` | Yes | 1 to 200 characters |
| `sex` | Yes | Male, Female, Other, M, F |
| `college` | Recommended | Text |
| `age` | Recommended | 1 to 149 |

1. **Download template** button (`.xlsx` and `.csv`).
2. **Upload** a file. Match headers without regard to case, and allow manual column mapping.
3. **Preview** every row as New, Update, Unchanged or Error, with the reason. Duplicate `sex + number` is flagged, both inside the file and against the database.
4. Choose **skip** or **update** for existing records.
5. **Import all or nothing** in one server transaction, with one audit entry (file name, row counts, file SHA-256).
6. **Photos later.** Make photo optional, show a "Missing photo" filter, and add bulk photo matching by file name (`F-01.jpg`, `M-01.jpg`).

Implementation notes: bundle the file parsers so import works offline; add a dedicated endpoint (`POST /api/admin/contestants/import`) that validates again on the server; keep the existing spreadsheet formula protection on exports.

---

## 4. Judges (`/admin/judges` and `/judge/:token`)

### 4.1 How it works now

- Adding a judge creates a permanent secret link. The admin copies it and gets it onto the judge's device.
- Rounds and categories are assigned in two separate pop-ups, one judge at a time.
- A category with **no** assigned judges is scored by every judge in the round. As soon as **one** judge is ticked, all others lose that category.

### 4.2 Failing

| ID | Severity | Problem | Evidence |
| --- | --- | --- | --- |
| J-1 | Critical | A judge who sat in a scored round cannot be given a new round or category. The server deletes and re-inserts all of that judge's assignments, so the frozen round blocks the whole change. | Reproduced: [app.js](../server/app.js#L375-L405), [data.js](../server/data.js#L255-L293) |
| J-2 | Critical | Deadlock: deactivate a judge in a scored round, and it cannot reopen ("Assign an active judge roster") while the judge cannot be removed from it (frozen). | Reproduced: [data.js](../server/data.js#L195-L204) |
| J-3 | High | "Scoring Categories" on each card lists every category in the judge's rounds and ignores category assignments. | Code: [JudgesList.jsx](../src/components/admin/JudgesList.jsx#L729-L731) |
| J-4 | High | Judges cannot be deleted in practice. Active judges are refused, judges with scores are always refused, and the screen only says "Failed to delete judge". The confirmation wrongly promises to delete their scores. | Reproduced: [JudgesList.jsx](../src/components/admin/JudgesList.jsx#L507-L527) |
| J-5 | High | "Assign Categories" is counter-intuitive: ticking one category for one judge silently removes that category from everyone else. | Code: [data.js](../server/data.js#L86-L92) |
| J-6 | Medium | Removing a judge from a round leaves their category assignment behind. The pop-up hides it, and scoring then refuses to open with a roster error. | Code: [JudgesList.jsx](../src/components/admin/JudgesList.jsx#L282-L295) |
| J-7 | Medium | A deactivated judge is still counted as expected, so completion can never reach 100%. | Code: [data.js](../server/data.js#L66-L68) |
| J-8 | High (security) | A judge link never expires and cannot be regenerated. Anyone who sees it can score as that judge. | Code: [app.js](../server/app.js#L150-L165) |
| J-9 | Medium | If copying fails or `LAN_ORIGIN` is not set, links must be typed by hand or point to `localhost`. | Code: [JudgesList.jsx](../src/components/admin/JudgesList.jsx#L481-L491) |

### 4.3 Proposed PIN sign-in (replaces links)

**Judge flow:** open `https://<host>/judge`, choose your name, enter a 6-digit PIN, and the scoring screen opens.

| Requirement | Design |
| --- | --- |
| PIN creation | Generated by the server. Shown once, with a printable slip per judge. |
| Storage | Salted `scrypt` hash only (already used for the admin password). Never plain text, never in logs. |
| Guessing protection | Lock the judge for a few minutes after 5 wrong tries, plus a per-device limit. A 6-digit PIN is not safe without this. |
| Verification | The server checks the PIN. Recommended: a new device then waits for one-tap admin approval, showing the judge name and time. |
| One device per judge | A new approved sign-in ends the old session. |
| Reset and revoke | "Reset PIN" and "Sign out device" on the judge card. |
| Staying signed in | Secure `HttpOnly` cookie, so a reload does not ask for the PIN again. |
| Transport | Use HTTPS. On plain LAN HTTP, a PIN can be read from the network. |

This also changes device draft storage, which is currently keyed by the link token and must be keyed by event and judge. Test offline reload again after the change.

### 4.4 Proposed delete behavior

| Judge state | Action offered | Result |
| --- | --- | --- |
| No scores | Delete | Removed with assignments and sessions, active or not |
| Has scores | Remove from panel (archive) | Hidden from lists, sign-in revoked, scores and name kept |

For a judge who leaves mid-event, allow removal from **unscored** rounds. For the round already in progress, the organizers must decide: keep their partial scores or exclude them. Record the decision with a reason in the audit log.

### 4.5 Filters and assignment screen

- **Filters:** Round, Category, Status (active, inactive, archived), Sign-in state, and name search. Choosing a category shows exactly who scores it, including those who inherit it from the round.
- **Assignment matrix:** judges as rows, rounds as columns, each round expandable to categories. Select all, copy from another round, and save once.
- **Explicit category mode:** "All round judges" or "Only selected judges".
- **Server fix (needed for J-1):** compare old and new assignments, and apply the freeze check only to rounds that actually change.
- Sort judges by name. Show "4 of 5 judges assigned" per round.

### 4.6 Judge scoring screen

| ID | Severity | Problem | Evidence |
| --- | --- | --- | --- |
| JS-1 | High | Autosave starts after 1 second and disables the score field while saving, which can drop focus and close the tablet keyboard. | Code: [useJudgeWorkspace.js](../src/hooks/useJudgeWorkspace.js#L409-L413), [JudgePageNew.jsx](../src/pages/JudgePageNew.jsx#L555) |
| JS-2 | High (confirm the rule) | A pause while typing "10" can save "1" as an official score until the next save. | Code |
| JS-3 | Medium | Clearing a saved score looks like removal, but the server keeps the old value. | Code: [useJudgeWorkspace.js](../src/hooks/useJudgeWorkspace.js#L362-L372) |

Suggested: save when the judge leaves the field or after a longer pause, keep the field enabled during saving, and add a final "Submit scorecard" confirmation.

---

## 5. Live scoreboard and Results & exports

### 5.1 Finding

They are the same screen. Both render [AdminStandings.jsx](../src/components/admin/AdminStandings.jsx). The only differences are the title, the description, and one extra "Export detailed scores" button.

**Recommendation:** keep one page named **Results** at `/admin/results`. Redirect `/admin/leaderboard` to it, remove the "Live scoreboard" menu item, update the Overview links and the route tests, and place both exports in one "Export" menu. The projector view at `/leaderboard` is a separate audience screen and should stay.

### 5.2 Failing

| ID | Severity | Problem | Evidence |
| --- | --- | --- | --- |
| R-1 | Critical | No tie handling. Three identical totals are ranked 1, 2, 3 by internal order. | Reproduced: [scoring.js](../src/lib/scoring.js#L281-L286) |
| R-2 | High | Contestants with no scores are left out, and expected counts only cover those shown. The page can look complete when someone was never scored. | Code: [scoring.js](../src/lib/scoring.js#L279), [AdminStandings.jsx](../src/components/admin/AdminStandings.jsx#L402-L406) |
| R-3 | High | "Export standings" exports only the rows matching the search box. | Code: [AdminStandings.jsx](../src/components/admin/AdminStandings.jsx#L97-L108) |
| R-4 | High | Incomplete scorecards are ranked together with complete ones, and locking does not list what is missing. | Code: [AdminStandings.jsx](../src/components/admin/AdminStandings.jsx#L69-L79) |
| R-5 | Medium | The detailed export's "Submitted at" is the first save time, not the latest. It has no round column. | Code: [AdminStandings.jsx](../src/components/admin/AdminStandings.jsx#L135-L148) |
| R-6 | Medium | File names contain the internal round ID. "Complete scorecards" actually counts contestants. | Code |

### 5.3 UX improvements

- Default to the active round and show one table per division.
- Add a **missing scores** panel: judge by contestant, with counts.
- Show missing items in the lock confirmation.
- Mark ties and apply the official tie-break rule.
- Export: round and division names in the file name, a print-ready signed result sheet, and the audit log head hash on it.

---

## 6. Audit logs (new menu item)

### 6.1 Current state

| ID | Severity | Gap | Evidence |
| --- | --- | --- | --- |
| A-1 | High | No page and no API. An `audit_log` table is written but cannot be viewed. | Code: [001_initial.sql](../database/local/001_initial.sql#L74) |
| A-2 | High | No hash chain. Rows can be edited or deleted without detection. | Code |
| A-3 | High | Stores only an ID, not a name. Names are lost after "Reset roster and scores". | Code: [data.js](../server/data.js#L174-L179) |
| A-4 | High | One shared `admin` account, so staff cannot be told apart. | Code: [offline-setup.js](../scripts/offline-setup.js) |
| A-5 | High | Not logged: sign-in, failed sign-in, sign-out, judge access, assistance requests, backups, uploads, exports, password change, refused actions. | Code: [app.js](../server/app.js) |
| A-6 | High (security) | Judge link tokens are stored in plain text inside log details. A viewer would expose them. | Reproduced |

### 6.2 Proposed record

| Field | Content |
| --- | --- |
| `seq` | Continuous number with no gaps |
| `occurred_at` | Server date and time, stored in UTC, displayed in Asia/Manila |
| `actor_type`, `actor_id` | admin, staff, judge or system |
| `actor_name` | Name copied at the time of the action |
| `action` | For example `judge.pin_reset`, `scorecard.save`, `scoring.lock` |
| `summary` | Readable sentence |
| `detail` | Before and after values for changed fields only, with secrets removed |
| `source` | Device address and browser |
| `prev_hash` | Hash of the previous record |
| `hash` | `SHA-256(prev_hash + canonical JSON of all fields above)` |

### 6.3 Rules

1. The server alone writes entries, in the same transaction as the action. If logging fails, the action fails.
2. A database lock serializes appends so the chain never forks. The first record uses a fixed starting value.
3. Hash an exact stored text form. Convert dates to ISO text first: the existing `stableJson` helper turns a date object into `{}`.
4. A database trigger rejects update, delete and truncate.
5. **Verify chain** recomputes every hash and reports the first broken record.
6. A hash chain detects edits, but someone with full database access could rebuild the whole chain. Record the latest hash outside the database (printed result sheet, backup manifest) at every round lock.
7. Resets never clear the log. Passwords, PINs and tokens are never stored.
8. Give each staff member a named account before relying on the identity column.

### 6.4 Page

Table with Date and time, Name, Role, Action, Details and short hash. Filters by person, action type, round, date range and search. Pagination, a verification badge, a row detail view, and CSV export that includes the hashes.

### 6.5 Implementation warning

The migration runner applies only `001_initial.sql` and refuses to start if that file changes ([db.js](../server/db.js#L43-L65)). **Do not edit it.** Add support for numbered migrations first, then add the audit, PIN, staff account and archive changes as new files. Decide how to treat old log rows, for example by keeping them as a separate unverified history.

---

## 7. Other areas

### 7.1 Assistance, Settings and audience display

| ID | Severity | Problem | Evidence |
| --- | --- | --- | --- |
| O-1 | High | The "judge requested assistance" pop-up waits for an `INSERT` event, but the server only sends `REFRESH`. Only the badge count updates. | Code: [AdminLayout.jsx](../src/components/layout/AdminLayout.jsx#L63-L72), [app.js](../server/app.js#L37-L42) |
| O-2 | High | The audience display hides all results after one failed refresh. It should keep the last results. | Code: [PublicLeaderboard.jsx](../src/pages/PublicLeaderboard.jsx#L26) |
| O-3 | Medium | "Show scores" publishes results in one click with no confirmation. | Code: [SettingsPanel.jsx](../src/components/admin/SettingsPanel.jsx#L180-L186) |
| O-4 | Medium | "Round display name" is ignored by the judge screen whenever a round exists. | Code: [JudgePageNew.jsx](../src/pages/JudgePageNew.jsx#L420-L424) |
| O-5 | Medium | A failed reset hides the real reason. | Code: [SettingsPanel.jsx](../src/components/admin/SettingsPanel.jsx#L80-L83) |
| O-6 | Medium | When the admin session expires, pages show errors instead of the sign-in screen. | Code: [AdminAccess.jsx](../src/components/layout/AdminAccess.jsx#L11-L17) |
| O-7 | Low | The audience "All contestants" podium mixes divisions. | Code |
| O-8 | Low | Assistance shows time without date, and staff must retype their name for each request. | Code |

### 7.2 Performance and reliability

| ID | Severity | Problem | Suggested fix |
| --- | --- | --- | --- |
| T-1 | High | A full backup runs every 5 minutes, even when nothing changed, and is never cleaned up. Current folder: 28 backups, 249 MB (about 9 MB each, roughly 100 MB per hour of uptime). [index.js](../server/index.js#L38-L49) | Back up only when the revision changed, keep a rolling set, store unchanged photos once |
| T-2 | Medium | Each change makes every open screen reload. The live stream and the 5-second check can both trigger it for the same change. [supabase.js](../src/lib/supabase.js#L127-L172) | Track the last revision and refresh once |
| T-3 | Medium | Score saves, standings and judge screens load every table. [data.js](../server/data.js#L26-L58) | Load only what is needed; cache standings per revision |
| T-4 | Medium | In `npm run dev`, the proxy rewrites the host, so the origin check should refuse sign-in and saves. [vite.config.js](../vite.config.js#L17-L20) | Set `changeOrigin: false`, and run the server on port 3001 |
| T-5 | Low | Expired sessions are never removed. | Delete on startup |

### 7.3 Project upkeep

- The offline conversion (server, tests, scripts and most new screens) is **not committed to git**. Commit it before starting fixes.
- Remove or archive the old Supabase SQL files, `.env.example`, `QUICK_FIX_STATUS.txt`, outdated documents in `docs/`, and the stray `servers` block in `package.json`.
- The `supabase` object is now a local API client. Rename it to avoid confusion.

---

## 8. Recommended order of work

| Phase | Work | Items |
| --- | --- | --- |
| 0 | Commit current work; add numbered migrations | 6.5, 7.3 |
| 1 | Event blockers and ranking correctness, each with a test | J-1, J-2, C-1 to C-4, R-1 to R-4, O-1, O-2 |
| 2 | Staff accounts and hash-chained audit log, so later features log from the start | Section 6 |
| 3 | Judge PIN sign-in, delete and archive, filters, assignment matrix | Section 4 |
| 4 | Contestant import and optional photos | Section 3 |
| 5 | Competition editor redesign | Section 2 |
| 6 | Merge Results pages, performance and cleanup | Sections 5 and 7 |

## 9. Decisions needed before coding

1. **Criterion weighting:** equal weight (current) or weighted by maximum points?
2. **Overall ranking:** sum of rounds (current), weighted rounds, or final round only?
3. **Advancement:** should eliminated contestants disappear from judge screens in later rounds?
4. **Ties:** shared rank, or which tie-break rule?
5. **Judge leaving mid-round:** keep or exclude their partial scores?
6. **PIN verification:** PIN only, or PIN plus admin approval of each new device (recommended)?
7. **Staff accounts:** who needs an individual admin or staff sign-in?
