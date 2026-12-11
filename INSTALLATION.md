# Installing ZONA

This guide assumes no prior experience with Cloudflare. Everything here uses free plans only. You
will never be asked for a credit card by these steps; if Cloudflare ever asks you to upgrade, stop —
nothing in ZONA needs a paid plan.

There are three ways to run ZONA:

| Option | What you get | Needs |
|---|---|---|
| **A. Cloud (recommended)** | Sync between Windows and iPhone, passkey sign-in, Roblox collector every 5 minutes, backups on the server | Free Cloudflare account |
| **B. Local preview** | Try the app on one computer (local-only data, no sync) | Node.js |
| **C. Demo** | Fictional data to explore; isolated from real data | Any option above |

---

## 1. Prerequisites (Windows 11)

1. Install **Node.js LTS** (20 or newer) from <https://nodejs.org>. Accept the defaults.
2. Install **Git** from <https://git-scm.com/download/win> (defaults are fine).
3. Open **Windows PowerShell** (Start → type "PowerShell").
4. Check both are installed:

   ```powershell
   node --version
   git --version
   ```

## 2. Get the code

If the repository is on GitHub:

```powershell
cd $HOME\Documents
git clone https://github.com/<your-username>/ZONA-Command-Center.git
cd ZONA-Command-Center
```

If you received the Git bundle file `ZONA-Command-Center.bundle` instead:

```powershell
cd $HOME\Documents
git clone .\ZONA-Command-Center.bundle ZONA-Command-Center
cd ZONA-Command-Center
```

To publish that bundle to your own private GitHub repository: create an **empty private** repository
named `ZONA-Command-Center` on github.com (no README), then:

```powershell
git remote set-url origin https://github.com/<your-username>/ZONA-Command-Center.git
git push -u origin main
```

## 3. Option A — Deploy to Cloudflare (free)

1. Create a free account at <https://dash.cloudflare.com/sign-up> and verify your email.
   You do not need a domain name; ZONA uses the free `*.workers.dev` address.
2. In PowerShell, inside the project folder, run:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1
   ```

   The script signs you in (a browser opens), creates the free D1 database, runs all checks, deploys,
   creates the tables and sets the secrets. At the end it prints **your app URL** and a **setup token**.

   > The script has not been run on a real Windows machine by its author. If any step fails, do the
   > manual steps below — they are exactly what the script does.

3. Open the app URL in **Microsoft Edge or Chrome**, choose **Open my command center**, click
   **Use setup token**, paste the token and create your passkey (Windows Hello PIN, fingerprint or face).
4. The setup token stops working once your first passkey exists. Add more devices with a link code
   (see *Adding your iPhone* below).

### Manual steps (same as the script)

```powershell
npm ci
npx wrangler login
npx wrangler d1 create zona
# copy the printed database_id into wrangler.jsonc → d1_databases[0].database_id
npm run check
npx wrangler d1 migrations apply zona --remote
npx wrangler deploy
# note the https://zona.<you>.workers.dev URL that is printed
npx wrangler secret put RP_ID        # enter: zona.<you>.workers.dev   (host only, no https://)
npx wrangler secret put APP_ORIGIN   # enter: https://zona.<you>.workers.dev
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
npx wrangler secret put SETUP_TOKEN  # paste the random value printed above
```

Secrets take effect immediately; no redeploy is needed.

### Optional integrations (all free)

Set any of these later with `npx wrangler secret put <NAME>`. See [INTEGRATIONS.md](INTEGRATIONS.md).

| Secret | Purpose |
|---|---|
| `ROBLOX_OPEN_CLOUD_KEY` | Official Roblox analytics for games you own (scope `universe.analytics:read`) |
| `GITHUB_TOKEN` + `GITHUB_REPOS` | Read-only repository activity on project pages (`GITHUB_REPOS=owner/repo,owner/repo2`) |
| `COINGECKO_DEMO_KEY` | Optional; crypto prices work without it at a lower rate limit |

### Updating later

```powershell
git pull
npm ci
npm run deploy
```

`npm run deploy` runs type-checks, lint, tests and the build, applies new database migrations, then deploys.
Installed apps pick up the new version automatically (you will see an "Update available" prompt).

## 4. Install on Windows 11 (Edge)

1. Open your app URL in Microsoft Edge and sign in.
2. Click the **App available** icon in the address bar (or **⋯ → Apps → Install this site as an app**).
3. ZONA appears in the Start menu and can be pinned to the taskbar. It opens in its own window.

## 5. Adding your iPhone

1. On your **signed-in Windows** ZONA: **Settings → Security → Link another device → Generate link code**. A 10-character code
   appears (valid 10 minutes, single use).
2. On the iPhone, open the app URL in **Safari**, choose **Open my command center → Add this device**,
   enter the code, and create a passkey with Face ID.
3. Install it: tap **Share** (or the **⋯** menu) → **Add to Home Screen**. On iOS 26, keep
   **Open as Web App** switched on (it is on by default for sites with a web app manifest), then tap **Add**.
   ([Apple: Add a website icon to your Home Screen](https://support.apple.com/en-hk/guide/iphone/iphea86e5236/26/ios/26),
   [MacRumors overview](https://www.macrumors.com/how-to/save-safari-bookmark-web-app-iphone-home-screen/))
4. Open ZONA from the Home Screen. Passkeys sync through iCloud Keychain if you use it.

Limitations on iPhone (platform rules, not ZONA bugs): home-screen web apps cannot run in the
background, so notifications only appear while ZONA is open; the Roblox collector keeps running on the
server regardless. Storage for web apps can be cleared by iOS if the app is unused for a long time —
your data is safe on the server and re-syncs on next sign-in.

## 6. Option B — Local preview (one computer, no sync)

```powershell
npm ci
npm run build
npm run preview
```

Open <http://localhost:4173>. With no backend, "Open my command center" runs in **local-only mode**:
data stays in this browser's IndexedDB. Download backups regularly (Settings → Data).

To run the full stack locally (Worker + local D1 + passkeys on localhost):

```powershell
Copy-Item .env.example .dev.vars   # then edit: ENVIRONMENT=development
npm run db:migrate:local
npm run dev:worker                 # http://localhost:8787
```

## 7. Verifying an installation

```powershell
npm run typecheck
npm run lint
npm test             # unit + Worker integration tests (local D1, no network)
npm run test:e2e     # browser tests; needs Google Chrome installed
```

## 8. Troubleshooting

| Symptom | Fix |
|---|---|
| "RP_ID and APP_ORIGIN must be configured" | Set both secrets exactly as shown above (RP_ID = host only). |
| Setup token rejected | It only works before the first passkey exists. Use a link code from a signed-in device. |
| Passkey prompt never appears | Use Edge/Chrome/Safari over `https://` (or `localhost`). Some private windows block passkeys. |
| "Daily limit" / 1027 errors from Cloudflare | Free-plan quota reached; it resets at 00:00 UTC. The collector auto-scales its interval to stay inside limits. |
| Changes not on the other device | Check the sync indicator in the top bar; tap it to sync now. Conflicts appear in the Conflict Center. |
