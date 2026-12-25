# Ledger

Private, local-first personal cashflow, spending folders, grocery unit-price book, gas log, and budget analytics published at `https://harsh.bet/ledger/`.

## Features

- **Interactive folders & budgets:** Pre-built expense folders (Groceries, Restaurants, Gas & Fuel, Services & Subs, Rent & Utilities, Campus & School, Travel & Rides, Health & Gym, Sports & Fun, Shopping & Other) and income streams (Assistantship, Internship / Work, Paid Studies, Scholarships & Aid, Refunds & Cashback, Other Income), plus custom folders.
- **Visual analytics:** Clickable spending/income donut charts (click a slice to drill into the folder), 6-month income vs. expense bar chart, budget vs. actual bars, and cumulative spending velocity vs. target pace.
- **Grocery price book & gas tracker:** Compare normalized unit prices (`$/oz`, `$/lb`, `$/doz`, `$/gal`, etc.) across stores, look up real packaged products/barcodes via Open Food Facts, and log gas fill-ups with automatic `$/gal` and MPG tracking.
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
