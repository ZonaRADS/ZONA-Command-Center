# PROJECT-STATE

Single source of truth for where ZONA stands. Update this file at the end of every work session.

Last updated: 2026-12-12 (visual redesign: futuristic dark theme with light-pink accents).

## 1. Status in one paragraph

The full application (front end, Worker API, D1 schema, sync engine, all modules in the directive) is built, type-checks, lints clean, and passes 76 unit/integration tests and 20 Playwright tests. It is deployed to Cloudflare (free plan) from the private GitHub repo, and zona has enrolled a passkey. Roblox, GitHub and CoinGecko integrations are implemented against documented endpoints but were **not** called live (the build container's network blocks those hosts).

## 2. Classification legend

| Label | Meaning |
|---|---|
| Verified | Exercised by automated tests or manual checks in this environment |
| Built, partly verified | Implemented; core logic unit-tested; UI exercised in demo E2E only |
| Built, unverified | Implemented; depends on an external service that could not be reached |
| Not built | Not implemented |

## 3. Feature matrix

| Area | Status | Notes |
|---|---|---|
| Local-first data store (IndexedDB, outbox, tombstones) | Verified | Persistence across reload tested in E2E |
| Cross-device sync via Worker + D1 | Verified (local) | Two browser contexts synced a task through `wrangler dev` + local D1. Not run against production Cloudflare |
| Conflict detection / conflict center | Verified (local) | Two-device offline edit → conflict dialog → chosen version wins on both devices (E2E) |
| Passkey owner-only auth, setup token, link codes | Built, partly verified | Gating and fail-closed tested in Worker suite. A real WebAuthn ceremony was **not** performed (needs a real authenticator) |
| Security headers, CSP, CSRF, no CORS, no-store | Verified | Worker tests + E2E header check |
| Demo mode isolated from real data | Verified | Separate IndexedDB; E2E confirms real mode stays empty |
| Dashboard, widgets, presets, present mode | Built, partly verified | Renders with demo data at 6 viewports |
| Finance: accounts, transactions, budgets, categories, recurring, CSV import | Built, partly verified | Money math, transfers excluded from income/expense, CSV parsing/injection defence unit-tested |
| Net worth, snapshots, calculators | Built, partly verified | Calculators unit-tested |
| Investments (manual + optional CoinGecko price) | Built; price fetch unverified | |
| Business / sales (manual entries, clearly labelled) | Built, partly verified | |
| Roblox public stats collector (cron, sampled peaks, retention) | Built, unverified | Endpoints not reachable from build container |
| Roblox Open Cloud (optional key) | Built, unverified | Response parsing never seen against a live response |
| Dev projects + GitHub (optional token) | Built; GitHub calls unverified | |
| Tasks, calendar, notes (safe Markdown) | Built, partly verified | Markdown sanitisation unit-tested |
| Goals (pace), habits (streaks/heatmap), focus timer | Built, partly verified | Pace/period logic unit-tested |
| AI ops: tools spend, prompt library with versions, sessions, handoff generator | Built, partly verified | |
| Career: employers, shifts, paychecks, pay-period estimate, applications | Built, partly verified | Paychecks are not auto-posted to Finance (avoids double counting) |
| Learning: courses, study log, skills (mastery only with evidence + confirm), certifications | Built, partly verified | |
| Life: inventory, documents (no sensitive data), wellness, contacts, lists, maintenance | Built, partly verified | |
| Custom tracking engine (fields, formulas, targets, charts, CSV export) | Built, partly verified | Restricted expression evaluator unit-tested; no `eval` |
| Insights engine + weekly/monthly reviews | Built, partly verified | Deterministic rules, no AI |
| Notification center (in-app) | Built, partly verified | No push notifications (Web Push not implemented) |
| Backups / restore, optional AES-256-GCM passphrase | Verified (local) | Unit round-trip + E2E: encrypted export, wrong passphrase rejected, replace-restore, persistence |
| PWA manifest, service worker, install | Built, partly verified | SW never caches `/api/*`. Install not tested on a physical device |
| Windows deploy script `scripts/deploy.ps1` | Built, unverified | No Windows/PowerShell in build container |
| Automatic bank sync | Not built (by design) | No free, compliant option; CSV import instead |
| Web Push notifications | Not built | |
| End-to-end encryption of synced data | Not built | Data is protected by TLS + auth, not E2E encrypted. See SECURITY.md |

## 4. Verification results

Visual redesign, 2026-12-12 (commit on `main` after d75a2a5): `npm run check` passes (typecheck, lint 0 problems,
8 files / 105 Vitest tests, build). Playwright: 17/17 passed (static-desktop 9, static-iphone 5, cloud 3),
including axe-core WCAG 2.2 A/AA on all 20 pages in dark and light, desktop and iPhone emulation (0 violations),
plus the 6-viewport screenshot run. Not done: physical iPhone check, Lighthouse re-run, live-site visual check
(the build container cannot reach workers.dev).

### Earlier results (2026-12-11)

| Check | Result |
|---|---|
| `npm run typecheck` (5 tsconfigs) | Pass |
| `npm run lint` | 0 problems |
| `npm test` (Vitest) | 6 files, 76 tests passed |
| `npx playwright test` | 20 passed: static-desktop 6 (incl. encrypted backup restore, axe audit dark + light), static-iphone 5 (incl. axe audit) (Chromium iPhone 15 Pro **emulation**), cloud 3 (cross-device sync, conflict resolution, headers; real Worker + local D1, dev bypass), screenshots 6 |
| `wrangler deploy --dry-run` | Bundles: 768 KiB / 145 KiB gzip |
| Lighthouse 12.8.2, local preview, first-run screen, mobile | Perf 97, A11y 100, Best practices 100, LCP 2.3 s, CLS 0, TBT 0 |
| Lighthouse, desktop | 100 / 100 / 100, LCP 0.6 s |
| `npm audit` (all and `--omit=dev`) | 0 vulnerabilities |
| Secret scan of repo and `dist/` | No secrets; only secret *names* in help text |
| axe-core 4.x WCAG 2.2 A/AA, 20 pages × dark/light × desktop/iPhone emulation | 0 violations (automated checks only; not a full manual audit) |

Not measured: Lighthouse on the signed-in dashboard, INP on real interaction, production edge latency, physical iPhone, Windows Edge install.

## 5. Deployment status (2026-12-11 14:53 UTC)

- **Live:** https://zona.zonarads.workers.dev, deployed by Cloudflare Workers Builds on every push to `main` of github.com/ZonaRADS/zona-command-center (check run "Workers Builds: zona"). Build of 8600105 succeeded.
- D1 `zona` migrated. Secrets set: APP_ORIGIN, RP_ID, SETUP_TOKEN, GITHUB_REPOS, GITHUB_TOKEN.
- zona enrolled the first passkey (~14:40 UTC); the setup token is now spent (`setupRequired: false`).
- Checked live (body-only fetch from another session): `/api/auth/session` unauthenticated → `{"authenticated":false}`; `/api/sync/pull` and `/api/sync/stats` unauthenticated → 4xx; `/api/health` ok; `/` serves the app. Not checked live: response headers (CSP etc.) and POST rejections; these are covered by the Worker test suite.
- Remaining for zona: link iPhone (Settings → Security → Link another device), optional Roblox Open Cloud key.

## 6. Known issues / risks

- Roblox public endpoints may have changed; first deployed run should be checked in Roblox → Data collection.
- `deploy.ps1` is untested; manual steps in INSTALLATION.md are the fallback.
- Single-owner design: no multi-user support, by intent.
- IndexedDB on device is not encrypted at rest (relies on OS device encryption).
- Cloud E2E tests (two browser contexts + local Worker) are slightly flaky: 2 failures in 42 repeated runs on 2026-12-11 (cause not captured; rerun passed). Investigate with `npx playwright test --project=cloud --repeat-each 5`.
- Visual effects budget: an animated, masked full-screen grid made the app slow enough in headless Chromium to
  flake the reload-persistence E2E (3/6). The grid is now static; only transform/opacity animations remain.
  Keep new ambient effects compositor-only and re-run `--repeat-each 6` on static.spec.ts after adding any.
- Repo keeps only 1440×900 and 390×844 screenshots; others regenerate with `npx playwright test --project=screenshots`.

## 7. Next recommended work (priority order)

1. Link the iPhone and confirm sign-in and sync on a physical device.
2. Live-verify Roblox collector and fix parsing against real responses.
3. Run Lighthouse against the deployed dashboard; record INP.
4. Web Push for alerts (free, VAPID) if wanted.

## 8. Continuation prompt

Paste this into a new Claude Code session with the repository attached:

> You are continuing ZONA Personal Command Center. Read AGENTS.md, then PROJECT-STATE.md, ARCHITECTURE.md and SECURITY.md before changing anything. Run `npm ci && npm run check` and `npx playwright test` to confirm the baseline (expect 105 unit/worker tests and 23 E2E tests passing). Respect the constraints: $0 budget, no paid services or trials, no secrets in the repo, real mode starts empty, demo mode stays isolated, never claim unverified results. Work through "Next recommended work" in PROJECT-STATE.md in order, commit in small checkpoints, and update PROJECT-STATE.md and CHANGELOG.md at the end.
