import { dayNumber } from "./analytics.js";
import { cardNumber, searchText } from "./guide-model.js";

const CARDS = "https://api.tcgdex.net/v2/en/cards";
const SAFE_ID = /^[a-z0-9]+(?:[.-][a-z0-9]+)+$/i;

async function tcgdex(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`TCGdex returned HTTP ${response.status}`);
  return response.json();
}

export async function searchPokemon({ name, number }) {
  const url = new URL(CARDS);
  if (name) url.searchParams.set("name", name.toLowerCase());
  else url.searchParams.set("localId", cardNumber(number));
  const response = await tcgdex(url);
  if (!Array.isArray(response)) throw new Error("Unexpected Pokémon catalog response");

  const list = response.filter(card => SAFE_ID.test(card?.id) && typeof card.name === "string"
    && typeof card.localId === "string" && (!number || cardNumber(card.localId) === cardNumber(number)));
  const query = searchText(name);
  list.sort((a, b) => Number(searchText(b.name) === query) - Number(searchText(a.name) === query));
  return {
    count: list.length,
    cards: list.slice(0, 15).map(card => ({
      kind: "pokemon",
      id: card.id,
      name: card.name,
      number: card.localId,
      edition: `#${card.localId} · Set ${card.id.slice(0, -(card.localId.length + 1))}`,
    })),
  };
}

export async function getPokemon(candidate) {
  if (!SAFE_ID.test(candidate.id)) throw new Error("Invalid Pokémon card identifier");
  const card = await tcgdex(`${CARDS}/${candidate.id}`);
  if (card.id !== candidate.id || typeof card.set?.name !== "string"
    || cardNumber(card.localId) !== cardNumber(candidate.number)) throw new Error("Pokémon card details are unavailable");
  const prices = card.pricing?.cardmarket;
  const date = prices?.updated?.slice(0, 10);
  const hasPrice = prices?.unit === "EUR" && Number.isSafeInteger(prices.idProduct)
    && Number.isFinite(dayNumber(date));
  const market = hasPrice ? {
    id: prices.idProduct,
    series: [[date, ...["avg1", "avg7", "avg30"].map(key => Number.isFinite(prices[key]) && prices[key] > 0 ? prices[key] : null)]],
  } : undefined;
  const print = Array.isArray(card.variants_detailed) && card.variants_detailed.find(
    item => item?.thirdParty?.cardmarket === market?.id && item.type === "holo");
  const image = typeof card.image === "string" && /^https:\/\/assets\.tcgdex\.net(?:\/[a-z0-9]+(?:[.-][a-z0-9]+)*)+$/i.test(card.image)
    ? `${card.image}/low.webp`
    : null;
  return {
    ...candidate, edition: `${card.set.name} · ${card.localId}`, subtitle: card.rarity ?? "",
    card: market, marketId: "pokemon", print: print ? "Holo" : "", image,
  };
}
