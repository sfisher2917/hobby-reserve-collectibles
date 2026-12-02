const DAY = 86_400_000;
export const MARKET_LABELS = Object.freeze({
  pokemon: "Pokémon",
  "one-piece": "One Piece",
  lorcana: "Disney Lorcana",
});

export function dayNumber(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time / DAY : NaN;
}

export function localDay(now = new Date()) {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function isPrice(value) {
  return Number.isFinite(value) && value > 0;
}

export function parseMarketFeed(feed) {
  if (feed?.version !== 1 || !Array.isArray(feed.markets) || feed.markets.length === 0) {
    throw new Error("Market feed has an unsupported format");
  }
  const markets = new Map();
  for (const market of feed.markets) {
    if (!market || !Object.hasOwn(MARKET_LABELS, market.id) || markets.has(market.id)
      || typeof market.updatedAt !== "string" || !Number.isFinite(Date.parse(market.updatedAt))
      || !Array.isArray(market.cards)
      || market.cards.length === 0) {
      throw new Error("Market feed has an invalid market");
    }
    const cardIds = new Set();
    for (const card of market.cards) {
      if (!Number.isSafeInteger(card?.id) || card.id < 1 || cardIds.has(card.id)
        || typeof card.name !== "string" || typeof card.edition !== "string"
        || !Array.isArray(card.series) || card.series.length === 0) {
        throw new Error("Market feed has an invalid card");
      }
      cardIds.add(card.id);
      let lastDay = -Infinity;
      for (const point of card.series) {
        const day = dayNumber(point?.[0]);
        if (!Array.isArray(point) || point.length !== 4 || !Number.isFinite(day)
          || day <= lastDay || !point.slice(1).every(price => price === null || isPrice(price))) {
          throw new Error("Market feed has an invalid price history");
        }
        lastDay = day;
      }
      if (card.series.at(-1)[0] !== market.updatedAt.slice(0, 10)) {
        throw new Error("Market feed has mismatched publication dates");
      }
    }
    markets.set(market.id, market);
  }
  return markets;
}

export function rankMarket(cards, query, order) {
  const term = query.trim().toLowerCase();
  const rows = [];
  for (const card of cards) {
    if (!`${card.name} ${card.edition} ${card.id}`.toLowerCase().includes(term)) continue;
    const [, , week, month] = card.series.at(-1);
    const change = isPrice(week) && isPrice(month) ? (week / month - 1) * 100 : null;
    if (order === "value" ? !isPrice(month) : change === null) continue;
    rows.push({ card, week, month, change });
  }
  return rows.sort((a, b) => {
    const primary = order === "value" ? b.month - a.month
      : order === "low" ? a.change - b.change : b.change - a.change;
    return primary || a.card.name.localeCompare(b.card.name) || a.card.id - b.card.id;
  });
}

export function withinRange(points, endDay, days) {
  const end = dayNumber(endDay);
  return points.filter(point => {
    const age = end - dayNumber(point.date);
    return age >= 0 && age < days;
  });
}

export function marketHistory(card) {
  return card.series.map(([date, , week]) => ({ date, price: week }));
}

export function validRecord(record, today = localDay()) {
  return Boolean(record && typeof record.card === "string" && record.card.trim()
    && ["sale", "owned"].includes(record.type) && typeof record.source === "string"
    && record.source.trim() && isPrice(record.price) && dayNumber(record.date) <= dayNumber(today));
}

function cardKey(name) {
  return name.trim().toLowerCase();
}

function median(prices) {
  prices.sort((a, b) => a - b);
  return (prices[Math.floor((prices.length - 1) / 2)] + prices[Math.floor(prices.length / 2)]) / 2;
}

export function collectionStats(rows, today = localDay()) {
  const groups = new Map();
  for (const row of rows) {
    if (row.type !== "sale") continue;
    const key = cardKey(row.card);
    if (!groups.has(key)) groups.set(key, { name: row.card.trim(), sales: [] });
    groups.get(key).sales.push(row);
  }

  const recentPrices = new Map();
  const movers = [];
  for (const [key, { name, sales }] of groups) {
    const recent = withinRange(sales, today, 30);
    if (recent.length === 0) continue;
    const current = median(recent.map(row => row.price));
    recentPrices.set(key, current);
    if (recent.length < 2) continue;
    const prior = withinRange(sales, today, 60).filter(row => dayNumber(today) - dayNumber(row.date) >= 30);
    if (prior.length < 2) continue;
    movers.push({
      name,
      current,
      change: (current / median(prior.map(row => row.price)) - 1) * 100,
      recent: recent.length,
      prior: prior.length,
    });
  }
  movers.sort((a, b) => b.change - a.change || a.name.localeCompare(b.name));

  let cost = 0;
  let value = 0;
  let pricedCost = 0;
  let covered = 0;
  for (const row of rows) {
    if (row.type !== "owned") continue;
    cost += row.price;
    const estimate = recentPrices.get(cardKey(row.card));
    if (estimate === undefined) continue;
    value += estimate;
    pricedCost += row.price;
    covered++;
  }
  return { groups, movers, cost, value, gain: value - pricedCost, covered };
}

export function collectionHistory(sales) {
  const days = new Map();
  for (const { date, price } of sales) {
    if (!days.has(date)) days.set(date, []);
    days.get(date).push(price);
  }
  return Array.from(days, ([date, prices]) => ({
    date, price: median(prices), count: prices.length,
  })).sort((a, b) => a.date.localeCompare(b.date));
}

export function resaleProfit({ cost, sale, fee, other }) {
  return sale * (1 - fee / 100) - cost - other;
}
