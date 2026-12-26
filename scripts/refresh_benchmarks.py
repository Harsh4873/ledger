#!/usr/bin/env python3
"""Refresh the public average prices Ledger compares against.

Gas comes from the Energy Information Administration, by region and week. Groceries, electricity
and price indexes come from the Bureau of Labor Statistics through FRED, by month.
"""

from __future__ import annotations

import csv
import html
import io
import json
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

EIA = "https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=PET&s={id}&f=W"
FRED = "https://fred.stlouisfed.org/graph/fredgraph.csv?id={id}&cosd={start}"
FRED_PAGE = "https://fred.stlouisfed.org/series/{id}"

# Two years, plus a little so the first year-over-year change has something to look back at.
WEEKS = 110
MONTHS = 25


def gas(series_id: str, key: str, label: str) -> dict[str, str]:
    return {"id": series_id, "key": key, "label": label, "group": "gas", "unit": "gal", "unitLabel": "/ gal", "source": "EIA"}


def grocery(series_id: str, key: str, label: str, unit: str = "lb") -> dict[str, str]:
    names = {"lb": "/ lb", "gal": "/ gal", "doz": "/ dozen"}
    return {"id": series_id, "key": key, "label": label, "group": "grocery", "unit": unit, "unitLabel": names[unit], "source": "BLS via FRED"}


def index(series_id: str, key: str, label: str) -> dict[str, str]:
    return {"id": series_id, "key": key, "label": label, "group": "index", "unit": "index", "unitLabel": "index", "source": "BLS via FRED"}


SERIES = [
    gas("EMM_EPMR_PTE_NUS_DPG", "gas_us", "Regular gas, US average"),
    gas("EMM_EPMR_PTE_R10_DPG", "gas_east", "Regular gas, East Coast"),
    gas("EMM_EPMR_PTE_R20_DPG", "gas_midwest", "Regular gas, Midwest"),
    gas("EMM_EPMR_PTE_R30_DPG", "gas_gulf", "Regular gas, Gulf Coast"),
    gas("EMM_EPMR_PTE_R40_DPG", "gas_mountain", "Regular gas, Rocky Mountains"),
    gas("EMM_EPMR_PTE_R50_DPG", "gas_west", "Regular gas, West Coast"),
    {"id": "APU000072610", "key": "electricity", "label": "Electricity", "group": "utility", "unit": "kwh", "unitLabel": "/ kWh", "source": "BLS via FRED"},
    grocery("APU0000708111", "eggs", "Eggs, grade A, large", "doz"),
    grocery("APU0000709112", "milk", "Whole milk", "gal"),
    grocery("APU0000702111", "bread", "White bread"),
    grocery("APU0000701111", "flour", "All-purpose flour"),
    grocery("APU0000710212", "cheese", "Cheddar cheese"),
    grocery("APU0000711211", "bananas", "Bananas"),
    grocery("APU0000712112", "potatoes", "White potatoes"),
    grocery("APU0000712311", "tomatoes", "Tomatoes"),
    grocery("APU0000717311", "coffee", "Ground coffee"),
    grocery("APU0000715211", "sugar", "White sugar"),
    grocery("APU0000701312", "rice", "Long-grain white rice"),
    grocery("APU0000701322", "pasta", "Spaghetti and macaroni"),
    grocery("APU0000714233", "beans", "Dried beans"),
    grocery("APU0000711311", "oranges", "Navel oranges"),
    index("CUSR0000SAF11", "cpi_food_home", "Price index: food at home"),
    index("CUSR0000SEFV", "cpi_food_away", "Price index: eating out"),
    index("CUSR0000SETB01", "cpi_gas", "Price index: gasoline"),
    index("CUSR0000SEHF01", "cpi_electricity", "Price index: electricity"),
]

Point = dict[str, Any]


def download(url: str) -> str:
    result = subprocess.run(
        ["curl", "-sSfL", "--max-time", "30", "--retry", "3", "--retry-delay", "3", url],
        capture_output=True, text=True, errors="replace", check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or f"curl stopped with {result.returncode}")
    return result.stdout


def read_eia(page: str) -> list[Point]:
    """Each row names a month, then lists the week as MM/DD followed by its price."""
    words = html.unescape(re.sub(r"<[^>]+>", " ", page)).split()
    points: list[Point] = []
    year = 0
    day: tuple[int, int] | None = None
    for word in words:
        if re.fullmatch(r"\d{4}-[A-Z][a-z]{2}", word):
            year = int(word[:4])
        elif re.fullmatch(r"\d{2}/\d{2}", word):
            day = (int(word[:2]), int(word[3:]))
        elif day and year and re.fullmatch(r"\d+\.\d+", word):
            points.append({"date": date(year, *day).isoformat(), "value": float(word)})
            day = None
    return points


def read_fred(text: str) -> list[Point]:
    points: list[Point] = []
    for row in list(csv.reader(io.StringIO(text)))[1:]:
        # A month that was never published is an empty cell or a dot.
        if len(row) < 2 or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", row[0].strip()):
            continue
        try:
            points.append({"date": row[0].strip(), "value": round(float(row[1]), 4)})
        except ValueError:
            continue
    return points


def year_change(points: list[Point], weekly: bool) -> float | None:
    """Change from the same time last year, matched by date because some months are missing."""
    latest = points[-1]
    now = date.fromisoformat(latest["date"])
    target = now - timedelta(days=364) if weekly else now.replace(year=now.year - 1)
    slack = 4 if weekly else 0
    for point in points:
        if abs((date.fromisoformat(point["date"]) - target).days) <= slack and point["value"] > 0:
            return round((latest["value"] / point["value"] - 1) * 100, 2)
    return None


def fetch(meta: dict[str, str]) -> dict[str, Any]:
    weekly = meta["group"] == "gas"
    if weekly:
        url = EIA.format(id=meta["id"])
        points = read_eia(download(url))
        if any(not 0.5 < point["value"] < 20 for point in points[-WEEKS:]):
            raise RuntimeError("a price is out of range")
    else:
        start = (datetime.now(timezone.utc) - timedelta(days=31 * (MONTHS + 5))).strftime("%Y-%m-%d")
        url = FRED_PAGE.format(id=meta["id"])
        points = read_fred(download(FRED.format(id=meta["id"], start=start)))
    if len(points) < 12:
        raise RuntimeError(f"only {len(points)} prices came back")
    history = points[-WEEKS:] if weekly else points[-MONTHS:]
    return {
        **meta,
        "latestValue": history[-1]["value"],
        "latestDate": history[-1]["date"],
        "yoyPct": year_change(history, weekly),
        "sourceUrl": url,
        "history": history,
        "staleFallback": False,
    }


def main() -> int:
    out = Path(__file__).resolve().parents[1] / "public" / "data" / "benchmarks.json"
    try:
        saved = {item["id"]: item for item in json.loads(out.read_text(encoding="utf-8"))["series"]}
    except (OSError, ValueError, KeyError, TypeError):
        saved = {}

    def attempt(meta: dict[str, str]) -> tuple[dict[str, Any] | None, str | None]:
        try:
            return fetch(meta), None
        except Exception as error:  # noqa: BLE001 - one bad series shouldn't stop the rest
            old = saved.get(meta["id"])
            return ({**old, "staleFallback": True} if old else None), str(error)

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(attempt, SERIES))

    series = [item for item, _ in results if item]
    failed = [f"{meta['key']}: {error}" for meta, (_, error) in zip(SERIES, results) if error]
    for problem in failed:
        print(f"Kept the last saved price for {problem}", file=sys.stderr)
    if len(failed) == len(SERIES):
        print("Nothing could be downloaded.", file=sys.stderr)
        return 1
    if series == list(saved.values()):
        print("No new prices.")
        return 0

    lines = ",\n    ".join(json.dumps(item, separators=(",", ":")) for item in series)
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    out.write_text(
        '{\n  "schemaVersion": 1,\n'
        f'  "generatedAt": "{stamp}",\n'
        '  "provider": "EIA, and BLS through FRED",\n'
        f'  "partial": {json.dumps(bool(failed))},\n'
        f'  "series": [\n    {lines}\n  ]\n}}\n',
        encoding="utf-8",
    )
    print(f"Saved {len(series)} series.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
