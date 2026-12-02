import { parseMarketFeed, validRecord } from "./analytics.js";
import { parseExchangeRates } from "./currency.js";
import { mergeSoldRecords, readSoldBackup, readSoldCsv } from "./guide-model.js";
import { makeCardSearch } from "./value-guide.js";

const storageKey = "cardscout-market-v1";
let markets = new Map();
let rates = [];
let records = [];

try {
  const cached = JSON.parse(localStorage.getItem(storageKey) || "[]");
  if (Array.isArray(cached)) records = cached.filter(record => validRecord(record));
} catch {
  // The public catalog stays available when browser storage cannot be read.
}

async function loadMarket() {
  try {
    const response = await fetch("/cardscout/market/market-data.json", {
      cache: "no-cache", signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return;
    const data = await response.json();
    rates = parseExchangeRates(data.usdPerEur);
    markets = parseMarketFeed(data);
  } catch {
    // Lookups can continue with saved sales and marketplace links.
  }
}

const { refresh } = makeCardSearch(() => ({ markets, rates, records }), loadMarket());

document.getElementById("comp-import").addEventListener("change", async event => {
  const input = event.currentTarget;
  const file = input.files[0];
  if (!file) return;
  input.disabled = true;
  const status = document.getElementById("comp-import-status");
  try {
    if (file.size > 2 * 1024 * 1024) throw new Error("Choose a file under 2 MB.");
    const text = await file.text();
    const imported = /\.json$/i.test(file.name) ? readSoldBackup(text) : readSoldCsv(text);
    const additional = mergeSoldRecords(records, imported);
    if (!additional.length) {
      status.textContent = "All sales in this file are already saved.";
      return;
    }
    records = records.concat(additional);
    try {
      localStorage.setItem(storageKey, JSON.stringify(records));
      status.textContent = `Imported ${additional.length} completed ${additional.length === 1 ? "sale" : "sales"}.`;
    } catch {
      status.textContent = "Sales loaded for this session. Browser storage could not save them.";
    }
    refresh();
  } catch (error) {
    status.textContent = error.message || "The sale file could not be imported.";
  } finally {
    input.value = "";
    input.disabled = false;
  }
});
