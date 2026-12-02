import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  collectionHistory, collectionStats, dayNumber, marketHistory, parseMarketFeed,
  rankMarket, resaleProfit, validRecord, withinRange,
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
    assert.ok(rankMarket(market.cards, "", "high").length > 0);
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

test("market rankings compare completed-sale windows and handle missing values", () => {
  const cards = [card(1, 50, 40), card(2, 90, 100), card(3, null, 110), card(4, 20, null)];
  assert.deepEqual(rankMarket(cards, "", "high").map(r => r.card.id), [1, 2]);
  assert.deepEqual(rankMarket(cards, "", "low").map(r => r.card.id), [2, 1]);
  assert.deepEqual(rankMarket(cards, "", "value").map(r => r.card.id), [3, 2, 1]);
  assert.equal(rankMarket(cards, "card 1", "high")[0].change, 25);
  assert.deepEqual(rankMarket(cards, "unknown", "high"), []);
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

test("portfolio estimates and movers use matched USD sale medians and sample minimums", () => {
  const data = [
    row("2026-10-03", 80), row("2026-11-01", 100),
    row("2026-11-02", 110), row("2026-12-01", 130, "sale", " 2024 chrome • psa 10 "),
    row("2026-11-01", 500, "owned", "2024 Chrome • PSA 9"), row("2026-11-15", 80, "owned"),
    row("2026-11-03", 30, "sale", "Another card"),
  ];
  const stats = collectionStats(data, today);
  assert.equal(stats.cost, 580);
  assert.equal(stats.value, 120);
  assert.equal(stats.gain, 40);
  assert.equal(stats.covered, 1);
  assert.equal(stats.movers.length, 1);
  assert.equal(stats.movers[0].current, 120);
  assert.equal(stats.movers[0].recent, 2);
  assert.equal(stats.movers[0].prior, 2);
  assert.ok(Math.abs(stats.movers[0].change - 100 / 3) < 1e-9);
});

test("personal chart uses one median per actual sale date and the calculator subtracts fees", () => {
  assert.deepEqual(collectionHistory([row("2026-11-25", 90), row(today, 120), row("2026-11-25", 110)]), [
    { date: "2026-11-25", price: 100, count: 2 }, { date: today, price: 120, count: 1 },
  ]);
  assert.equal(resaleProfit({ cost: 100, sale: 200, fee: 10, other: 5 }), 75);
  assert.equal(resaleProfit({ cost: 100, sale: 80, fee: 10, other: 5 }), -33);
});

test("deal board assets and market link resolve on slashless and canonical URLs", async () => {
  const html = await readFile(new URL("../public/cardscout/index.html", import.meta.url), "utf8");
  const assets = Array.from(html.matchAll(/<link rel="stylesheet" href="([^"]+)"|<script type="module" src="([^"]+)"/g),
    match => match[1] ?? match[2]);
  const marketLink = html.match(/href="([^"]+)">Market Intelligence/)[1];
  const targets = [...assets, marketLink];
  const expected = ["/cardscout/style.css", "/cardscout/reserve-theme.css", "/cardscout/app.js", "/cardscout/market/"];
  for (const route of ["/cardscout", "/cardscout/"]) {
    const paths = targets.map(link => new URL(link, `https://hobby-reserve-collectibles.onrender.com${route}`).pathname);
    assert.deepEqual(paths, expected);
  }
});
