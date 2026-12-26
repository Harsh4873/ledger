# Ledger

Track what you spend, what comes in, bills, grocery prices and gas.

https://harsh.bet/ledger/

## What it does

- Month shows spending so far against a usual month, where the month is heading once bills are counted, and what is left in each folder.
- Entries holds everything, with search and filters. Import a statement from a bank or card and check every row before it is saved, or paste a quick list.
- Bills keep their due dates, turn into entries when paid, and can be spotted from entries that keep coming back.
- Shopping groups a list by store and compares one store with several. A price book turns every package size into the same unit.
- Gas works out miles per gallon from one full tank to the next and compares each fill-up with the regional average that week.
- Trends compares months, folders, places, weekdays and tags.
- Split settles a shared trip or apartment to the cent, with uneven shares and payments.
- Entries can be in eight currencies, converted at the rate of the day.
- Works offline and installs as an app.
- Everything is saved in the browser, with a backup file and CSV exports. Sync is only set up for the site owner.

## Run it

```sh
npm ci
npm run dev
```

Checks before publishing:

```sh
npm test
npm run typecheck
npm run build
```

## Where things are

| Path | What it holds |
| --- | --- |
| `src/lib/` | The calculations, each with tests: months, bills, gas, prices, splits, trends, and reading statements |
| `src/data/vault.ts` | How records are stored, read, merged and undone |
| `src/data/ledger.ts` | The ledger on this device, which every page reads and saves through |
| `src/data/cloud.ts` | Owner sync through Firestore, loaded only when someone is signed in or about to be |
| `src/data/example.ts` | The made-up ledger behind "See an example" |
| `src/pages/` | One file for each page, and their dialogs |
| `src/ui/` | Dialogs, form fields and charts |
| `public/data/benchmarks.json` | Public average prices, refreshed on Mondays and Thursdays |
| `scripts/refresh_benchmarks.py` | Downloads those prices |
| `public/documentation/` | The help page |

Everything is kept in one `localStorage` record, `harsh-ledger-vault-v1`, as small envelopes with a time and a device id. The newest edit wins, and a deleted record stays behind as a marker so it can't come back from another device. Sync uses the same envelopes under `ledger_users/{vaultId}`.

Folders that nobody has edited live in the code (`src/data/folders.ts`) and aren't saved. An older version saved made-up budgets with a time of 1, and those are ignored.

`firestore.rules` is shared by several apps in the same Firebase project. Deploying it replaces the rules for all of them, so keep it identical across those repositories.

## Where the prices come from

- Gas: weekly averages by region from the [Energy Information Administration](https://www.eia.gov/petroleum/gasdiesel/).
- Groceries, electricity and price indexes: monthly averages from the Bureau of Labor Statistics, through [FRED](https://fred.stlouisfed.org/).
- Exchange rates: the European Central Bank, through [Frankfurter](https://frankfurter.dev/).
- Product names and sizes: [Open Food Facts](https://world.openfoodfacts.org/).

## Deploy

A push to `main` runs the checks and publishes the built site to GitHub Pages. It does not deploy the Firestore rules.
