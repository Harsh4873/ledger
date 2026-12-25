#!/usr/bin/env python3
"""Fetch official BLS, EIA, and CPI benchmark series from FRED CSV endpoints."""

from __future__ import annotations

import csv
import io
import json
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SERIES: list[dict[str, str]] = [
    {
        "id": "GASREGW",
        "key": "gas_us",
        "label": "Regular Gas (U.S. avg)",
        "group": "gas",
        "unit": "gal",
        "unitLabel": "/ gal",
        "source": "EIA via FRED",
    },
    {
        "id": "GASREGCOVW",
        "key": "gas_gulf",
        "label": "Regular Gas (Gulf Coast)",
        "group": "gas",
        "unit": "gal",
        "unitLabel": "/ gal",
        "source": "EIA via FRED",
    },
    {
        "id": "APU000072610",
        "key": "electricity",
        "label": "Electricity (U.S. avg)",
        "group": "utility",
        "unit": "kwh",
        "unitLabel": "/ kWh",
        "source": "BLS via FRED",
    },
    {
        "id": "APU0000708111",
        "key": "eggs",
        "label": "Eggs, Grade A Large",
        "group": "grocery",
        "unit": "doz",
        "unitLabel": "/ dozen",
        "source": "BLS via FRED",
    },
    {
        "id": "APU0000709112",
        "key": "milk",
        "label": "Whole Milk",
        "group": "grocery",
        "unit": "gal",
        "unitLabel": "/ gal",
        "source": "BLS via FRED",
    },
    {
        "id": "APU0000702111",
        "key": "bread",
        "label": "White Pan Bread",
        "group": "grocery",
        "unit": "lb",
        "unitLabel": "/ lb",
        "source": "BLS via FRED",
    },
    {
        "id": "APU0000701111",
        "key": "flour",
        "label": "All-Purpose Flour",
        "group": "grocery",
        "unit": "lb",
        "unitLabel": "/ lb",
        "source": "BLS via FRED",
    },
    {
        "id": "APU0000710212",
        "key": "cheese",
        "label": "Cheddar Cheese",
        "group": "grocery",
        "unit": "lb",
        "unitLabel": "/ lb",
        "source": "BLS via FRED",
    },
    {
        "id": "APU0000711211",
        "key": "bananas",
        "label": "Bananas",
        "group": "grocery",
        "unit": "lb",
        "unitLabel": "/ lb",
        "source": "BLS via FRED",
    },
    {
        "id": "APU0000712112",
        "key": "potatoes",
        "label": "White Potatoes",
        "group": "grocery",
        "unit": "lb",
        "unitLabel": "/ lb",
        "source": "BLS via FRED",
    },
    {
        "id": "APU0000712311",
        "key": "tomatoes",
        "label": "Tomatoes",
        "group": "grocery",
        "unit": "lb",
        "unitLabel": "/ lb",
        "source": "BLS via FRED",
    },
    {
        "id": "APU0000717311",
        "key": "coffee",
        "label": "Ground Coffee",
        "group": "grocery",
        "unit": "lb",
        "unitLabel": "/ lb",
        "source": "BLS via FRED",
    },
    {
        "id": "APU0000715211",
        "key": "sugar",
        "label": "White Sugar",
        "group": "grocery",
        "unit": "lb",
        "unitLabel": "/ lb",
        "source": "BLS via FRED",
    },
    {
        "id": "APU0000701312",
        "key": "rice",
        "label": "Long-Grain White Rice",
        "group": "grocery",
        "unit": "lb",
        "unitLabel": "/ lb",
        "source": "BLS via FRED",
    },
    {
        "id": "APU0000701322",
        "key": "pasta",
        "label": "Spaghetti & Macaroni",
        "group": "grocery",
        "unit": "lb",
        "unitLabel": "/ lb",
        "source": "BLS via FRED",
    },
    {
        "id": "APU0000714233",
        "key": "beans",
        "label": "Dried Beans",
        "group": "grocery",
        "unit": "lb",
        "unitLabel": "/ lb",
        "source": "BLS via FRED",
    },
    {
        "id": "APU0000711311",
        "key": "oranges",
        "label": "Navel Oranges",
        "group": "grocery",
        "unit": "lb",
        "unitLabel": "/ lb",
        "source": "BLS via FRED",
    },
    {
        "id": "CUSR0000SAF11",
        "key": "cpi_food_home",
        "label": "CPI: Food at Home",
        "group": "index",
        "unit": "index",
        "unitLabel": "index",
        "source": "BLS via FRED",
    },
    {
        "id": "CUSR0000SEFV",
        "key": "cpi_food_away",
        "label": "CPI: Food Away from Home",
        "group": "index",
        "unit": "index",
        "unitLabel": "index",
        "source": "BLS via FRED",
    },
    {
        "id": "CUSR0000SETB01",
        "key": "cpi_gas",
        "label": "CPI: Gasoline",
        "group": "index",
        "unit": "index",
        "unitLabel": "index",
        "source": "BLS via FRED",
    },
    {
        "id": "CUSR0000SEHF01",
        "key": "cpi_electricity",
        "label": "CPI: Electricity",
        "group": "index",
        "unit": "index",
        "unitLabel": "index",
        "source": "BLS via FRED",
    },
]


def fetch_series(series_id: str) -> list[dict[str, Any]]:
    import subprocess
    from datetime import timedelta

    start_date = (datetime.now(timezone.utc) - timedelta(days=800)).strftime("%Y-%m-%d")
    url = f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series_id}&cosd={start_date}"
    try:
        proc = subprocess.run(
            ["curl", "-sS", "-m", "20", "-L", "-H", "Accept: text/csv", url],
            capture_output=True,
            text=True,
            check=True,
        )
        raw = proc.stdout
    except Exception:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0", "Accept": "text/csv"})
        with urllib.request.urlopen(req, timeout=20) as resp:
            raw = resp.read().decode("utf-8", errors="replace")

    rows: list[dict[str, Any]] = []
    reader = csv.reader(io.StringIO(raw))
    next(reader, None)
    for parts in reader:
        if len(parts) < 2:
            continue
        date_str, val_str = parts[0].strip(), parts[1].strip()
        if not date_str or not val_str or val_str == ".":
            continue
        try:
            value = float(val_str)
        except ValueError:
            continue
        rows.append({"date": date_str, "value": round(value, 4)})
    return rows


def main() -> int:
    root = Path(__file__).resolve().parents[1]
    out_path = root / "public" / "data" / "benchmarks.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)

    existing: dict[str, Any] = {}
    if out_path.is_file():
        try:
            prev = json.loads(out_path.read_text(encoding="utf-8"))
            for item in prev.get("series", []):
                if isinstance(item, dict) and item.get("id"):
                    existing[item["id"]] = item
        except json.JSONDecodeError:
            existing = {}

    results: list[dict[str, Any]] = []
    failures: list[str] = []

    for meta in SERIES:
        sid = meta["id"]
        try:
            points = fetch_series(sid)
            if not points:
                raise RuntimeError("No valid data points returned")
            history = points[-18:] if meta["group"] == "gas" else points[-13:]
            latest = history[-1]
            prev = history[-2] if len(history) >= 2 else None
            yoy = None
            if len(points) >= 13 and meta["group"] != "gas":
                yoy_pt = points[-13]
                if yoy_pt["value"] > 0:
                    yoy = round((latest["value"] - yoy_pt["value"]) / yoy_pt["value"] * 100, 2)
            elif len(points) >= 53 and meta["group"] == "gas":
                yoy_pt = points[-53]
                if yoy_pt["value"] > 0:
                    yoy = round((latest["value"] - yoy_pt["value"]) / yoy_pt["value"] * 100, 2)

            delta = round(latest["value"] - prev["value"], 4) if prev else None
            delta_pct = (
                round((latest["value"] - prev["value"]) / prev["value"] * 100, 2)
                if prev and prev["value"] > 0
                else None
            )

            results.append(
                {
                    **meta,
                    "latestValue": latest["value"],
                    "latestDate": latest["date"],
                    "previousValue": prev["value"] if prev else None,
                    "previousDate": prev["date"] if prev else None,
                    "delta": delta,
                    "deltaPct": delta_pct,
                    "yoyPct": yoy,
                    "sourceUrl": f"https://fred.stlouisfed.org/series/{sid}",
                    "history": history,
                    "staleFallback": False,
                }
            )
            print(f"OK {sid}: {latest['value']} ({latest['date']})")
        except Exception as exc:
            failures.append(f"{sid}: {exc}")
            if sid in existing:
                fallback = dict(existing[sid])
                fallback["staleFallback"] = True
                results.append(fallback)
                print(f"FALLBACK {sid}: {exc}", file=sys.stderr)
            else:
                print(f"FAIL {sid}: {exc}", file=sys.stderr)

    if not results:
        print("No benchmark series available.", file=sys.stderr)
        return 1

    payload = {
        "schemaVersion": 1,
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "provider": "FRED (BLS & EIA public series)",
        "partial": len(failures) > 0,
        "series": results,
    }
    out_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {len(results)} series to {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
