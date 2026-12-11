# Data model

## Server (D1)

| Table | Purpose |
|---|---|
| `records` | Every synced document. `id` (PK), `collection`, `data` (JSON, NULL when deleted), `version`, `updated_at`, `deleted`, `seq` (global change cursor), `device_id` |
| `op_log` | Results of applied ops by `op_id` for idempotent replays |
| `credentials` | Passkey public keys, counters, transports, device names |
| `sessions` | SHA-256 hashes of session tokens with expiry |
| `auth_challenges` | Short-lived WebAuthn challenges |
| `link_codes` | Hashed one-time device link codes (10 minutes) |
| `rate_limits` | Fixed-window counters per key |
| `roblox_games`, `roblox_obs`, `roblox_hourly`, `roblox_daily` | Collector configuration, raw samples, hourly and daily aggregates |
| `integration_status`, `kv` | Integration health and server settings |

## Client collections

Defined in `shared/protocol.ts` (`COLLECTIONS`) with TypeScript shapes in `src/data/types.ts`.

| Area | Collections |
|---|---|
| System | `settings`, `dashboards`, `alerts`, `notificationState` |
| Finance | `accounts`, `transactions`, `categories`, `budgets`, `recurring` |
| Wealth | `assets`, `netWorthSnapshots` |
| Business | `businesses`, `sales`, `bizExpenses`, `products`, `customers`, `invoices` |
| Roblox | `robloxGames`, `robloxFinance`, `robloxMetrics`, `campaigns` |
| Projects & productivity | `projects`, `milestones`, `tasks`, `releases`, `devLog`, `events`, `notes`, `goals`, `habits`, `habitLogs`, `timeEntries` |
| AI operations | `aiTools`, `prompts`, `aiSessions` |
| Investments | `holdings`, `investmentTx`, `watchlist` |
| Career & learning | `employers`, `shifts`, `paychecks`, `applications`, `courses`, `studySessions`, `skills`, `certifications` |
| Life | `documents`, `wellness`, `contacts`, `lists`, `maintenance` |
| Custom tracking | `trackers`, `trackerEntries` |

## Conventions

- **Money** is an integer number of minor units (`Minor`, cents for USD). Never floats.
- **Dates** are `YYYY-MM-DD` strings in the owner's time zone (Settings → General). Timestamps are epoch ms.
- **Transactions**: `amount` is always positive; direction comes from `kind` (`income`, `expense`, `refund`,
  `transfer`, `adjustment` — adjustment may be negative). Transfers move money between your own accounts and are
  excluded from income and spending. Liability balances are positive amounts owed.
- **Investments** use average-cost accounting.
- **Custom trackers** store `values` keyed by field key. Currency fields are stored in minor units but exposed in
  dollars inside formulas. Formulas are evaluated by `src/domain/expr.ts` (arithmetic + whitelisted functions only).
- **Skills** are only `mastered` after an explicit confirmation with recorded evidence; lowering the level or
  removing evidence withdraws it.
- **Habit logs** use deterministic ids (`hl-{habitId}-{date}`) so the same check from two devices merges.

## Backup format

`zona-backup` version 1 (`src/domain/backup.ts`): `{ format, version, exportedAt, app: { name, schema },
collections: { [name]: [{ id, data }] }, server?: { roblox } }`. Optional encryption wraps it as
`zona-backup-encrypted` (AES-256-GCM, PBKDF2-SHA-256 310k). Restores are validated first and can **merge**
(add/update) or **replace** (also removes local records not in the backup, requires typing REPLACE).
