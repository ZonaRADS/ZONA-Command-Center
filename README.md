# ZONA — Personal Command Center

A private, installable web app (PWA) for one owner on **Windows 11** and **iPhone**: money, net worth,
businesses, Roblox studio analytics, software projects, AI operations, investments, career, learning,
productivity, personal life and fully custom trackers — with sync, backups and a deterministic insights engine.

Runs on Cloudflare's **free** plans (Workers + D1). No paid services, no ads, no tracking.

![Dashboard (demo data)](docs/screenshots/1440x900/demo-dashboard.png)

*Screenshot uses the built-in demo dataset. Every name and number in it is fictional.*

## Highlights

- **Starts empty.** Real mode contains only what you enter or import. A separate, clearly labelled demo mode
  shows fictional data and never mixes with yours.
- **Passkey sign-in** (Windows Hello, Face ID). No passwords. Owner-only.
- **Local-first sync**: instant edits, offline support, conflict center, idempotent server writes.
- **Finance**: accounts, transactions with splits, budgets with rollover, recurring bills, cash-flow forecast,
  bank CSV import with duplicate detection. Transfers never count as income or spending.
- **Net worth**: accounts + assets + investments, monthly snapshots, calculators (compound growth, debt payoff,
  FI, large purchase, income change).
- **Business**: sales, expenses, P&L with tax reserve, products/stock, invoices, customers, break-even.
- **Roblox**: public stats collector every 5 minutes (sampled peaks clearly labelled), DevEx estimates,
  campaigns, optional Open Cloud analytics.
- **Build**: projects with kanban, milestones, releases, decision/risk log, GitHub activity; AI tool costs,
  versioned prompt library with templates, session logs, project handoff documents.
- **Organize**: tasks (recurring), calendar (ICS import/export), Markdown notes, goals with pace tracking,
  habits with streak heatmaps, focus timer.
- **Growth & life**: shifts and paycheck estimates, job applications, courses, study streaks, skills with
  evidence-based mastery, certifications, inventory, document references, wellness, contacts, lists, maintenance.
- **Custom tracking engine**: your own fields, safe formulas, targets, charts and CSV export.
- **Insights & reviews**: rule-based alerts and daily/weekly/monthly/annual reviews exportable as Markdown.

## Quick start

See **[INSTALLATION.md](INSTALLATION.md)** (Windows PowerShell, step by step, including iPhone install).

```bash
npm ci
npm run build && npm run preview     # local-only preview at http://localhost:4173
npm run check                        # typecheck + lint + tests + build
npm run test:e2e                     # Playwright browser tests (needs Google Chrome)
```

## Documentation

| Document | Contents |
|---|---|
| [INSTALLATION.md](INSTALLATION.md) | Deploy, install on Windows and iPhone, update, troubleshoot |
| [ARCHITECTURE.md](ARCHITECTURE.md) | System design, free-plan budgets, boot flow |
| [DATA-MODEL.md](DATA-MODEL.md) | Tables, collections, money/date conventions, backup format |
| [SECURITY.md](SECURITY.md) | Threat model, what is and is not protected |
| [INTEGRATIONS.md](INTEGRATIONS.md) | Roblox, GitHub, CoinGecko, ICS, CSV; verification status |
| [PROJECT-STATE.md](PROJECT-STATE.md) | Current status, verification results, known issues, next steps |
| [AGENTS.md](AGENTS.md) | Rules for AI agents and contributors working on this repo |
| [CHANGELOG.md](CHANGELOG.md) | Version history |

## License

Private, personal project. All rights reserved by the owner.
