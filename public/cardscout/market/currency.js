import { dayNumber } from "./analytics.js";

export const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function parseExchangeRates(entries) {
  if (!Array.isArray(entries) || entries.length === 0) throw new Error("USD reference rates are unavailable");
  let previous = -Infinity;
  for (const entry of entries) {
    const day = dayNumber(entry?.[0]);
    if (!Array.isArray(entry) || entry.length !== 2 || !Number.isFinite(day) || day <= previous
      || !Number.isFinite(entry[1]) || entry[1] <= 0) throw new Error("Invalid USD reference rate");
    previous = day;
  }
  return entries;
}

export function referenceRate(rates, date) {
  const target = dayNumber(date);
  if (!Number.isFinite(target)) return null;
  for (let index = rates.length - 1; index >= 0; index--) {
    const [day, rate] = rates[index];
    const age = target - dayNumber(day);
    if (age > 7) break;
    if (age >= 0) return { day, rate };
  }
  return null;
}

export function toUsd(amount, reference) {
  if (!Number.isFinite(amount) || amount <= 0 || !reference) return null;
  return amount * reference.rate;
}
