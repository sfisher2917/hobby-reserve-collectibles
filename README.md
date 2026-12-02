# Hobby Reserve Collectibles

Premium black/gold storefront, eBay checkout and public CardScout catalog.

## Production eBay inventory

See [PRODUCTION-INVENTORY.md](PRODUCTION-INVENTORY.md) for credentials and data handling. The active architecture retrieves listings on website requests and details on item clicks. It has no saved catalog fallback. The old scheduled GitHub snapshot workflow and exporter CLI are retired.

- Public storefront: https://hobby-reserve-collectibles.onrender.com
- Production API: https://hobby-reserve-inventory-api.onrender.com
- API credentials belong only in the API service's protected Render environment.
- Seller authorization is required before real listings can be displayed. A healthy API is not evidence of a connected eBay account.
- All checkout remains on eBay; no payment processor is added.

## Development

`npm test` runs storefront/CardScout tests and Python integration tests. `npm run build` validates and copies public assets into dist. Render static hosting publishes public; the free API runs `python3 api/server.py` on the platform PORT.

CardScout is separate from the eBay seller integration. It retains its existing branding, researched retailer catalog, filters and visitor-local watchlists. No eBay inventory is stored in those watchlists.

Public-repository Render sources need explicit manual deployment. Verify terminal live status and HTTP behavior before claiming publication. See the data-handling document for historical snapshot retention limits.

## CardScout Card Search

Open `/cardscout/market/` from the CardScout deal board. Search by card or player name, card number and grade. On a phone, **Scan card** opens the camera. **Upload photo** reads an image already on the device. The pinned [Tesseract.js](https://github.com/naptha/tesseract.js) worker processes the photo locally. [TCGdex](https://tcgdex.dev/rest) supplies Pokémon catalog identities for matching.

Choose the exact edition and grade to see its available completed sales in newest-first order. The sales table defaults to all dates and supports 30 days, 90 days and a year. The chart plots the daily median of the matching sales. Support for marketplace research is through direct eBay sold searches, eBay Seller Hub Product Research, and auction archive links.

Tracked cards and eligible Pokémon prints can also show Cardmarket's 1-, 7- and 30-day sale averages and recorded price history. The source publishes [website reuse permission](https://insight.cardmarket.com/en/Articles/the-state-of-cardmarket-2024) and [sale average definitions](https://apiv2.cardmarket.com/ws/documentation/API_2.0%3APriceGuide). Public guide values are displayed in USD using the [ECB reference rate](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html) on or before each data date.

The daily refresh runs `python3 scripts/update_cardscout_market.py` to update the authorized public snapshot and exchange rates. It keeps up to one year of daily published averages for the tracked product IDs. Exact sale records come from the browser's existing `cardscout-market-v1` data or an imported USD CSV or CardScout JSON backup. CSV columns are `card,date,price,source` with optional `url,currency`.
