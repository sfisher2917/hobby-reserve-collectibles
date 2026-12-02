import { collectionHistory, localDay, marketHistory, withinRange } from "./analytics.js";
import { priceChart } from "./chart.js";
import { referenceRate, toUsd, usd } from "./currency.js";
import { auctionLinks, cardNumber, exactSales, identityFor, localCandidates, valueFromSales, webUrl } from "./guide-model.js";
import { getPokemon, searchPokemon } from "./pokemon.js";
import { readCardText, scanPhoto } from "./scan.js";

const get = id => document.getElementById(id);

function sourceLink(label, url) {
  const link = document.createElement("a");
  link.textContent = label;
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function addCells(table, values) {
  const row = table.insertRow();
  for (const value of values) {
    const cell = row.insertCell();
    if (value instanceof Node) cell.append(value);
    else cell.textContent = value;
  }
}

function marketFor(selection, markets) {
  const tracked = markets.get(selection.marketId)?.cards.find(card => card.id === selection.card?.id);
  return tracked ?? selection.card;
}

function snapshotUsd(card, rates) {
  if (!card) return null;
  const [date, day, week, month] = card.series.at(-1);
  const reference = referenceRate(rates, date);
  return {
    date, reference, day: toUsd(day, reference), week: toUsd(week, reference), month: toUsd(month, reference),
  };
}

function unitPrice(value) {
  return value === null ? "—" : usd.format(value);
}

export function makePriceGuide(state) {
  const lookup = get("card-lookup");
  const matches = get("guide-matches");
  const option = get("guide-confirm");
  const valuePanel = get("guide-value");
  const status = get("lookup-status");
  const valueChart = priceChart(get("guide-chart"), "USD");
  const inputs = ["scan-camera", "scan-upload"].map(get);
  let sequence = 0;
  let selection = null;
  let priced = null;
  let scanning = false;

  function renderResult() {
    if (!priced) return;
    const { markets, rates, records } = state();
    const { card, variant } = priced;
    const identity = identityFor(card, variant);
    const saved = exactSales(records, identity);
    const estimate = valueFromSales(saved);
    const raw = !variant || /^(raw|ungraded)$/i.test(variant);
    const market = raw ? marketFor(card, markets) : null;
    const snapshot = snapshotUsd(market, rates);
    const baseline = snapshot?.week ?? snapshot?.month ?? snapshot?.day ?? null;
    get("value-identity").textContent = identity;
    get("value-price").textContent = unitPrice(estimate?.price ?? baseline);
    get("value-method").textContent = estimate
      ? `Median of ${estimate.count} exact-match saved ${estimate.count === 1 ? "sale" : "sales"} in the last 90 days.`
      : baseline !== null
        ? `Cardmarket ${snapshot.week !== null ? "7-day" : snapshot.month !== null ? "30-day" : "1-day"} average sale price for this print, as of ${snapshot.date}.`
        : "A price appears when an exact completed sale or a published sale average is available.";
    valuePanel.hidden = false;

    const stats = get("value-averages");
    stats.hidden = baseline === null;
    if (snapshot) {
      for (const period of ["day", "week", "month"]) {
        get(`value-${period}`).textContent = unitPrice(snapshot[period]);
      }
    }
    get("value-fx").hidden = baseline === null;
    if (snapshot?.reference) {
      get("value-fx").textContent = `Cardmarket reference · ECB rate ${snapshot.reference.day} · US$${snapshot.reference.rate} per €1`;
    }

    const rows = get("value-sales");
    rows.replaceChildren();
    get("value-sales-empty").hidden = Boolean(saved.length);
    get("value-sales-table").hidden = !saved.length;
    for (const sale of saved.slice(0, 12)) {
      const url = webUrl(sale.url) ?? webUrl(sale.source);
      addCells(rows, [sale.date, usd.format(sale.price), url ? sourceLink(sale.source, url) : sale.source]);
    }
    get("archive-links").replaceChildren(...auctionLinks(identity).map(([label, url]) => sourceLink(label, url)));

    const marketPoints = market ? marketHistory(market)
      .map(point => ({ ...point, price: toUsd(point.price, referenceRate(rates, point.date)) })) : [];
    const privatePoints = withinRange(collectionHistory(saved), localDay(), 365);
    const history = privatePoints.length ? privatePoints : marketPoints;
    const usable = history.filter(point => point.price !== null);
    const canvas = get("guide-chart");
    canvas.hidden = usable.length === 0;
    get("guide-history-note").textContent = usable.length === 0
      ? "Add an exact completed sale to start the price history."
      : privatePoints.length ? "Daily median of your exact-match sales in the last year."
        : `Cardmarket’s 7-day sale averages in USD · ${usable.length} saved ${usable.length === 1 ? "snapshot" : "snapshots"}.`;
    get("guide-history-data").hidden = usable.length === 0;
    get("guide-history-rows").replaceChildren();
    if (usable.length) {
      canvas.setAttribute("aria-label", `${identity} price history in US dollars`);
      for (const point of usable) addCells(get("guide-history-rows"), [point.date, usd.format(point.price)]);
      valueChart(history);
    }
  }

  function showIdentity(candidate, variant) {
    selection = { card: candidate, variant };
    option.hidden = false;
    get("confirm-name").textContent = identityFor(candidate, variant);
    get("confirm-edition").textContent = [candidate.subtitle, candidate.print].filter(Boolean).join(" · ");
    const image = get("confirm-image");
    image.hidden = !candidate.image;
    if (candidate.image) {
      image.src = candidate.image;
      image.alt = `${candidate.name} reference card`;
    } else {
      image.removeAttribute("src");
    }
  }

  function resultButton(candidate, query) {
    const button = document.createElement("button");
    const detail = document.createElement("small");
    button.className = "guide-match";
    button.type = "button";
    button.textContent = candidate.name;
    detail.textContent = [candidate.edition, candidate.subtitle].filter(Boolean).join(" · ");
    button.append(detail);
    button.addEventListener("click", async () => {
      const id = ++sequence;
      selection = null;
      priced = null;
      option.hidden = true;
      valuePanel.hidden = true;
      const options = Array.from(matches.querySelectorAll("button"));
      options.forEach(control => { control.disabled = true; });
      try {
        status.textContent = candidate.kind === "pokemon" ? "Checking the exact Pokémon edition…" : "";
        const confirmed = candidate.kind === "pokemon" ? await getPokemon(candidate) : candidate;
        if (id !== sequence) return;
        status.textContent = "";
        showIdentity(confirmed, query.variant);
        get("show-card-value").focus({ preventScroll: true });
        option.scrollIntoView({ block: "nearest" });
      } catch {
        if (id !== sequence) return;
        status.textContent = "The catalog could not verify this edition. Try again or use your entered details.";
      } finally {
        options.forEach(control => { control.disabled = false; });
      }
    });
    return button;
  }

  async function search() {
    const query = Object.fromEntries(Array.from(new FormData(lookup), ([key, value]) => [key, value.trim()]));
    query.number = cardNumber(query.number);
    if (!query.name && !query.number) {
      status.textContent = "Enter a card name or number.";
      return;
    }
    const id = ++sequence;
    selection = null;
    priced = null;
    option.hidden = true;
    valuePanel.hidden = true;
    matches.replaceChildren();
    status.textContent = "Searching for matching cards…";
    const { markets, records } = state();
    const local = localCandidates(markets, records, query).slice(0, 15);
    let remote = { cards: [], count: 0 };
    let remoteError = false;
    if (query.catalog === "pokemon" && !/^(OP|ST|EB|PRB)\d{2}-\d{3}$/i.test(query.number)) {
      try {
        remote = await searchPokemon(query);
      } catch {
        remoteError = true;
      }
    }
    if (id !== sequence) return;
    const typed = {
      name: query.name, edition: query.number ? `#${query.number}` : "",
      subtitle: "Use these details to check your sales and open marketplace searches",
      kind: "typed",
    };
    for (const candidate of [...local, ...remote.cards]) matches.append(resultButton(candidate, query));
    if (query.name) {
      const custom = resultButton(typed, query);
      custom.classList.add("typed-match");
      custom.firstChild.textContent = "Use entered details";
      matches.append(custom);
    }
    const count = local.length + remote.cards.length;
    status.textContent = count
      ? `Choose the exact card (${count} ${count === 1 ? "match" : "matches"} shown).${remote.count > 15 ? " Add a card number to narrow the results." : ""}`
      : query.name ? "Choose the entered details to check your sales and compare marketplace results."
        : "Enter the card name to help match the scanned number.";
    if (remoteError) status.textContent += " Pokémon catalog search is temporarily unavailable.";
  }

  async function identify(event) {
    const input = event.currentTarget;
    const file = input.files[0];
    input.value = "";
    if (!file || scanning) return;
    const scanStatus = get("scan-status");
    const preview = get("scan-preview");
    const text = get("scan-text");
    scanning = true;
    inputs.forEach(control => { control.disabled = true; });
    scanStatus.textContent = "Loading the scan engine and reading the photo…";
    text.hidden = true;
    preview.hidden = true;
    try {
      const { fullText, heading } = await scanPhoto(file, preview, progress => {
        scanStatus.textContent = `Reading card text · ${progress}%`;
      });
      const stateNow = state();
      const names = [...stateNow.markets.values()].flatMap(market => market.cards.map(card => card.name));
      const detected = readCardText(fullText, names, heading);
      const foundText = [heading.trim(), fullText.trim()].filter(Boolean).join("\n");
      get("scan-reading").textContent = foundText;
      text.hidden = !foundText;
      for (const field of ["name", "number", "variant", "catalog"]) lookup.elements.namedItem(field).value = detected[field];
      if (detected.name || detected.number) {
        scanStatus.textContent = detected.name
          ? "Review the scan details, then choose the exact card from the matches."
          : "Card number detected. Confirm the name and edition from the matches.";
        await search();
      } else {
        scanStatus.textContent = "Enter the card name. Scan text is available below when the photo contains readable details.";
      }
    } catch (error) {
      scanStatus.textContent = error.message || "The scan could not finish. Search by card name or choose another photo.";
    } finally {
      scanning = false;
      inputs.forEach(control => { control.disabled = false; });
    }
  }

  lookup.addEventListener("submit", event => {
    event.preventDefault();
    search();
  });
  for (const input of inputs) input.addEventListener("change", identify);
  lookup.elements.namedItem("variant").addEventListener("input", event => {
    if (selection) showIdentity(selection.card, event.currentTarget.value.trim());
  });
  get("show-card-value").addEventListener("click", () => {
    if (!selection) return;
    priced = selection;
    renderResult();
    get("value-identity").focus({ preventScroll: true });
    valuePanel.scrollIntoView({ block: "nearest" });
  });
  get("value-add-sale").addEventListener("click", () => {
    if (!priced) return;
    const entry = get("entry");
    entry.elements.namedItem("type").value = "sale";
    const field = entry.elements.namedItem("card");
    field.value = identityFor(priced.card, priced.variant);
    field.focus();
  });

  return renderResult;
}
