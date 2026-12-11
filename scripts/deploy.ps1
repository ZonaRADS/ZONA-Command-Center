# ZONA — first-time deployment to Cloudflare (Workers Free plan).
# Run from the project folder in Windows PowerShell:   powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1
#
# What it does (each step is safe to re-run):
#   1. Checks Node.js and installs dependencies
#   2. Signs you in to Cloudflare (opens your browser)
#   3. Creates the free D1 database "zona" and writes its id into wrangler.jsonc
#   4. Builds, tests and deploys the Worker + PWA
#   5. Creates the database tables
#   6. Sets the secrets SETUP_TOKEN, RP_ID and APP_ORIGIN
#
# It never enables paid features. NOTE: this script was written without access to a Windows machine
# and has not been executed on Windows; if a step fails, follow INSTALLATION.md manually.

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

function Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }

Step 'Checking Node.js'
$nodeVersion = (node --version) 2>$null
if (-not $nodeVersion) { throw 'Node.js is not installed. Install the LTS version from https://nodejs.org and reopen PowerShell.' }
$major = [int]($nodeVersion.TrimStart('v').Split('.')[0])
if ($major -lt 20) { throw "Node.js $nodeVersion is too old. Install Node.js 20 or newer." }
Write-Host "Node.js $nodeVersion"

Step 'Installing dependencies (npm ci)'
npm ci
if ($LASTEXITCODE -ne 0) { throw 'npm ci failed' }

Step 'Signing in to Cloudflare (a browser window will open)'
npx wrangler whoami 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) { npx wrangler login; if ($LASTEXITCODE -ne 0) { throw 'wrangler login failed' } }

Step 'Creating the D1 database (skipped if it already exists)'
$config = Get-Content wrangler.jsonc -Raw
if ($config -match '"database_id":\s*"00000000-0000-0000-0000-000000000000"') {
  $list = npx wrangler d1 list --json | Out-String
  $existing = ($list | ConvertFrom-Json) | Where-Object { $_.name -eq 'zona' } | Select-Object -First 1
  if ($existing) {
    $dbId = $existing.uuid
  } else {
    $out = npx wrangler d1 create zona | Out-String
    Write-Host $out
    $m = [regex]::Match($out, '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}')
    if (-not $m.Success) { throw 'Could not read the database id. Copy it from the output above into wrangler.jsonc (database_id) and re-run.' }
    $dbId = $m.Value
  }
  $config = $config -replace '"database_id":\s*"00000000-0000-0000-0000-000000000000"', "`"database_id`": `"$dbId`""
  Set-Content wrangler.jsonc $config -NoNewline
  Write-Host "Database id $dbId written to wrangler.jsonc"
} else {
  Write-Host 'wrangler.jsonc already has a database id.'
}

Step 'Type-checking, linting, testing and building'
npm run check
if ($LASTEXITCODE -ne 0) { throw 'Checks failed. Nothing was deployed.' }

Step 'Creating database tables'
npx wrangler d1 migrations apply zona --remote
if ($LASTEXITCODE -ne 0) { throw 'Migrations failed' }

Step 'Deploying'
$deployOut = npx wrangler deploy | Out-String
Write-Host $deployOut
if ($LASTEXITCODE -ne 0) { throw 'Deploy failed' }
$urlMatch = [regex]::Match($deployOut, 'https://[a-z0-9.-]+\.workers\.dev')
if ($urlMatch.Success) { $appUrl = $urlMatch.Value } else { $appUrl = Read-Host 'Paste your app URL (https://zona.<you>.workers.dev)' }
$appHost = ([Uri]$appUrl).Host

Step 'Setting secrets'
$bytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$setupToken = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
$appHost | npx wrangler secret put RP_ID
$appUrl | npx wrangler secret put APP_ORIGIN
$setupToken | npx wrangler secret put SETUP_TOKEN

Write-Host "`nDone." -ForegroundColor Green
Write-Host "App URL:      $appUrl"
Write-Host "Setup token:  $setupToken" -ForegroundColor Yellow
Write-Host 'Open the app URL, choose "Open my command center", then "Use setup token" and paste the token to create your passkey.'
Write-Host 'Store the token somewhere safe until you have signed in. It stops working once your first passkey exists.'
