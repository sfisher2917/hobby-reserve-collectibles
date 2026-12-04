import { access, cp, mkdir, readFile } from "node:fs/promises";
import { parseMarketFeed } from "../public/cardscout/market/analytics.js";
import { parseExchangeRates } from "../public/cardscout/market/currency.js";

const publicDir = new URL("../public/", import.meta.url);
const requiredFiles = [
  "index.html", "styles.css", "app.js", "catalog.js", "details.js", "photos.js", "inventory-api.js",
  "cardscout/index.html", "cardscout/app.js", "cardscout/engine.js", "cardscout/data.js",
  "cardscout/photos.js", "cardscout/style.css", "cardscout/hobby-reserve.css",
  "cardscout/market/index.html", "cardscout/market/app.js", "cardscout/market/chart.js",
  "cardscout/market/style.css", "cardscout/market/value-guide.js", "cardscout/market/guide-model.js",
  "cardscout/market/pokemon.js", "cardscout/market/scan.js", "assets/hobby-reserve-mark.svg", "assets/hobby-reserve-icon.svg", "assets/hobby-reserve-wordmark.svg",
  "assets/cardscout-mark.svg", "assets/cardscout-icon.svg", "assets/cardscout-wordmark.svg",
];
await Promise.all(requiredFiles.map(name => access(new URL(name, publicDir))));
const snapshot = await readFile(new URL("cardscout/market/market-data.json", publicDir), "utf8");
const marketData = JSON.parse(snapshot);
parseMarketFeed(marketData);
parseExchangeRates(marketData.usdPerEur);
console.log("Static storefront and CardScout market data validated.");

const dist = new URL("../dist/", import.meta.url);
await mkdir(dist, { recursive: true });
await cp(publicDir, dist, { recursive: true });
