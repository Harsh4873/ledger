# Ledger

Private, local-first personal cashflow, spending folders, grocery unit-price book, gas log, and budget analytics published at `https://harsh.bet/ledger/`.

## Features

Seven hash-routed tabs (`#overview`, `#folders`, `#groceries`, `#gas`, `#recurring`, `#analytics`, `#settings`) plus documentation at `https://harsh.bet/ledger/documentation/`:

- **Interactive folders & budgets:** Pre-built expense folders (Groceries, Restaurants, Gas & Fuel, Services & Subs, Rent & Utilities, Campus & School, Travel & Rides, Health & Gym, Sports & Fun, Shopping & Other) and income streams (Assistantship, Internship / Work, Paid Studies, Scholarships & Aid, Refunds & Cashback, Other Income), plus custom folders, budget alerts (≥80%), daily burn, and safe-to-spend KPIs.
- **Ledger & quick entry:** Multi-facet search/method/sort/kind/folder filters, bulk select/move/delete with Undo, duplicate entry, and quick-paste receipts import.
- **Visual analytics:** Clickable spending/income donut charts (click a slice to drill into the folder), 6-month income vs. expense bars, net surplus/deficit trend, budget vs. actual bars, weekday spending chart, top merchants, and cumulative velocity pace.
- **Grocery price book & shopping basket:** Compare normalized unit prices (`$/oz`, `$/lb`, `$/doz`, `$/gal`, etc.) across stores, look up real packaged products/barcodes via Open Food Facts, export price-book CSV, and post shopping baskets straight into Groceries.
- **Dedicated Gas & Fuel tab:** Station leaderboard, dual-line EIA benchmark chart, fuel grade logging, automatic `$/gal`, MPG, and `$/mi`.
- **Free, keyless price & FX data:**
  - Official **BLS & EIA retail benchmarks** fetched twice weekly by GitHub Actions into `public/data/benchmarks.json` from FRED public CSVs (zero API keys, zero CORS issues).
  - Live **ECB exchange rates** via `https://api.frankfurter.dev/v1/latest?base=USD` with local caching and stale labeling when offline.
  - **Open Food Facts** barcode/product search for grocery package sizes.
- **Recurring streams & split groups:** Normalize weekly/biweekly/monthly/quarterly/yearly bills and income, post due entries in one click, and compute minimal-transfer settlements for shared trips or groceries.
- **Local-first with optional owner-vault sync:** Works completely signed out in `localStorage`. Signing in with Google syncs through the shared `pickledgerpro` owner vault under `ledger_users/{vaultId}`.
- **Portable data:** Bank/card CSV import with duplicate detection, CSV export, and full JSON backup/restore.

## Verification

```bash
npm ci
npm test
npm run typecheck
npm run build
```
