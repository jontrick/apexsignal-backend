const axios = require("axios");
const { priceCache, TICKERS } = require("./store");
const logger = require("./logger");

// Fallback base prices if Polygon is unavailable / key not set
const FALLBACK = {
  PLTR:22, RBRK:68, SOUN:8.4, HOOD:19, IONQ:11.2, SMCI:42,
  CELH:38, NVDA:875, TSLA:172, META:512, AAPL:195, MSFT:418,
  AMD:165, COIN:235, CRWD:310,
};

// Simulate realistic price drift when no live feed
function simulatePrices() {
  const current = priceCache.get("prices") || { ...FALLBACK };
  const updated = {};
  Object.entries(current).forEach(([k, v]) => {
    const drift = (Math.random() - 0.495) * v * 0.002;
    updated[k] = Math.max(0.01, parseFloat((v + drift).toFixed(2)));
  });
  priceCache.set("prices", updated);
  return updated;
}

// Fetch real quotes from Polygon.io
// Free tier: 5 req/min, 15-min delay on stocks
async function fetchPolygonPrices() {
  const apiKey = process.env.POLYGON_API_KEY;
  if (!apiKey || apiKey === "your-polygon-key-here") {
    logger.warn("Polygon key not set — using simulated prices");
    return simulatePrices();
  }

  try {
    // Polygon snapshot endpoint — all tickers in one call
    const symbols = TICKERS.join(",");
    const url = `https://api.polygon.io/v2/snapshot/locale/us/markets/stocks/tickers?tickers=${symbols}&apiKey=${apiKey}`;
    const { data } = await axios.get(url, { timeout: 8000 });

    if (!data?.tickers?.length) throw new Error("Empty Polygon response");

    const prices = {};
    data.tickers.forEach(t => {
      prices[t.ticker] = parseFloat(t.day?.c || t.prevDay?.c || FALLBACK[t.ticker] || 0);
    });

    // Fill any missing tickers with fallback
    TICKERS.forEach(k => { if (!prices[k]) prices[k] = FALLBACK[k]; });

    priceCache.set("prices", prices);
    logger.info(`Prices updated via Polygon: ${Object.keys(prices).length} tickers`);
    return prices;
  } catch (err) {
    logger.warn(`Polygon fetch failed (${err.message}) — falling back to simulation`);
    return simulatePrices();
  }
}

// Get current prices (from cache or fresh fetch)
async function getPrices(forceRefresh = false) {
  const cached = priceCache.get("prices");
  if (cached && !forceRefresh) return cached;
  return fetchPolygonPrices();
}

// Get single ticker price
async function getPrice(ticker) {
  const prices = await getPrices();
  return prices[ticker] ?? FALLBACK[ticker] ?? null;
}

module.exports = { getPrices, getPrice, fetchPolygonPrices, FALLBACK };
