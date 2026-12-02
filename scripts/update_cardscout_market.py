"""Refresh CardScout from Cardmarket's public daily price-guide downloads."""

import argparse
import csv
import json
import math
from datetime import date, datetime, timedelta, timezone
from io import BytesIO, TextIOWrapper
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.request import urlopen
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = Path(__file__).with_name("cardscout_market_products.json")
OUTPUT = ROOT / "public/cardscout/market/market-data.json"
GUIDE_URL = "https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_{}.json"
FX_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.zip"
MAX_BYTES = 32 * 1024 * 1024
MAX_FX_BYTES = 2 * 1024 * 1024
HISTORY_DAYS = 365
PRICE_FIELDS = ("avg1", "avg7", "avg30")


def download(guide):
    with urlopen(GUIDE_URL.format(guide), timeout=30) as response:
        payload = response.read(MAX_BYTES + 1)
    if len(payload) > MAX_BYTES:
        raise ValueError(f"Guide {guide} exceeded the download limit")
    return json.loads(payload)


def sale_average(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    if not math.isfinite(value) or value <= 0:
        return None
    return round(value, 2) or None


def update_market(key, settings, prior, guide, now):
    if guide.get("version") != 1 or not isinstance(guide.get("priceGuides"), list):
        raise ValueError(f"{key}: unrecognized Cardmarket guide format")
    as_of = datetime.fromisoformat(guide["createdAt"])
    if as_of.tzinfo is None or as_of > now + timedelta(hours=1):
        raise ValueError(f"{key}: invalid publication timestamp")
    if prior and as_of < datetime.fromisoformat(prior["updatedAt"]):
        raise ValueError(f"{key}: Cardmarket returned an older snapshot")
    day = as_of.date()
    cutoff = (day - timedelta(days=HISTORY_DAYS - 1)).isoformat()
    previous_history = {card["id"]: card["series"] for card in prior.get("cards", [])}
    tracked = {product[0] for product in settings["cards"]}
    prices = {}
    for entry in guide["priceGuides"]:
        product_id = entry.get("idProduct")
        if product_id in tracked and entry.get("idCategory") == settings["category"]:
            if product_id in prices:
                raise ValueError(f"{key}: duplicate product {product_id}")
            prices[product_id] = [sale_average(entry.get(field)) for field in PRICE_FIELDS]
    if prices.keys() != tracked:
        missing = ", ".join(str(product) for product in sorted(tracked - prices.keys()))
        raise ValueError(f"{key}: Cardmarket guide omitted tracked IDs: {missing}")
    if not any(price is not None for series in prices.values() for price in series):
        raise ValueError(f"{key}: no completed-sale averages in the guide")

    cards = []
    for product_id, name, edition in settings["cards"]:
        history = [
            point for point in previous_history.get(product_id, [])
            if cutoff <= point[0] < day.isoformat()
        ]
        history.append([day.isoformat(), *prices[product_id]])
        cards.append({"id": product_id, "name": name, "edition": edition, "series": history})
    return {"id": key, "updatedAt": as_of.isoformat(), "cards": cards}


def refresh(manifest, previous, load_guide, now):
    if previous and previous.get("version") != 1:
        raise ValueError("Unsupported snapshot format")
    existing = {market["id"]: market for market in previous.get("markets", [])}
    markets = [
        update_market(key, settings, existing.get(key, {}), load_guide(settings["guide"]), now)
        for key, settings in manifest.items()
    ]
    return {"version": 1, "markets": markets}


def exchange_rates(archive, latest_day):
    # Keep the full chart window plus the preceding reference days for holidays.
    cutoff = latest_day - timedelta(days=HISTORY_DAYS + 7)
    rates = {}
    with ZipFile(BytesIO(archive)) as zipped:
        with zipped.open("eurofxref-hist.csv") as source:
            for row in csv.DictReader(TextIOWrapper(source, encoding="ascii")):
                day = date.fromisoformat(row["Date"])
                if cutoff <= day <= latest_day:
                    rate = float(row["USD"])
                    if not math.isfinite(rate) or rate <= 0 or day in rates:
                        raise ValueError("Invalid ECB USD reference rate")
                    rates[day] = rate
    if not rates or latest_day - max(rates) > timedelta(days=7):
        raise ValueError("ECB USD reference rate is unavailable or stale")
    return [[day.isoformat(), rates[day]] for day in sorted(rates)]


def write_snapshot(path, snapshot):
    # Keep a product per line so a refresh has a compact, reviewable diff.
    header = {key: value for key, value in snapshot.items() if key != "markets"}
    lines = [json.dumps(header, separators=(",", ":"))[:-1] + ',"markets":[']
    for index, market in enumerate(snapshot["markets"]):
        if index:
            lines[-1] += ","
        header = json.dumps({"id": market["id"], "updatedAt": market["updatedAt"]})
        lines.append(header[:-1] + ',"cards":[')
        rows = [json.dumps(card, ensure_ascii=False, separators=(",", ":")) for card in market["cards"]]
        lines.append(",\n".join(rows))
        lines.append("]}")
    lines.append("]}")
    temp_path = None
    try:
        with NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as temp:
            temp_path = Path(temp.name)
            temp.write("\n".join(lines) + "\n")
        temp_path.replace(path)
    finally:
        if temp_path:
            temp_path.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-dir", type=Path, help="Use saved official guides named prices-<id>.json")
    parser.add_argument("--fx-file", type=Path, help="Use a saved official ECB exchange rate archive")
    args = parser.parse_args()
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    previous = json.loads(OUTPUT.read_text(encoding="utf-8")) if OUTPUT.exists() else {}

    def load_guide(guide):
        if args.source_dir:
            return json.loads((args.source_dir / f"prices-{guide}.json").read_text(encoding="utf-8"))
        return download(guide)

    snapshot = refresh(manifest, previous, load_guide, datetime.now(timezone.utc))
    latest_day = max(date.fromisoformat(market["updatedAt"][:10]) for market in snapshot["markets"])
    if args.fx_file:
        archive = args.fx_file.read_bytes()
    else:
        with urlopen(FX_URL, timeout=30) as response:
            archive = response.read(MAX_FX_BYTES + 1)
    if len(archive) > MAX_FX_BYTES:
        raise ValueError("ECB archive exceeded the download limit")
    snapshot["usdPerEur"] = exchange_rates(archive, latest_day)
    if snapshot == previous:
        print("CardScout is current.")
        return
    write_snapshot(OUTPUT, snapshot)
    for market in snapshot["markets"]:
        print(f"{market['id']} {market['updatedAt']}: {len(market['cards'])} cards")


if __name__ == "__main__":
    main()
