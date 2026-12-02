import { localDay, marketHistory, saleHistory } from "./analytics.js";
import { priceChart } from "./chart.js";
import { referenceRate, toUsd, usd } from "./currency.js";
import {
  auctionLinks, exactSales, identityFor, localCandidates, readSearchQuery, salesInRange, webUrl,
} from "./guide-model.js";
import { getPokemon, searchPokemon } from "./pokemon.js";
import { readCardText, scanPhoto } from "./scan.js";

const get = id => document.getElementById(id);
const SALES_PER_PAGE = 20;

function sourceLink(label, url) {
  const link = document.createElement("a");
  link.textContent = label;
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function appendRow(table, values) {
  const row = table.insertRow();
  for (const [index, value] of values.entries()) {
    const cell = row.insertCell();
    if (index === 1 || typeof value === "number") cell.className = "numeric";
    if (value instanceof Node) cell.append(value);
    else cell.textContent = value;
  }
}

function dateLabel(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function formatPrice(value) {
  return value === null ? "—" : usd.format(value);
}

export function makeCardSearch(state, marketReady) {
  const lookup = get("card-lookup");
  const status = get("lookup-status");
  const matches = get("guide-matches");
  const matchPanel = get("matching-cards");
  const resultPanel = get("card-sales");
  const range = get("sales-range");
  const inputs = ["scan-camera", "scan-upload"].map(get);
  const drawSales = priceChart(get("sales-chart"), "USD");
  const drawMarket = priceChart(get("market-chart"), "USD", { daily: true });
  let request = 0;
  let page = 0;
  let selected;
  let lastQuery;
  let scanning = false;

  function renderSales(sales, identity) {
    const visible = salesInRange(sales, range.value);
    const total = visible.length;
    const pages = Math.max(1, Math.ceil(total / SALES_PER_PAGE));
    page = Math.min(page, pages - 1);
    const beginning = page * SALES_PER_PAGE;
    const end = Math.min(beginning + SALES_PER_PAGE, total);
    get("sale-count").textContent = dateLabel(total, "sale");
    get("sales-empty").hidden = total > 0;
    get("sales-empty").textContent = sales.length
      ? "No completed sales in this date range."
      : "No individual completed sales for this match are available in CardScout.";
    get("sales-table-wrap").hidden = !total;
    get("sales-pages").hidden = pages <= 1;
    get("sales-page").textContent = `${beginning + 1}–${end} of ${total}`;
    get("previous-sales").disabled = page === 0;
    get("next-sales").disabled = page >= pages - 1;

    const table = get("sales-table");
    table.replaceChildren();
    for (const sale of visible.slice(beginning, end)) {
      const url = webUrl(sale.url) ?? webUrl(sale.source);
      appendRow(table, [sale.date, usd.format(sale.price), url ? sourceLink(sale.source, url) : sale.source]);
    }

    const history = saleHistory(visible);
    get("completed-history").hidden = history.length === 0;
    const historyRows = get("sales-history-rows");
    historyRows.replaceChildren();
    if (history.length > 0) {
      get("sales-chart").setAttribute("aria-label", `${identity} completed-sale price history in USD`);
      for (const point of history) appendRow(historyRows, [point.date, usd.format(point.price), point.count]);
      drawSales(history);
    }
  }

  function renderMarket(candidate, variant, rates, markets) {
    const tracked = markets.get(candidate.marketId)?.cards.find(card => card.id === candidate.card?.id);
    const raw = !variant || /^(raw|ungraded)$/i.test(variant);
    const card = raw ? tracked ?? candidate.card : null;
    const section = get("market-reference");
    section.hidden = true;
    if (!card) return;
    const [date, day, week, month] = card.series.at(-1);
    const reference = referenceRate(rates, date);
    if (!reference || [day, week, month].every(price => price === null)) return;
    section.hidden = false;
    get("market-reference-date").textContent = `Snapshot ${date} · USD conversion source date ${reference.day}`;
    get("market-day").textContent = formatPrice(toUsd(day, reference));
    get("market-week").textContent = formatPrice(toUsd(week, reference));
    get("market-month").textContent = formatPrice(toUsd(month, reference));

    const today = localDay();
    const endDay = date < today ? today : date;
    const points = salesInRange(marketHistory(card), range.value, endDay)
      .map(point => ({ ...point, price: toUsd(point.price, referenceRate(rates, point.date)) }));
    const priced = points.filter(point => point.price !== null);
    get("market-history").hidden = priced.length === 0;
    const rows = get("market-history-rows");
    rows.replaceChildren();
    if (priced.length) {
      get("market-chart-note").textContent = `${dateLabel(priced.length, "snapshot")} in USD using the exchange rate for each date.`;
      get("market-chart").setAttribute("aria-label", `${candidate.name} historical Cardmarket averages in USD`);
      for (const point of priced) appendRow(rows, [point.date, usd.format(point.price)]);
      drawMarket(points);
    }
  }

  function renderSelection() {
    if (!selected) return;
    const { candidate, variant } = selected;
    const { markets, rates, records } = state();
    const identity = identityFor(candidate, variant);
    const sales = exactSales(records, identity);
    get("result-title").textContent = candidate.name;
    get("result-edition").textContent = candidate.kind === "saved" ? "From saved sales"
      : [candidate.edition, variant, candidate.print].filter(Boolean).join(" · ");
    const image = get("result-image");
    if (candidate.image && image.getAttribute("src") !== candidate.image) {
      image.src = candidate.image;
      image.alt = `${candidate.name} card reference`;
      image.hidden = false;
    } else if (!candidate.image) {
      image.removeAttribute("src");
      image.hidden = true;
    }
    resultPanel.hidden = false;
    get("archive-links").replaceChildren(...auctionLinks(identity).map(([label, url]) => sourceLink(label, url)));
    renderSales(sales, identity);
    renderMarket(candidate, variant, rates, markets);
    get("range-control").hidden = sales.length === 0 && get("market-reference").hidden;
  }

  async function choose(candidate, query) {
    const id = ++request;
    try {
      status.textContent = candidate.kind === "pokemon" ? "Checking the card edition…" : "";
      const detail = candidate.kind === "pokemon" ? await getPokemon(candidate) : candidate;
      if (id !== request) return;
      selected = { candidate: detail, variant: query.variant };
      page = 0;
      range.value = "all";
      status.textContent = "";
      matchPanel.open = false;
      renderSelection();
      resultPanel.scrollIntoView({ block: "nearest" });
      get("result-title").focus({ preventScroll: true });
    } catch {
      if (id === request) status.textContent = "This edition could not be loaded. Try the match again or check the marketplace archives.";
    }
  }

  function drawMatches(candidates, query) {
    matches.replaceChildren();
    get("match-count").textContent = candidates.length ? `(${candidates.length})` : "";
    const archiveQuery = query.name || query.number ? {
      name: query.name || `Card #${query.number}`,
      edition: query.name && query.number ? `#${query.number}` : "",
      caption: "Search marketplaces for these details", kind: "archive",
    } : null;
    for (const candidate of archiveQuery ? [...candidates, archiveQuery] : candidates) {
      const button = document.createElement("button");
      const detail = document.createElement("small");
      button.type = "button";
      button.className = candidate.kind === "archive" ? "guide-match archive-match" : "guide-match";
      button.textContent = candidate.caption ?? candidate.name;
      detail.textContent = [candidate.name !== button.textContent ? candidate.name : "",
        candidate.edition, candidate.subtitle].filter(Boolean).join(" · ");
      button.append(detail);
      button.addEventListener("click", () => choose(candidate, query));
      matches.append(button);
    }
    matchPanel.hidden = !matches.children.length;
    matchPanel.open = !matchPanel.hidden;
  }

  async function search(query, trackedOnly = false) {
    if (!query.name && !query.number) {
      status.textContent = "Enter a card name or number.";
      return;
    }
    lastQuery = { query, trackedOnly };
    const id = ++request;
    selected = undefined;
    resultPanel.hidden = true;
    const initial = state();
    drawMatches(localCandidates(initial.markets, initial.records, query), query);
    const pokemon = !trackedOnly && !/^(OP|ST|EB|PRB)\d{2}-\d{3}$/i.test(query.number)
      && !/\b(topps|panini|bowman|donruss|upper deck|fleer|prizm)\b/i.test(query.name);
    status.textContent = pokemon ? "Searching the Pokémon catalog…" : "";
    let remote = { cards: [], count: 0 };
    let catalogAvailable = true;
    await Promise.all([marketReady, (async () => {
      if (!pokemon) return;
      try {
        remote = await searchPokemon(query);
      } catch {
        catalogAvailable = false;
      }
    })()]);
    if (id !== request) return;
    const current = state();
    const cards = [...localCandidates(current.markets, current.records, query), ...remote.cards];
    drawMatches(cards, query);
    status.textContent = cards.length
      ? "Choose the matching edition and grade."
      : "Check marketplace archives using your search.";
    if (remote.count > remote.cards.length) status.textContent += " Add a card number to narrow matches.";
    if (!catalogAvailable) status.textContent += " Pokémon catalog search is temporarily unavailable.";
  }

  async function scan(event) {
    const input = event.currentTarget;
    const file = input.files[0];
    input.value = "";
    if (!file || scanning) return;
    const scanStatus = get("scan-status");
    const preview = get("scan-preview");
    const text = get("scan-text");
    const id = ++request;
    selected = undefined;
    resultPanel.hidden = true;
    matchPanel.hidden = true;
    status.textContent = "";
    scanning = true;
    inputs.forEach(control => { control.disabled = true; });
    scanStatus.textContent = "Reading the card photo…";
    text.hidden = true;
    preview.hidden = true;
    try {
      const { fullText, heading } = await scanPhoto(file, preview, progress => {
        if (id === request) scanStatus.textContent = `Reading card text · ${progress}%`;
      });
      if (id !== request) return;
      const names = [...state().markets.values()].flatMap(market => market.cards.map(card => card.name));
      const detected = readCardText(fullText, names, heading);
      const foundText = [heading.trim(), fullText.trim()].filter(Boolean).join("\n");
      get("scan-reading").textContent = foundText;
      text.hidden = !foundText;
      for (const field of ["name", "number", "variant"]) lookup.elements.namedItem(field).value = detected[field];
      get("search-filters").open = Boolean(detected.number || detected.variant);
      if (!detected.name && !detected.number) {
        scanStatus.textContent = "Enter the card name or number to search.";
        return;
      }
      scanStatus.textContent = detected.name ? "Check the scanned details and choose your card."
        : "Card number found. Choose the matching edition.";
      await search(detected, detected.catalog === "tracked");
    } catch (error) {
      if (id === request) scanStatus.textContent = error.message || "Enter the card name or try a clearer photo.";
    } finally {
      scanning = false;
      inputs.forEach(control => { control.disabled = false; });
    }
  }

  lookup.addEventListener("submit", event => {
    event.preventDefault();
    get("scan-status").textContent = "";
    const query = readSearchQuery(Object.fromEntries(new FormData(lookup)));
    search(query);
  });
  for (const input of inputs) input.addEventListener("change", scan);
  get("result-image").addEventListener("error", event => { event.currentTarget.hidden = true; });
  range.addEventListener("change", () => {
    page = 0;
    renderSelection();
  });
  get("previous-sales").addEventListener("click", () => {
    page = Math.max(0, page - 1);
    renderSelection();
  });
  get("next-sales").addEventListener("click", () => {
    page++;
    renderSelection();
  });

  return {
    refresh() {
      if (selected) renderSelection();
      else if (lastQuery) search(lastQuery.query, lastQuery.trackedOnly);
    },
  };
}
