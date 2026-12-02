import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseMarketFeed } from "../public/cardscout/market/analytics.js";
import { parseExchangeRates, referenceRate, toUsd } from "../public/cardscout/market/currency.js";
import {
  auctionLinks, cardNumber, exactSales, identityFor, localCandidates, mergeSoldRecords,
  readSearchQuery, readSoldBackup, readSoldCsv, salesInRange, webUrl,
} from "../public/cardscout/market/guide-model.js";
import { readCardText } from "../public/cardscout/market/scan.js";

const today = "2026-12-01";
const sportCard = "2024 Topps Chrome · Ozzie Albies · #125 · PSA 10";
const sold = (date, price, card = sportCard, source = "eBay") => ({ type: "sale", card, date, price, source });

test("all live snapshots have a point-in-time USD reference rate", async () => {
  const url = new URL("../public/cardscout/market/market-data.json", import.meta.url);
  const feed = JSON.parse(await readFile(url, "utf8"));
  const rates = parseExchangeRates(feed.usdPerEur);
  for (const market of parseMarketFeed(feed).values()) {
    for (const card of market.cards) {
      for (const [day, , week] of card.series) {
        const reference = referenceRate(rates, day);
        assert.ok(reference?.day <= day);
        if (week !== null) assert.ok(toUsd(week, reference) > 0);
      }
    }
  }
});

test("ECB conversion uses the rate at or before each snapshot and rejects missing or old rates", () => {
  const rates = parseExchangeRates([["2026-11-26", 1.1], ["2026-11-27", 1.125], ["2026-11-30", 1.075]]);
  assert.deepEqual(referenceRate(rates, "2026-11-29"), { day: "2026-11-27", rate: 1.125 });
  assert.equal(toUsd(200, referenceRate(rates, "2026-11-29")), 225);
  assert.equal(toUsd(200, referenceRate(rates, "2026-12-01")), 215);
  assert.equal(referenceRate(rates, "2026-11-25"), null);
  assert.equal(referenceRate(rates, "2026-12-08"), null);
  assert.equal(toUsd(null, referenceRate(rates, today)), null);
  assert.throws(() => parseExchangeRates([["2026-11-30", 1.1], ["2026-11-30", 1.15]]), /Invalid/);
});

test("completed-sale results include older exact matches while excluding other grades and duplicates", () => {
  const rows = [
    sold("2026-09-01", 2000), sold("2026-11-16", 120), sold("2026-11-25", 110),
    sold("2026-11-30", 130), sold("2026-11-30", 130),
    sold("2026-11-30", 30, sportCard.replace("PSA 10", "PSA 9")),
  ];
  const sales = exactSales(rows, sportCard);
  assert.deepEqual(sales.map(r => r.price), [130, 110, 120, 2000]);
  assert.deepEqual(salesInRange(sales, "all", today), sales);
  assert.deepEqual(salesInRange(sales, "30", today).map(r => r.price), [130, 110, 120]);
  assert.deepEqual(exactSales(rows, sportCard + " /25"), []);
});

test("saved matches support sports card number, player, grade and parallel lookup", () => {
  const matches = localCandidates(new Map(), [
    sold(today, 130), sold(today, 35, sportCard.replace("PSA 10", "PSA 9")),
  ], { name: "Ozzie Albies", number: "0125", variant: "PSA 10" });
  assert.equal(matches.length, 1);
  assert.equal(identityFor(matches[0], "PSA 10"), sportCard);
  assert.equal(cardNumber(" #OP05-119 "), "OP05-119");
  assert.equal(cardNumber("095/069"), "95");
});

test("readable scan text extracts card number and grade and separates a sports print run", () => {
  const pokemon = readCardText("BASIC Umbreon VMAX HP 310\nDark Signal\n215/203");
  assert.deepEqual(pokemon, { name: "Umbreon VMAX", number: "215", variant: "", catalog: "pokemon" });
  const sports = readCardText("TOPPS CHROME\nOZZIE ALBIES\nPSA GEM MT 10\n#125\n01/25");
  assert.deepEqual(sports, { name: "OZZIE ALBIES", number: "125", variant: "PSA 10", catalog: "tracked" });
  const serialOnly = readCardText("TOPPS CHROME\nOZZIE ALBIES\n01/25");
  assert.equal(serialOnly.number, "");
  assert.equal(serialOnly.variant, "Serial numbered");
  const onePiece = readCardText("Monkey D. Luffy\nOP05-119", ["Monkey D. Luffy"]);
  assert.equal(onePiece.number, "OP05-119");
  assert.equal(onePiece.catalog, "tracked");
});

test("USD comps CSV accepts quoted values and deduplicates on repeated import", () => {
  const csv = '\uFEFFcard,date,price,source,url,currency\r\n"2024 Topps, Ozzie",2026-11-30,120.50,"Auction ""A""",https://example.org/lot/1,USD\r\n';
  const [record] = readSoldCsv(csv, today);
  assert.deepEqual(record, { card: "2024 Topps, Ozzie", date: "2026-11-30",
    price: 120.5, source: 'Auction "A"', url: "https://example.org/lot/1", type: "sale" });
  assert.deepEqual(mergeSoldRecords([], [record, record]), [record]);
  assert.deepEqual(mergeSoldRecords([record], [record]), []);
  assert.throws(() => readSoldCsv(csv.replace(",USD", ",EUR"), today), /Check CSV row 2/);
  assert.throws(() => readSoldCsv(csv.replace("2026-11-30", "2026-02-30"), today), /Check CSV row 2/);
  assert.throws(() => readSoldCsv(csv.replace("https://example.org/lot/1", "javascript:alert(1)"), today), /Check CSV row 2/);
  assert.throws(() => readSoldCsv('card,date,price,source\n"malformed', today), /Close all quoted/);
});

test("marketplace links open sold results and only safe sources can be items", () => {
  const links = auctionLinks(sportCard);
  const ebay = new URL(links[0][1]);
  assert.equal(ebay.hostname, "www.ebay.com");
  assert.equal(ebay.searchParams.get("LH_Sold"), "1");
  assert.equal(ebay.searchParams.get("LH_Complete"), "1");
  assert.match(ebay.searchParams.get("_nkw"), /Ozzie Albies.*PSA 10/);
  assert.ok(links.some(([, url]) => url === "https://goldin.co/results"));
  assert.equal(webUrl("javascript:alert(1)"), null);
});

test("a foil image with unreadable name still finds the numbered card for confirmation", async () => {
  const feed = JSON.parse(await readFile(new URL("../public/cardscout/market/market-data.json", import.meta.url), "utf8"));
  const scan = readCardText("your. hand\nRestart\n232/091", ["Mew ex"]);
  assert.equal(scan.name, "");
  assert.equal(scan.number, "232");
  const matches = localCandidates(parseMarketFeed(feed), [], scan);
  assert.ok(matches.some(match => match.name === "Mew ex" && match.edition.includes("Paldean Fates")));
  assert.equal(readCardText("Restart\n232/091", ["Mew ex"], "Mewex").name, "Mew ex");
});

test("one search field reads the typed card number and grade", () => {
  assert.deepEqual(readSearchQuery({ name: "Pikachu #058 PSA 10" }),
    { name: "Pikachu", number: "58", variant: "PSA 10" });
  assert.deepEqual(readSearchQuery({ name: "Shanks OP01-120 CGC 9.5" }),
    { name: "Shanks", number: "OP01-120", variant: "CGC 9.5" });
  assert.deepEqual(readSearchQuery({ name: "232/091" }),
    { name: "", number: "232", variant: "" });
  assert.deepEqual(readSearchQuery({ name: "Ozzie Albies PSA 10", variant: "PSA 9" }),
    { name: "Ozzie Albies", number: "", variant: "PSA 9" });
});

test("a requested grade 9 cannot select saved grade 9.5 sales", () => {
  const records = [
    sold(today, 130, sportCard.replace("PSA 10", "BGS 9.5")),
    sold(today, 110, sportCard.replace("PSA 10", "BGS 9")),
  ];
  const matches = localCandidates(new Map(), records, readSearchQuery({ name: "Ozzie Albies #125 BGS 9" }));
  assert.deepEqual(matches.map(match => match.name), [records[1].card]);
});

test("importing an existing JSON backup loads completed sales and leaves other records out", () => {
  const actual = sold(today, 120);
  const backup = JSON.stringify([actual, { ...actual, type: "owned" }]);
  assert.deepEqual(readSoldBackup(backup, today), [actual]);
  assert.throws(() => readSoldBackup(JSON.stringify([{ ...actual, currency: "EUR" }]), today), /invalid USD/);
});

test("the public entry point contains a search, camera, and sale results", async () => {
  const html = await readFile(new URL("../public/cardscout/market/index.html", import.meta.url), "utf8");
  assert.match(html, /id="card-lookup"/);
  assert.match(html, /id="scan-camera"[^>]+capture="environment"/);
  assert.match(html, /id="sales-range"/);
  assert.match(html, /id="sales-table"/);
  assert.doesNotMatch(html, /id="metrics"|id="movers"|id="calc"|id="market-rankings"/);
});
