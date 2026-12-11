# Security

ZONA holds personal financial and business data for one owner. This document states what is protected,
how, and what is **not** protected. Nothing here claims more than the code does.

## Threat model (summary)

| Threat | Mitigation |
|---|---|
| Someone on the internet reads or changes your data | Every `/api/*` route except `/api/health` and the passkey handshake requires an owner session. Unauthenticated requests get `401` (fail closed). Verified by `tests/worker/api.test.ts`. |
| Password phishing / reuse | There are no passwords. Sign-in is WebAuthn passkeys only (Windows Hello, Face ID, Touch ID, security keys), bound to your domain (`RP_ID`). User verification is required. |
| Attacker enrols their own passkey | Enrolment requires one of: the `SETUP_TOKEN` (only while **no** passkey exists), a one-time 10-minute link code minted by a signed-in device, or an existing session. Rate-limited per IP. Verified by tests. |
| Stolen session cookie | `__Host-` cookie, `Secure`, `HttpOnly`, `SameSite=Strict`, 30-day sliding expiry. Only a SHA-256 hash of the token is stored server-side. "Sign out everywhere" revokes all sessions. |
| Cross-site request forgery | State-changing requests require the `x-zona-request: 1` header and a same-origin `Origin`. No CORS is offered; pre-flights are refused. Verified by tests. |
| Cross-site scripting | Strict CSP (`script-src 'self'`, no inline scripts, `object-src 'none'`, `frame-ancestors 'none'`). Notes use a custom Markdown renderer that builds React elements — no `innerHTML`; only `http(s)`/`mailto` links. Tracker formulas use a restricted arithmetic parser — never `eval`/`Function`. Verified by unit tests. `connect-src` allows only `'self'` plus two public market-data WebSockets (Coinbase, Kraken) for the Live prices widget; nothing personal is sent to them. |
| CSV formula injection | Exported CSV cells starting with `= + - @` (non-numeric) are prefixed with `'`. Verified by unit tests. |
| Private data cached by the browser/service worker | API responses are `cache-control: no-store, private`. The service worker never intercepts `/api/`. |
| Dev shortcuts left on in production | The auth bypass works only when `ENVIRONMENT=development` **and** `DEV_AUTH_BYPASS=true` **and** the host is `localhost`/`127.0.0.1`. `wrangler.jsonc` sets `ENVIRONMENT=production`. Verified by tests. |
| Secrets exposed to the browser | Integration keys (`ROBLOX_OPEN_CLOUD_KEY`, `GITHUB_TOKEN`, `COINGECKO_DEMO_KEY`) are Worker secrets; the browser only ever sees status (connected / error), never values. The built bundle was scanned for secret values. |
| Oversized or malicious sync payloads | Collection allow-list, id pattern `^[A-Za-z0-9_-]{1,64}$`, 64 KB per record, 1 MB per request, 50 ops per push, JSON-only. Verified by tests. |

## What is NOT protected (be aware)

- **No end-to-end encryption of synced data.** Records are stored as JSON in your own Cloudflare D1
  database. Anyone with access to your Cloudflare account can read them. Protect that account with a
  strong password and 2FA. ZONA does not add its own encryption layer to synced data.
- **Backups are plain JSON unless you set a passphrase.** Encrypted backups use AES-256-GCM with a key
  derived by PBKDF2-SHA-256 (310,000 iterations, random salt). A forgotten passphrase cannot be recovered.
- **The offline copy on a device** (IndexedDB) is not encrypted by ZONA; it relies on your device's own
  protection (Windows account, iPhone passcode). Turn off "offline copy" in Settings → Sync on shared devices,
  and choose "Sign out and clear device" when signing out.
- **Do not store** passwords, recovery codes, full card numbers, SSNs or identity-document numbers in
  any ZONA field. Documents store references (links) only.
- ZONA never asks for bank passwords or Roblox session cookies, and has no automatic bank sync.

## Reporting

This is a personal project. If you find a vulnerability, open a private security advisory on the
repository or contact the owner directly.

## Verification commands

```bash
npm test          # includes tests/worker/api.test.ts (auth, CSRF, CORS, sync validation)
npm audit         # 0 vulnerabilities at the time of writing (2026-12-11)
```
