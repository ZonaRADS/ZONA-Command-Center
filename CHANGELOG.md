# Changelog

## Unreleased

### Changed — visual redesign (2026-12-12)
- New futuristic look: near-black plum canvas with light-pink (`#ff9fd2`) accents and lavender/cyan
  highlights; light theme re-tinted to deep pink. All colours still come from the `--z-*` tokens.
- Glass panels with a holographic gradient edge and a mouse-following spotlight (fine pointers only).
- Ambient backdrop behind every screen: drifting pink/violet aurora, a masked grid, faint twinkles and
  grain (`src/app/Backdrop.tsx`). Still (not animated) on phones and touch devices to save battery.
- Space Grotesk (self-hosted, OFL) for headings and KPI numbers; mono uppercase eyebrows; gradient titles.
- Motion: route transitions, staggered panel entrances, KPI count-up, chart line draw-in and bar growth,
  donut spin-in, progress-bar fill, gliding sidebar indicator, glowing mobile tab indicator, checkbox pop,
  button sheen. Everything is disabled by the OS reduced-motion setting and by Settings → reduce motion.
- Neon-styled charts (glow filter, gradient bars), command palette, menus, dialogs, toasts and quick add.
- New pink app icons and favicon (regenerated with `scripts/gen-icons.mjs`); theme colour `#06050a`.

### Fixed
- Record edit dialogs now load the record before the first keystroke can arrive (`useLayoutEffect`);
  a very fast first input could previously drop fields. Found by the two-device conflict E2E test.

### Added
- Finance → Import: "Possible transfers between your accounts" pairs money leaving one account with the same amount arriving in another within 3 days; one click combines them into a transfer (no longer counted as spending and income), or dismiss with "Not a transfer".
- Finance overview: "Where the money went" (top merchants, refunds netted) and largest purchases.
- Investments: crypto holdings stream live prices (Coinbase feed) while the page is open, with
  "Save live prices" to store them for portfolio value and net worth.
- Finance → Categories: auto-categorize rules ("payee contains … → category"), used by CSV import
  and applicable to existing uncategorized transactions (direction-aware, with confirmation).
- Daily briefing: quick actions (add transaction, task, note; start focus).
- Dashboard **Live prices** widget: crypto streams on every trade from Coinbase's public WebSocket
  (Kraken fallback, auto-reconnect, paused while hidden); stocks polled every 20 s through the Worker
  with an optional free `FINNHUB_API_KEY`. Watchlist of up to 8 symbols, synced in settings.
- Finance → Import: Capital One bank and card CSV layouts are detected automatically; direction can come
  from a Debit/Credit type column, separate Debit/Credit columns, or the amount sign, with a Reverse-all switch.
- Finance → Import → Recent imports: swap money in/out or undo a whole import (with confirmation).
  Imports made before this version are grouped by import time.
- Card statements: payments become transfers from the paying account; credits are refunds, never income.
- E2E: encrypted backup round-trip (wrong passphrase rejected, replace-restore, persistence after reload).
- E2E: concurrent edits on two devices raise a conflict; the chosen version wins on both devices.
- Production D1 database id in `wrangler.jsonc`.
- E2E: axe-core WCAG 2.2 A/AA audit of all 20 pages in dark and light themes, desktop and iPhone emulation.

### Fixed
- Account balances counted transactions dated before the account's opening-balance date on top of
  the opening balance (double counting older imported rows). They now only appear in history.
- Reconcile compared the statement with today's balance instead of the balance on the statement date;
  it now shows how the balance is built (opening balance, money in, money out).
- Import: a running Balance column (Capital One) can set the account balance to the statement's
  closing balance, recorded as a visible adjustment that Undo import also removes.
- CSV import marked every row as income when the bank exports unsigned amounts with a separate
  Debit/Credit column (Capital One checking). Reported by zona.
- Accessibility: form labels, hints and errors were not programmatically linked to their inputs; every
  control inside a `Field` is now named by its label (`aria-labelledby`) and described by its hint/error.
- Contrast: secondary ("faint") text and light-theme status colours raised to at least 4.5:1; text on
  accent uses a theme token (white in light theme); calendar chips blend user colours toward the text colour.
- Unnamed progress bars, an ARIA attribute on a plain element, label/visible-text mismatches, keyboard
  access to scrollable tables, habit heatmap cells enlarged to meet the 24 px target size.

## 0.1.0 — 2026-12-11 (initial build, not yet deployed)

### Added
- Foundation: Cloudflare Worker + D1 backend, passkey owner auth, local-first sync with outbox, conflicts, tombstones.
- PWA: manifest, icons, service worker (never caches `/api/`), update prompt, Windows/iPhone install support.
- Dashboard with presets, customization (drag, resize, pin), presentation mode, privacy mode.
- Finance, net worth + calculators, investments, business, Roblox studio + collector, projects, AI operations,
  tasks, calendar, notes, goals, habits, focus timer, career, learning, life, custom tracking engine,
  insights and periodic reviews, notification center, settings, backups/restore, CSV export, demo mode.
- Tests: 76 unit + Worker integration tests, 14 Playwright browser tests, demo screenshots at 6 viewports.
- Docs and a Windows deployment script.

### Security
- Passkey registration options now require the setup token, a valid link code or a session.
- The setup token only enrols the first passkey.

### Fixed (found by the test suites before release)
- Worker used a TypeScript path alias that wrangler could not bundle; deployment would have failed.
- CSP blocked fonts that Vite inlined as `data:` URIs; asset inlining disabled.
- An edit made immediately before a reload or close could be lost; IndexedDB writes now commit immediately and flush on `pagehide`.
