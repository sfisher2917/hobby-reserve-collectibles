import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  dayNumber, marketHistory, parseMarketFeed, saleHistory, validRecord, withinRange,
} from "../public/cardscout/market/analytics.js";

const today = "2026-12-01";
const card = (id, week, month) => ({
  id,
  name: `Card ${id}`,
  edition: "Set 1",
  series: [["2026-11-30", null, week, month]],
});
const row = (date, price, type = "sale", identity = "2024 Chrome • PSA 10") => ({
  card: identity, date, price, type, source: "Completed sale receipt",
});

test("published guide has clean, attributable product histories for all three markets", async () => {
  const payload = JSON.parse(await readFile(new URL("../public/cardscout/market/market-data.json", import.meta.url)));
  const markets = parseMarketFeed(payload);
  assert.deepEqual(Array.from(markets.keys()), ["pokemon", "one-piece", "lorcana"]);
  for (const market of markets.values()) {
    assert.ok(market.cards.length > 0);
    assert.ok(market.cards.some(card => card.series.at(-1)[2] > 0));
  }
});

test("malformed price history and out-of-order dates are rejected", () => {
  const market = { id: "pokemon", updatedAt: "2026-11-30T04:00:00+01:00", cards: [card(1, 55, 50)] };
  const feed = { version: 1, markets: [market] };
  assert.equal(parseMarketFeed(feed).size, 1);
  market.cards[0].series.unshift(["2026-11-30", 50, 55, 50]);
  assert.throws(() => parseMarketFeed(feed), /invalid price history/);
  market.cards[0].series.shift();
  market.cards[0].series[0][2] = -2;
  assert.throws(() => parseMarketFeed(feed), /invalid price history/);
  market.cards[0].series[0][2] = 53;
  market.updatedAt = "2026-12-01T04:00:00+01:00";
  assert.throws(() => parseMarketFeed(feed), /mismatched publication dates/);
});

test("chart ranges preserve missing daily snapshots rather than generating sale prices", () => {
  const product = card(1, 50, 40);
  product.series.unshift(["2026-10-29", 20, 30, 35], ["2026-11-01", 21, null, 33]);
  const points = withinRange(marketHistory(product), "2026-11-30", 30);
  assert.deepEqual(points, [{ date: "2026-11-01", price: null }, { date: "2026-11-30", price: 50 }]);
});

test("legacy record and backup shape accepts exact past dates and rejects invalid inputs", () => {
  assert.ok(validRecord(row(today, 55), today));
  assert.ok(validRecord(row("2026-01-01", 22, "owned"), today));
  assert.equal(dayNumber("2026-02-30"), NaN);
  for (const record of [row("2026-02-30", 55), row("2026-12-02", 55), row(today, 0), row(today, "55"), row(today, 50, "listing")]) {
    assert.equal(validRecord(record, today), false);
  }
});

test("history charts use the daily median of actual completed sales", () => {
  assert.deepEqual(saleHistory([row("2026-11-25", 90), row(today, 120), row("2026-11-25", 110)]), [
    { date: "2026-11-25", price: 100, count: 2 }, { date: today, price: 120, count: 1 },
  ]);
});

test("deal board assets and market link resolve on slashless and canonical URLs", async () => {
  const html = await readFile(new URL("../public/cardscout/index.html", import.meta.url), "utf8");
  const assets = Array.from(html.matchAll(/<link rel="stylesheet" href="([^"]+)"|<script type="module" src="([^"]+)"/g),
    match => match[1] ?? match[2]);
  const marketLink = html.match(/href="([^"]+)">Card Search/)[1];
  const targets = [...assets, marketLink];
  const expected = ["/cardscout/style.css", "/cardscout/reserve-theme.css", "/cardscout/app.js", "/cardscout/market/"];
  for (const route of ["/cardscout", "/cardscout/"]) {
    const paths = targets.map(link => new URL(link, `https://hobby-reserve-collectibles.onrender.com${route}`).pathname);
    assert.deepEqual(paths, expected);
  }
});
