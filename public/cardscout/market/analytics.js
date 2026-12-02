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

function median(prices) {
  prices.sort((a, b) => a - b);
  return (prices[Math.floor((prices.length - 1) / 2)] + prices[Math.floor(prices.length / 2)]) / 2;
}

export function saleHistory(sales) {
  const days = new Map();
  for (const { date, price } of sales) {
    if (!days.has(date)) days.set(date, []);
    days.get(date).push(price);
  }
  return Array.from(days, ([date, prices]) => ({
    date, price: median(prices), count: prices.length,
  })).sort((a, b) => a.date.localeCompare(b.date));
}
