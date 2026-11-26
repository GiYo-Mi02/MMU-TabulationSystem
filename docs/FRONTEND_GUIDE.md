# Frontend guide

The UI keeps the repository's crimson, silver, and teal identity. Cabinet Grotesk headings and Outfit body text are bundled locally; no font CDN is required. The MMU text treatment is a typographic identifier, not a replacement for an official institutional seal.

## Run and check

Use Node.js 24 LTS (or another version supported by the installed Vitest release). On Windows:

```powershell
npm.cmd install
npm.cmd run dev -- --host 127.0.0.1
npm.cmd run lint
npm.cmd test
npm.cmd run build
```

`npm.cmd run format` applies consistent formatting to source and tests. Vite was updated to 6.4 and Vitest to 5 to use compatible test tooling without the critical advisories in the initially evaluated older test runner.

## Component ownership

- `src/index.css` defines shared light/dark tokens, navigation, working layouts, and responsive behavior. `tailwind.config.js` exposes the same semantic tokens to existing controls.
- `src/components/ui` owns buttons, inputs, cards, native dialogs, branding, portraits, headings, status badges, and loading/error/empty states. Update these before adding page-specific variants.
- `AdminLayout` owns navigation and the single admin shell. `App` owns lazy route loading, the route error fallback, and the only toast renderer.
- `useJudgeWorkspace` owns judge data, in-page drafts, validation, save state, and assistance requests. `JudgePageNew` owns presentation and scoring interactions. It preserves separate drafts when switching contestants within the mounted page.
- `useStandings` loads paginated scores and round/category assignments once per mounted standings view. `AdminStandings` serves both live scoreboard and results/export routes. `PublicLeaderboard` serves audience and division ranking routes.
- `CompetitionForms` contains round/category form presentation, separate from editor data operations. `useConfirmation` is the shared confirmation dialog flow.
- `csv.js` quotes exported values and protects formula-like text. `Portrait` handles missing and failed images consistently.
- `usePageMotion` scopes GSAP animation cleanup and honors reduced motion. Movement is limited to entrances and portrait transitions. No scroll pinning or continuous movement interrupts scoring.

The unused `TestRankingPage` and `useRealtimeFlash` were removed. The old `/test-ranking` URL redirects to `/ranking` for compatibility.

## Important behaviors

The judge workspace now uses a `100dvh` grid with the save bar reserved at the bottom. Its default view exposes only Menu, Contestants, and Save scores. Secondary tools are rendered inside a labeled menu on demand. Criterion selection uses a single native select instead of scrolling tabs, and the contestant chooser uses a searchable responsive grid instead of a horizontal strip. The previous “scorecard at a glance” footer was removed. On very short screens, the working area can scroll while Save stays in place; long criteria lists and help content remain accessible in their own controls/dialogs.

- A score is marked saved only after Supabase acknowledges the write. A failed write retains entered scores on the mounted page. Zero is a valid explicit score; incomplete or out-of-range scorecards cannot be submitted.
- Score submission upserts the active scorecard instead of deleting every score for the contestant/judge. This relies on the existing unique `(contestant_id, judge_id, criterion_id)` constraint.
- Category edits retain existing criterion IDs. Removing criteria with recorded scores is blocked by a client check; ordinary edits no longer delete/recreate the entire rubric.
- All standings screens now pass both round and category assignments into the existing calculation. `scoring.js`'s formula is unchanged. The judge's weighted preview retains its pre-existing raw-total formula; the unequal-maxima rule difference documented in the offline plan still needs an event-rule decision.
- Standings errors preserve prior loaded data and flag the refresh failure. Public displays suppress results on a failed refresh or when visibility is off. “Server connected” indicates database reachability, not a guarantee about the realtime subscription or offline readiness.
- Destructive reset uses an explicit RESET confirmation. “Reset roster & scores” names the existing operation accurately: round/category definitions remain. A multi-table reset is still multiple backend requests and is not transactional.

## Verification and boundaries

Verified on 30 October 2026: all 35 regression checks pass. Checks include the minimal default buttons, native criterion selection, long criterion names, menu keyboard handling, retained drafts, privacy mode, local notes, and existing admin routes. Lint passes. Browser screenshots and viewport visual review remain unavailable because the computer-use native connection and browser host are disconnected; DOM tests do not verify physical layout.

The regression suite uses a local Supabase stub and jsdom, covering score-save failure, cross-round preservation, explicit zero, invalid links, locks, retained drafts, paginated scores, visibility, dialogs, CSV, and all ten main admin/display routes. It does not write to the live database. DOM checks do not establish tablet adapter support, native dialog behavior in every browser, final visual acceptance, or real network performance.

The current app still uses Supabase. The PostgreSQL/Ethernet conversion is the separate work described in `OFFLINE_POSTGRESQL_PLAN.md`. In-page drafts are not a durable offline outbox and do not survive closing/reloading the page. Client lock rechecks, removal checks, and visibility are not substitutes for server authorization or database transactions. No schema migrations, backend deployment, or live score edits were performed for the UI redesign.

Before event use, visually inspect light/dark mode on the actual laptops/tablets and rehearse with an isolated test event. Verify dialogs, long contestant names, image failures, keyboard navigation, score edits, lock/round changes, and projector readability.
