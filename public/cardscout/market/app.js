import {
  MARKET_LABELS, collectionHistory, collectionStats, localDay, marketHistory,
  parseMarketFeed, rankMarket, resaleProfit, validRecord, withinRange,
} from "./analytics.js";
import { priceChart } from "./chart.js";

const get = id => document.getElementById(id);
const storageKey = "cardscout-market-v1";
const eur = new Intl.NumberFormat("en-US", { style: "currency", currency: "EUR" });
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat("en-US", {
  style: "percent", signDisplay: "exceptZero", maximumFractionDigits: 1,
});
const publicationTime = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
});
const drawMarketChart = priceChart(get("market-chart"), "EUR", { daily: true });
const drawCollectionChart = priceChart(get("collection-chart"), "USD");

let markets = new Map();
let records = [];
try {
  const data = JSON.parse(localStorage.getItem(storageKey) || "[]");
  if (Array.isArray(data)) records = data.filter(record => validRecord(record));
} catch {
  get("status").textContent = "Saved records could not be read.";
}

function tableRow(grid, values) {
  const row = grid.insertRow();
  for (const value of values) {
    const cell = row.insertCell();
    if (value instanceof Node) cell.append(value);
    else cell.textContent = value;
  }
  return row;
}

function emptyRow(grid, columns, message) {
  const row = tableRow(grid, [message]);
  row.cells[0].colSpan = columns;
  row.cells[0].className = "empty-cell";
}

function price(value, format) {
  return value === null ? "—" : format.format(value);
}

function changeLabel(change) {
  const span = document.createElement("span");
  span.className = change > 0 ? "up" : change < 0 ? "down" : "";
  span.textContent = change === null ? "—" : percent.format(change / 100);
  return span;
}

function setOptions(select, items, placeholder) {
  select.replaceChildren(...items.map(([value, label]) => new Option(label, value)));
  if (items.length === 0) select.add(new Option(placeholder, ""));
  select.disabled = items.length === 0;
}

function renderChart(prefix, points, draw, formatter, message) {
  const canvas = get(`${prefix}-chart`);
  const empty = get(`${prefix}-chart-empty`);
  const series = get(`${prefix}-series`);
  const table = get(`${prefix}-points`);
  const hasPrices = points.some(point => point.price !== null);
  canvas.hidden = !hasPrices;
  series.hidden = !hasPrices;
  empty.hidden = hasPrices;
  empty.textContent = message;
  table.replaceChildren();
  if (!hasPrices) return;
  for (const point of points) {
    const values = [point.date, price(point.price, formatter)];
    if (point.count !== undefined) values.push(point.count);
    tableRow(table, values);
  }
  draw(points);
}

function selectedMarket() {
  return markets.get(get("market-game").value);
}

function renderMarketChart() {
  const market = selectedMarket();
  const card = market?.cards.find(item => item.id === Number(get("market-card").value));
  if (!card) return;
  get("card-identity").textContent = `${card.edition} · Cardmarket #${card.id}`;
  const [snapshot, day, week, month] = card.series.at(-1);
  get("market-day").textContent = price(day, eur);
  get("market-week").textContent = price(week, eur);
  get("market-month").textContent = price(month, eur);
  const points = withinRange(marketHistory(card), snapshot, Number(get("market-range").value));
  const samples = points.filter(point => point.price !== null).length;
  const history = samples === 1 ? "One saved snapshot. The chart grows with each daily update."
    : `${samples} saved snapshots in this range.`;
  get("market-chart-note").textContent = `Cardmarket’s 7-day average sale price in EUR. Snapshot dates use Cardmarket’s calendar. ${history}`;
  get("market-chart").setAttribute("aria-label", `${card.name} · ${card.edition}, historical sale prices in euros`);
  renderChart("market", points, drawMarketChart, eur, "No 7-day sale averages for this card in the selected range.");
}

function renderMarketRankings() {
  const market = selectedMarket();
  if (!market) return;
  const grid = get("market-rankings");
  const ranked = rankMarket(market.cards, get("market-search").value, get("market-order").value);
  grid.replaceChildren();
  get("ranking-count").textContent = `${ranked.length} of ${market.cards.length} tracked cards`;
  if (ranked.length === 0) {
    emptyRow(grid, 5, "No ranked cards match these filters.");
    return;
  }
  ranked.forEach(({ card, week, month, change }, index) => {
    const button = document.createElement("button");
    const detail = document.createElement("small");
    button.type = "button";
    button.className = "card-button";
    button.textContent = card.name;
    detail.textContent = card.edition;
    button.append(detail);
    button.addEventListener("click", () => {
      get("market-card").value = String(card.id);
      renderMarketChart();
      const control = get("market-card");
      control.focus({ preventScroll: true });
      control.scrollIntoView({ block: "nearest" });
    });
    tableRow(grid, [index + 1, button, price(week, eur), price(month, eur), changeLabel(change)]);
  });
}

function renderMarket() {
  const market = selectedMarket();
  if (!market) return;
  setOptions(get("market-card"), market.cards.map(card => [card.id, `${card.name} · ${card.edition}`]), "");
  const asOf = new Date(market.updatedAt);
  const stale = Date.now() - asOf.getTime() > 48 * 3_600_000;
  get("feed-status").textContent = `${stale ? "Last saved" : "Updated"} ${publicationTime.format(asOf)}${stale ? " · refresh overdue" : ""}`;
  get("feed-status").classList.toggle("stale", stale);
  renderMarketChart();
  renderMarketRankings();
}

async function loadMarket() {
  get("retry-market").hidden = true;
  get("feed-status").textContent = "Loading market data…";
  try {
    const response = await fetch("/cardscout/market/market-data.json", {
      cache: "no-cache", signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) throw new Error(`Feed returned HTTP ${response.status}`);
    markets = parseMarketFeed(await response.json());
    setOptions(get("market-game"), Array.from(markets.keys(), id => [id, MARKET_LABELS[id]]), "");
    renderMarket();
  } catch {
    get("feed-status").textContent = "Market data is temporarily unavailable.";
    get("retry-market").hidden = false;
    get("market-chart-empty").textContent = "Price history will appear when market data loads.";
    const grid = get("market-rankings");
    grid.replaceChildren();
    emptyRow(grid, 5, "Rankings will appear when market data loads.");
  }
}

let groups = new Map();
function renderCollectionChart() {
  const sales = groups.get(get("collection-card").value)?.sales ?? [];
  const all = collectionHistory(sales);
  const range = get("collection-range").value;
  const points = range === "all" ? all : withinRange(all, localDay(), Number(range));
  get("collection-chart-note").textContent = points.length
    ? `Daily median of your completed sales in USD · ${points.length} ${points.length === 1 ? "sale date" : "sale dates"} in this range.`
    : "Daily median of the completed sales you record.";
  renderChart("collection", points, drawCollectionChart, usd, all.length
    ? "No sold comps for this card in the selected range." : "Add a sold comp to start charting prices.");
}

function renderRecords() {
  const grid = get("records");
  const term = get("search").value.trim().toLowerCase();
  grid.replaceChildren();
  records.forEach((record, index) => {
    if (!record.card.toLowerCase().includes(term)) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "delete-record";
    button.textContent = "Delete";
    button.setAttribute("aria-label", `Delete record for ${record.card}`);
    button.addEventListener("click", () => {
      if (window.confirm("Delete this record?")) {
        records.splice(index, 1);
        saveRecords();
      }
    });
    tableRow(grid, [record.card, record.type === "sale" ? "Sold comp" : "Owned card",
      record.date, usd.format(record.price), record.source, button]);
  });
  if (!grid.rows.length) emptyRow(grid, 6, term ? "No records match this search." : "No collection records yet.");
}

function renderCollection() {
  const stats = collectionStats(records);
  groups = stats.groups;
  const metrics = [
    ["Total purchase cost", usd.format(stats.cost)],
    ["Value of priced cards", stats.covered ? usd.format(stats.value) : "—"],
    ["Gain on priced cards", stats.covered ? usd.format(stats.gain) : "—"],
    ["Cards with recent comps", stats.covered],
  ];
  get("metrics").replaceChildren(...metrics.map(([label, value]) => {
    const tile = document.createElement("div");
    const name = document.createElement("dt");
    const amount = document.createElement("dd");
    name.textContent = label;
    amount.textContent = value;
    tile.append(name, amount);
    return tile;
  }));

  const select = get("collection-card");
  const selected = select.value;
  const cards = Array.from(groups, ([key, value]) => [key, value.name]);
  cards.sort((a, b) => a[1].localeCompare(b[1]));
  setOptions(select, cards, "No sold comps");
  if (groups.has(selected)) select.value = selected;
  renderCollectionChart();

  const grid = get("movers");
  grid.replaceChildren();
  for (const mover of stats.movers) {
    tableRow(grid, [mover.name, usd.format(mover.current), changeLabel(mover.change), `${mover.recent} / ${mover.prior}`]);
  }
  if (!stats.movers.length) emptyRow(grid, 4, "No cards have enough sales in both periods.");
  renderRecords();
}

function saveRecords() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(records));
    get("status").textContent = "Saved in this browser.";
  } catch {
    get("status").textContent = "Browser storage is unavailable. Export a backup to keep these records.";
  }
  renderCollection();
}

get("retry-market").addEventListener("click", loadMarket);
get("market-game").addEventListener("change", renderMarket);
get("market-card").addEventListener("change", renderMarketChart);
get("market-range").addEventListener("change", renderMarketChart);
get("market-order").addEventListener("change", renderMarketRankings);
get("market-search").addEventListener("input", renderMarketRankings);
get("collection-card").addEventListener("change", renderCollectionChart);
get("collection-range").addEventListener("change", renderCollectionChart);
get("search").addEventListener("input", renderRecords);

const entry = get("entry");
const recordDate = entry.elements.namedItem("date");
recordDate.max = localDay();
recordDate.addEventListener("focus", () => { recordDate.max = localDay(); });
entry.addEventListener("submit", event => {
  event.preventDefault();
  const record = Object.fromEntries(new FormData(entry));
  record.price = Number(record.price);
  if (!validRecord(record)) {
    get("status").textContent = "Check the record details and date.";
    return;
  }
  records.push(record);
  saveRecords();
  entry.reset();
});

get("calc").addEventListener("submit", event => {
  event.preventDefault();
  const values = new FormData(event.currentTarget);
  const numbers = Object.fromEntries(Array.from(values, ([key, value]) => [key, Number(value)]));
  get("profit").textContent = `Estimated net profit ${usd.format(resaleProfit(numbers))}`;
});

get("export").addEventListener("click", () => {
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(new Blob([JSON.stringify(records, null, 2)], { type: "application/json" }));
  anchor.download = "cardscout-backup.json";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
});

get("import").addEventListener("change", async event => {
  const input = event.currentTarget;
  const file = input.files[0];
  if (!file) return;
  input.disabled = true;
  try {
    const backup = JSON.parse(await file.text());
    if (!Array.isArray(backup) || !backup.every(record => validRecord(record))) {
      throw new Error("Invalid record");
    }
    if (window.confirm("Replace your current records with this backup?")) {
      records = backup;
      saveRecords();
    }
  } catch {
    get("status").textContent = "Could not import this backup. Your current records are still available.";
  } finally {
    input.value = "";
    input.disabled = false;
  }
});

renderCollection();
loadMarket();
