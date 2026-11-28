# Milestones

Running log of completed increments, with the files each one touched.

## 2026-11-28 — Frontend high-impact hardening

Closes the high-impact findings from the frontend review.

### Behaviour

- **Payout pending is no longer a dead end.** The UI recognises `PayoutPending`, explains it, and offers the permissionless `retry_payout` for the current round. Expired pending rounds offer `cancel_expired`. Non-members are allowed to sign these two actions.
- **Token metadata is read from `/api/config`** instead of hardcoding `USDC` and 7 decimals, and amounts are formatted from base-unit strings with `BigInt` (`lib/format.ts`). Sub-cent balances show `<0.01`.
- **Landing demo is internally consistent:** each round shows a collected amount that matches the confirmed members (150 / 100 / 50 of 150 USDC).
- **Mobile navigation:** below 560 px the hidden sidebar is replaced by a fixed bottom tab bar with Overview, My circles, Activity, and Website.
- **Dialogs trap focus**, focus the first control, restore focus on close, and are labelled with `aria-describedby`.
- **Errors are visually and semantically distinct:** error toasts use `role="alert"` and an alert icon; success uses `role="status"` and a check.
- **First paint no longer reads "$0.00 of $1.00";** the ring shows a loading state until circle state arrives. The greeting now depends on the time of day.
- **Polling pauses on hidden tabs** (15 s circle refresh, 5 s extension account check) and refreshes on visibility change.
- **Skip links, `aria-current` navigation, timezone-labelled deadlines**, and reduced-motion support.
- **App-level `error.tsx` and `not-found.tsx`** replace raw framework fallbacks.
- **Security headers** and `poweredByHeader: false` in `next.config.ts`; metadata, icons, Open Graph, and Twitter card in `layout.tsx`.

### Files

| File | Change |
| --- | --- |
| `app/page.tsx` | Payout-pending/retry action, token-aware amounts, mobile nav, focus trap, toast tones, skip links, focus handoff, locale-safe deadline, consistent demo |
| `app/globals.css` | Mobile bottom nav, error toast, skip link, modal note, fallback screen, responsive member grid, button-brand reset |
| `app/layout.tsx` | Richer metadata, icons, Open Graph/Twitter, theme colour, metadataBase |
| `app/error.tsx` | New app-level error boundary |
| `app/not-found.tsx` | New 404 screen |
| `next.config.ts` | New security headers and `poweredByHeader: false` |
| `lib/format.ts` | New exact base-unit formatter and scaler |
| `lib/wallet/client.ts` | `TokenInfo`/`fetchToken`; `retry_payout` argument validation (on top of the concurrent multi-circle rewrite) |
| `lib/wallet/use-wallet.ts` | Token metadata state, visibility-aware polling |
| `tests/format.test.ts` | New formatter tests |
| `tests/stellar.test.ts` | `retry_payout` parsing/building and `PayoutPending` normalisation |
| `tests/wallet.test.ts` | `retry_payout` prepared-transaction validation |
| `docs/FRONTEND_HANDOFF.md` | Display, payout-pending, accessibility and hardening notes |

### Verification

`npm test` (29 passing), `npm run typecheck`, `npm run build`.

## Contract payout safety — 28 November 2026

Final contributions now remain recorded when token restrictions prevent the payout. `PayoutPending` supports a permissionless round-bound retry and a fresh grace period. Expiry refunds all received contributions and deposits without incorrectly flagging or penalizing the last payer. Daily maintenance can extend both code and instance TTL; rounds support up to 31 days.

Validation: 29 Rust tests, strict Clippy and release Wasm build passed. Published code hash: `8ac83f69b9b08edc9ca962f1f5f970e4690e4cdcbe1b53794980542a455d56c7`. A corrected demo instance was deployed and read back successfully; the old deployment record is retained for legacy settlement.

## Circle creation, recovery and operations — 28 November 2026

Implemented the remaining audit items in sequence:

1. Circle creation deploys immutable wallet-address membership, payout order, deposit and penalty terms. Metadata is committed into the signed deployment salt; registration requires its exact successful receipt. Invitations open a selected circle, and My circles uses the persistent registry.
2. Public transaction recovery records persist before broadcasting. Rechecks survive refreshes and account changes. RPC/Horizon receipts establish success or failure; expiry requires confirmed ledger-time and sequence evidence. Pending creation registration can also be recovered by the worker.
3. Preparation reports distinct membership, duplicate-payment, stale-round, expiry, trustline, frozen-wallet and insufficient-token errors. Streaming request limits and API throttling protect RPC calls; stale circle readings disable payment controls.
4. SQLite stores immutable metadata, creation intents, deduplicated events, cursors, keeper leases and maintenance timestamps. The separate CLI worker retries payouts, settles expiry, renews TTL, restores archived storage and indexes events. Retention gaps are disclosed. Deployment/worker hosting instructions are in `OPERATIONS.md`.

Validation: 39 TypeScript tests and the production Next.js build passed. A live testnet deployment succeeded at ledger 5970752, registration recovery succeeded, and the keeper completed TTL maintenance without errors. Live API checks returned actionable insufficient-USDC and wrong-status responses. Manual Varial approval, funded three-person browser testing and an always-on worker host remain external deployment checks. The frontend accessibility and display improvements above were preserved during integration.

## Shared branch integration — 28 November 2026

Merged the published logo update from `origin/main`, retaining its public asset and favicon alongside the new accessible brand navigation and application metadata. Resolved the overlapping page, layout and stylesheet changes and verified the merged production build.

## Create-circle dialog polish — 28 November 2026

Widened the dialog, aligned all form controls, styled wallet-address entry, grouped the three amounts, and added responsive spacing, a clear pot preview, collapsible fee details and consistent Cancel/Create actions. Deployment validation and signing are preserved. TypeScript validation passed.

## Functional browser repair — 28 November 2026

Reproduced four failures in a real headless Edge browser before changing behavior: invitation URLs opened the landing page, disconnected creators could not connect from their draft, an unavailable selected circle prevented loading the circle list, and viewing the current circle cleared its state without triggering a reload. Fixed each path and added back/forward selection, independent state/list/activity refreshes, persistent read errors with retry, and an explicit empty state for wallets without circles.

Creation now retains the draft during wallet connection, adds the first connected address, disables draft edits/dismissal during submission, and distinguishes preparing/signing/confirmation. Pending receipts have a recovery button instead of silently blocking creation. Wallet requests have bounded timeouts, API failures have readable messages, and expiry recovery uses confirmed RPC time rather than waiting for Horizon to index the latest ledger. Activity is scoped to the connected wallet and selected circle, with unresolved attempts retained. Clipboard denial exposes a selectable invitation URL. Fixed the modal grid's intrinsic width overflowing mobile screens and locked background scrolling while dialogs are open.

Verification: **41 unit tests, 19 browser scenarios, typecheck and the production build pass**. Browser scenarios exercise the installed Varial SDK bridge with a simulated wallet and chain: deployment, join, contribution, claim, payout retry, expiry refunds, rejection, wrong network, insufficient balance, receipt recovery, navigation and mobile layout. No real private keys or funds are used by this suite. A live testnet worker dry run completed without errors or chain writes. Actual extension approval, funded USDC transfers and continuous worker hosting remain separate operational checks.

## Local workspace UI refinement — 28 November 2026

Refined the existing dark/gold workspace: clearer page hierarchy and descriptions, consistent card radii and spacing, icon-labelled statistics, state-appropriate badge colors, aligned circle-list actions, and readable deposit/penalty details. Activity now uses plain-language event and receipt labels, colored confirmation/error states, styled status-check controls and structured empty states. Added mobile-specific list layouts, consistent focus/hover feedback and wallet-dialog address wrapping.

Added desktop/mobile checks across Overview, My circles and Activity, including horizontal-overflow assertions and review screenshots. Changes are intentionally kept local for review, without a push.

Verification: production build and all 21 browser scenarios passed. Reviewed 390px mobile and 1440px desktop screenshots; tightened the savings diagram's SVG styles so member-status icons retain their intended size.

## Local motion design foundation — 28 November 2026

Published the verified UI refinement as `64e9ce4` before starting this separate local iteration. Added shared motion timing/easing in `app/motion.css`, restrained tab/card entrances, dialog/backdrop/toast entrances and contribution-ring interpolation. Added an explicit reduced-motion mode without animations or hover movement. `MOTION.md` documents the design rules and first-iteration scope. Motion changes are intentionally uncommitted and unpushed.

Validation: production build, typecheck and six targeted browser scenarios passed, covering creation interactions, desktop/mobile layouts and both reduced-motion preferences.

## Vercel registry storage repair — 28 November 2026

Removed the deployment failure path that attempted to create `.data/ajonova.sqlite` on Vercel's read-only filesystem, including during the API rate-limit check. Added a hosted Turso/libSQL backend with asynchronous calls, atomic event batches, shared counters and renewable keeper leases. Vercel without database configuration now serves the bundled public deployment records read-only and blocks new-circle creation before preparation/signing. Configuration endpoints expose storage capabilities and unknown API errors log only diagnostic names/codes. Pinned Node 24 and documented server-only configuration and local-data migration in `OPERATIONS.md`.

Validation: 46 production regression tests (50 including local demo tests) and production build passed. Three production API/browser scenarios passed with read-only storage, covering circle listing, configuration, history and safe creation failure; four existing local browser flows also passed. Remote SQL tests cover independent-client persistence, event pagination, leases and concurrent limits. The keeper dry run passed without writes after handling event-retention window races. A hosted database must still be provisioned and connected to enable durable creation/history on Vercel. This deployment fix is kept separate from the unpushed demo work.

