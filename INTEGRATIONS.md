# Integrations

All integrations are optional, free, and run **server-side** in the Worker. Keys are Worker secrets and
are never sent to the browser. Each integration reports its status in Settings → Integrations.

| Integration | Data | Setup | Verification status |
|---|---|---|---|
| Roblox public stats | Playing now, visits, favorites, up/down votes, icons for any public game | None | **Not live-verified** from the build environment (its network blocked Roblox hosts). Endpoints and response parsing follow the public API shape; confirm after deploying by adding a game. |
| Roblox Open Cloud analytics | Official analytics for games **you own** | `ROBLOX_OPEN_CLOUD_KEY` with scope `universe.analytics:read` for the universe | **Not live-verified.** Results are saved as "recorded metrics" and labelled unverified until confirmed. |
| GitHub | Recent commits, open pull requests, latest Actions run and latest release for listed repos | `GITHUB_TOKEN` (fine-grained, read-only: Contents, Metadata, Pull requests, Actions) and `GITHUB_REPOS=owner/repo,…` | Not live-verified (no token in the build environment). |
| CoinGecko | Crypto prices for holdings with price source "CoinGecko" | Optional `COINGECKO_DEMO_KEY` | Not live-verified. Prices are labelled with source and time. |
| Live crypto prices | Streaming ticker for watchlist coins in the dashboard **Live prices** widget | None (public feeds) | Browser connects directly to Coinbase Advanced Trade (`wss://advanced-trade-ws.coinbase.com`, `ticker` + `heartbeats`), falling back to Kraken v2 (`wss://ws.kraken.com/v2`). Message parsing unit-tested against the documented shapes and E2E-tested against a mock socket; **not live-verified** (build network blocks exchanges). The exchange sees the device's IP address. |
| Stock quotes | Polled quotes (every 20 s while visible, up to 8 symbols) for the Live prices widget | `FINNHUB_API_KEY` (free key from finnhub.io); key stays in the Worker | **Not live-verified.** Free-tier quotes may be delayed and are rate-limited by Finnhub; they are not a real-time feed. |
| Calendar (ICS) | Import/export `.ics` files | None | Unit-tested round trip. |
| Bank data | CSV import with column mapping, duplicate detection and payee learning | None | Unit-tested. There is **no** automatic bank sync. |

## Roblox collector

- Runs on a Cron Trigger every 5 minutes (free plan: 5 cron triggers per account; ZONA uses 1).
- Up to 50 tracked games, batched into a handful of requests per run.
- Retries with backoff; per-game backoff up to 6 hours after repeated failures.
- The effective interval scales up automatically to keep the collector inside a 40,000 row-writes/day
  budget (free plan limit is 100,000/day).
- Retention: raw samples 14 days, hourly aggregates 120 days, daily aggregates indefinitely.
- **Peaks are sampled.** "Peak" means the highest value ZONA *observed* at its sampling interval. It is not
  Roblox's exact recorded peak; a short spike between samples can be missed. The UI labels this.

Endpoints used (public, no authentication):

- `https://apis.roblox.com/universes/v1/places/{placeId}/universe` — resolve a place to its universe
- `https://games.roblox.com/v1/games?universeIds=…` — playing, visits, favorites
- `https://games.roblox.com/v1/games/votes?universeIds=…` — up/down votes
- `https://thumbnails.roblox.com/v1/games/icons?universeIds=…` — icons
- `https://apis.roblox.com/analytics-query-api/v1/universes/{id}/metrics` — Open Cloud (key required)

## DevEx estimates

DevEx values use the rate configured in Settings (default **$0.0038 per earned Robux**, the rate Roblox
announced for Robux earned from 5 Sept 2025; the 18+ rate option is $0.0054). Minimum cash-out shown is
30,000 Robux. Always check Roblox's current DevEx terms; ZONA shows these as estimates.
