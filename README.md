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

## CardScout Market Intelligence

Open `/cardscout/market/` through the CardScout deal board. The public dashboard uses Cardmarket’s downloadable price guides for selected Pokémon, One Piece and Disney Lorcana singles. Cardmarket publishes its [permission for website and app use](https://insight.cardmarket.com/en/Articles/the-state-of-cardmarket-2024) and [sale-average definitions](https://apiv2.cardmarket.com/ws/documentation/API_2.0%3APriceGuide). All public prices are EUR. The ranking compares the most recent 7-day average with the 30-day average. The chart plots the 7-day average for each saved source date. History grows with daily refreshes.

Run `python3 scripts/update_cardscout_market.py` to refresh the public snapshot. It downloads one official guide per game and keeps up to a year of daily averages for the product IDs in `scripts/cardscout_market_products.json`. Re-running the same snapshot is safe. Failed downloads or invalid guides leave the last good file in place. The daily refresh publishes this snapshot on the existing Render static site.

My collection uses the browser’s existing `cardscout-market-v1` records and JSON backups. Its USD charts and estimates use your own completed sales. No personal records are sent to the data feed or the storefront.
