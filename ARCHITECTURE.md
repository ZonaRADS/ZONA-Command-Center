# Architecture

ZONA is a **modular monolith**: one repository, one deployable Worker that serves both the PWA and the API.

```
 Windows (Edge PWA)        iPhone (Home Screen web app)
        │                          │
        └──── HTTPS (same origin) ─┘
                     │
        ┌────────────▼─────────────┐
        │ Cloudflare Worker (free) │   worker/
        │  • Static Assets: PWA    │── dist/ (built by Vite)
        │  • /api/auth  passkeys   │
        │  • /api/sync  push/pull  │
        │  • /api/roblox collector │◄── Cron Trigger */5
        │  • /api/github, /prices  │──► GitHub, CoinGecko, Roblox (server-side keys)
        └────────────┬─────────────┘
                     │
              ┌──────▼──────┐
              │ D1 (SQLite) │  migrations/0001_init.sql
              └─────────────┘
```

## Repository layout

| Path | Purpose |
|---|---|
| `src/app` | Shell, router, session/boot state machine, command palette, quick add, notification and conflict centers |
| `src/components` | UI primitives, overlays (native `<dialog>`), forms, SVG charts, generic CRUD (`CollectionView`, `RecordDialog`), safe Markdown |
| `src/data` | Local-first `RecordStore`, IndexedDB adapter, sync engine, API client, settings, demo seed |
| `src/domain` | Pure, unit-tested business logic: money, finance, wealth, business, investments, Roblox, work (habits, goals, pay), expressions, trackers, backups, ICS, insights, reviews, handoffs |
| `src/modules/*` | One folder per department (finance, wealth, business, roblox, projects, productivity, ai, career, learning, life, trackers, insights, settings, dashboard) |
| `worker/` | Worker entry (`index.ts`), auth, sync, Roblox collector, integrations, HTTP helpers |
| `shared/protocol.ts` | Types and limits shared by client and Worker (collections, sync ops, limits) |
| `tests/unit`, `tests/worker`, `tests/e2e` | Vitest unit tests, Worker integration tests against local D1, Playwright browser tests |

## Key decisions

1. **Local-first store with an outbox.** All reads come from memory (backed by IndexedDB). Writes apply
   instantly, queue an op in the outbox, and the sync engine pushes in batches of ≤50. The app works offline
   and on a static host (local-only mode).
2. **Generic records table.** The server stores every collection in one `records` table (`id, collection,
   data JSON, version, updated_at, deleted, seq`). New features rarely need migrations; validation happens
   at the edge (allow-listed collections, id pattern, size caps).
3. **Optimistic concurrency.** Each op carries `baseVersion`; a mismatch returns `conflict` with the server
   copy, shown in the Conflict Center (keep mine / keep server). Ops are idempotent via `op_log`.
   Deletes are tombstones so they propagate. Pull uses a global `seq` cursor.
4. **Passkeys only, owner only.** No passwords or email. `@simplewebauthn/server` on the Worker.
5. **Integer minor units** for all money (`Minor` = cents). Transfers never count as income/expense.
6. **Deterministic insights.** Every insight and review line comes from a fixed rule over recorded data.
   No generative AI runs inside ZONA.
7. **Free-plan budgets are designed in**, not hoped for (see table below).
8. **No runtime chart or UI libraries.** Custom SVG charts and Tailwind v4 tokens keep the bundle small.

## Free-plan budgets (verified against Cloudflare docs, Dec 2026)

| Limit (Workers Free / D1 Free) | ZONA usage |
|---|---|
| 100,000 Worker requests/day | Sync pulls on focus/interval + 288 cron runs/day |
| 10 ms CPU per invocation | Collector batches games; sync pushes are single D1 batches |
| 50 subrequests per invocation | Collector uses ~6 per run |
| 5 cron triggers per account | 1 used (`*/5 * * * *`) |
| 100,000 D1 rows written/day | Collector capped at a 40,000/day budget; interval auto-scales |
| 5,000,000 D1 rows read/day | Pull pages of 500; indexed by `seq` |
| 500 MB per database | Retention: raw 14 d, hourly 120 d, daily forever |
| 100 bound parameters per query | ≤50 tracked games per batch query |

## Boot sequence

`boot()` → no saved mode → **Welcome** (choose real or demo).
Real: open IndexedDB (if offline copy enabled) → `GET /api/auth/session`:
- JSON + authenticated → start sync, **cloud** mode
- not authenticated → **Auth** screen (passkey sign-in / setup token / link code)
- static host (HTML or 404) → **local-only** mode
- network error → **offline** mode if this device was signed in before

Demo: in-memory store seeded with fictional data; never persisted, never synced.

## Bundles

- First-run JavaScript: ~89 KB gzip (`index`), app shell ~29 KB gzip loaded in parallel; each department is a lazy route chunk.
- Worker bundle: ~145 KB gzip (`wrangler deploy --dry-run`), well under the 3 MB free limit.
