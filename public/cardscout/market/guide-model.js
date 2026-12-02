import { MARKET_LABELS, localDay, validRecord, withinRange } from "./analytics.js";

export function searchText(value) {
  return String(value ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function cardNumber(value) {
  const text = String(value ?? "").trim().replace(/^#\s*/, "").split("/")[0].trim().toUpperCase();
  return /^\d+$/.test(text) ? text.replace(/^0+(?=\d)/, "") : text;
}

const GRADE = /\b(PSA|BGS|CGC|SGC)\s*[: -]?\s*(10(?:\.0)?|[1-9](?:\.[05])?)(?![\w.])/i;
const NUMBER = /\b(?:OP|ST|EB|PRB)\d{2}-\d{3}\b|(?:#|\bNo\.)\s*([A-Z0-9]+(?:-[A-Z0-9]+)*(?:\/\d+)?)/i;

export function readSearchQuery({ name: input = "", number = "", variant = "" }) {
  let name = input.trim();
  const inlineGrade = name.match(GRADE);
  if (inlineGrade) name = name.replace(inlineGrade[0], " ");
  const inlineNumber = name.match(NUMBER);
  if (inlineNumber) name = name.replace(inlineNumber[0], " ");
  const numberOnly = /^(?:[A-Z]{0,6})\d{1,4}(?:\/\d{1,4})?$/i.test(name.trim()) ? name.trim() : "";
  return {
    name: numberOnly ? "" : name.replace(/\s+/g, " ").replace(/^[\s,·]+|[\s,·]+$/g, ""),
    number: cardNumber(number.trim() || inlineNumber?.[1] || inlineNumber?.[0] || numberOnly),
    variant: variant.trim() || (inlineGrade ? `${inlineGrade[1].toUpperCase()} ${Number(inlineGrade[2])}` : ""),
  };
}

function hasTerms(value, query) {
  const text = searchText(value);
  return searchText(query).split(" ").every(term => text.includes(term));
}

function hasNumber(value, number) {
  if (!number) return true;
  const tokens = String(value).match(/[a-z0-9]+(?:-[a-z0-9]+)*/gi) ?? [];
  return tokens.some(token => cardNumber(token) === cardNumber(number));
}

function gradeKey(value) {
  const grade = value.match(GRADE);
  return grade ? `${grade[1].toUpperCase()} ${Number(grade[2])}` : "";
}

function hasVariant(value, query) {
  const grade = gradeKey(query);
  if (grade && gradeKey(value) !== grade) return false;
  return hasTerms(value, query.replace(GRADE, ""));
}

export function localCandidates(markets, records, query) {
  const candidates = [];
  const identities = new Set();
  for (const record of records) {
    if (record.type !== "sale") continue;
    const key = searchText(record.card);
    if (identities.has(key) || !hasTerms(record.card, query.name)
      || !hasNumber(record.card, query.number) || !hasVariant(record.card, query.variant)) continue;
    identities.add(key);
    candidates.push({ name: record.card.trim(), edition: "Saved sales", kind: "saved" });
  }

  for (const [marketId, { cards }] of markets) {
    for (const card of cards) {
      const label = `${card.name} ${card.edition} ${card.id}`;
      if (!hasTerms(label, query.name) || !hasNumber(label, query.number)) continue;
      candidates.push({
        name: card.name, edition: card.edition,
        subtitle: MARKET_LABELS[marketId], kind: "market", card, marketId,
      });
    }
  }
  return candidates;
}

export function identityFor(selection, variant) {
  if (selection.kind === "saved") return selection.name;
  return [selection.name, selection.edition, variant].filter(Boolean).join(" · ");
}

function saleKey(record) {
  return JSON.stringify([
    searchText(record.card), record.date, record.price, record.url || searchText(record.source),
  ]);
}

export function exactSales(records, identity) {
  const key = searchText(identity);
  const seen = new Set();
  return records.filter(record => {
    if (record.type !== "sale" || searchText(record.card) !== key || seen.has(saleKey(record))) return false;
    seen.add(saleKey(record));
    return true;
  }).sort((a, b) => b.date.localeCompare(a.date));
}

export function salesInRange(sales, range, endDay = localDay()) {
  return range === "all" ? sales : withinRange(sales, endDay, Number(range));
}

export function webUrl(value) {
  try {
    const url = new URL(value);
    if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {
    // A short source name is valid without a URL.
  }
  return null;
}

export function auctionLinks(identity) {
  const ebay = new URL("https://www.ebay.com/sch/i.html");
  ebay.search = new URLSearchParams({
    _nkw: identity.replace(/[·]/g, " ").replace(/\s+/g, " ").trim(),
    LH_Sold: "1", LH_Complete: "1", _sop: "13",
  });
  return [
    ["eBay sold listings", ebay.href],
    ["eBay Product Research", "https://www.ebay.com/sh/research"],
    ["Fanatics Collect sales", "https://sales-history.fanaticscollect.com/"],
    ["PSA auction results", "https://www.psacard.com/auctionprices"],
    ["Heritage auction archives", "https://sports.ha.com/auction-archives.zx"],
    ["Goldin auction results", "https://goldin.co/results"],
  ];
}

function csvRows(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  let closed = false;

  for (let index = 0; index <= text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index++;
      } else if (char === '"') {
        quoted = false;
        closed = true;
      } else if (char === undefined) {
        throw new Error("Close all quoted fields");
      } else field += char;
      continue;
    }
    const endOfRow = char === "\r" || char === "\n" || char === undefined;
    if (char === "," || endOfRow) {
      row.push(field);
      field = "";
      closed = false;
      if (endOfRow) {
        if (row.some(value => value.trim())) rows.push(row);
        row = [];
        if (char === "\r" && text[index + 1] === "\n") index++;
      }
    } else if (char === '"' && !field && !closed) {
      quoted = true;
    } else if (char === '"' || closed) {
      throw new Error("Check CSV quoting");
    } else field += char;
  }
  return rows;
}

export function readSoldCsv(text, today = localDay()) {
  const [headers = [], ...rows] = csvRows(text.replace(/^\uFEFF/, ""));
  const names = headers.map(value => value.trim().toLowerCase());
  const required = ["card", "date", "price", "source"];
  if (!required.every(name => names.includes(name)) || new Set(names).size !== names.length || !rows.length) {
    throw new Error("Use card, date, price and source headers, with at least one sale");
  }
  return rows.map((cells, index) => {
    const get = name => cells[names.indexOf(name)]?.trim() ?? "";
    const price = get("price");
    const currency = get("currency").toUpperCase();
    const url = get("url");
    const record = { card: get("card"), date: get("date"), price: Number(price), source: get("source"), type: "sale" };
    if (url) record.url = webUrl(url);
    if (cells.length !== names.length || !/^\d+(\.\d{1,2})?$/.test(price) || (currency && currency !== "USD")
      || (url && !record.url) || !validRecord(record, today) || record.card.length > 250
      || record.source.length > 300) {
      throw new Error(`Check CSV row ${index + 2}: use a completed USD sale and YYYY-MM-DD date`);
    }
    return record;
  });
}

export function readSoldBackup(text, today = localDay()) {
  const rows = JSON.parse(text.replace(/^\uFEFF/, ""));
  if (!Array.isArray(rows)) throw new Error("Choose a CardScout JSON backup.");
  const sales = rows.filter(row => row?.type === "sale");
  if (!sales.length) throw new Error("This backup has no completed sales.");
  return sales.map(row => {
    if (!validRecord(row, today) || (row.currency && String(row.currency).toUpperCase() !== "USD")
      || row.card.length > 250 || row.source.length > 300 || (row.url && !webUrl(row.url))) {
      throw new Error("The backup includes an invalid USD sale.");
    }
    const { card, date, price, source, type } = row;
    return row.url ? { card, date, price, source, type, url: webUrl(row.url) } : { card, date, price, source, type };
  });
}

export function mergeSoldRecords(records, imported) {
  const existing = new Set(records.filter(row => row.type === "sale").map(saleKey));
  const added = [];
  for (const row of imported) {
    const key = saleKey(row);
    if (existing.has(key)) continue;
    existing.add(key);
    added.push(row);
  }
  return added;
}
