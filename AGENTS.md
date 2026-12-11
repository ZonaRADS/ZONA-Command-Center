# AGENTS.md — rules for AI agents and contributors

Read `PROJECT-STATE.md` first. It is the source of truth for status, blockers and next steps.

## Non-negotiables

1. **Never spend money.** No paid plans, trials that convert, or usage billing. Stay inside Cloudflare free limits
   (see ARCHITECTURE.md). If a feature needs a paid service, record it as a blocker instead.
2. **Never fabricate data or results.** Real mode starts empty. Demo data lives only in `src/data/demo.ts`,
   is labelled fictional, and is never persisted or synced. Do not claim tests pass unless you ran them.
3. **Secrets stay server-side.** Never commit credentials, `.dev.vars`, backups or real personal data.
   Never expose integration keys to the browser.
4. **Security posture must not regress.** Keep: passkey-only auth, fail-closed `/api/*`, CSRF header + origin check,
   no CORS, strict CSP (no inline scripts, no `data:` fonts/scripts), no `eval`/`Function`/`innerHTML` with user data,
   dev bypass limited to development + localhost.
5. **Money is integer minor units.** Transfers are never income or expense.
6. **Label uncertainty.** Sampled Roblox peaks, estimates (paychecks, DevEx, forecasts) and unverified integrations
   must say so in the UI.
7. **Skills are never auto-mastered.** Mastery requires explicit user confirmation with evidence.

## Workflow

```bash
npm ci
npm run typecheck && npm run lint && npm test   # must pass before every commit
npm run test:e2e                                # before releases / UI-wide changes
```

- Put business logic in `src/domain` as pure functions with unit tests in `tests/unit`.
- Worker changes need tests in `tests/worker` (they run against a real local D1 via `getPlatformProxy`).
- Worker code must use **relative imports** (wrangler's bundler does not resolve the `@shared` alias).
- New synced collections: add to `COLLECTIONS` in `shared/protocol.ts` and a type in `src/data/types.ts`. No migration needed.
- Schema changes to D1: add a new numbered file in `migrations/`; never edit applied migrations.
- Update `PROJECT-STATE.md` and `CHANGELOG.md` with what changed and what was verified.
- Commit messages: conventional style (`feat:`, `fix:`, `test:`, `docs:`, `perf:`).
