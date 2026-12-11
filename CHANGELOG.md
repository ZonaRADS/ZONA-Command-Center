# Changelog

## Unreleased

### Added
- E2E: encrypted backup round-trip (wrong passphrase rejected, replace-restore, persistence after reload).
- E2E: concurrent edits on two devices raise a conflict; the chosen version wins on both devices.
- Production D1 database id in `wrangler.jsonc`.

### Fixed
- Accessibility: form labels, hints and errors were not programmatically linked to their inputs; every
  control inside a `Field` is now named by its label (`aria-labelledby`) and described by its hint/error.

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
