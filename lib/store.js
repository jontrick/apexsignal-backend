const NodeCache = require("node-cache");

// ── Price cache (60s TTL) ────────────────────────────────────────
const priceCache = new NodeCache({ stdTTL: 60, checkperiod: 10 });

// ── Sentiment cache (15min TTL) ──────────────────────────────────
const sentimentCache = new NodeCache({ stdTTL: 900, checkperiod: 60 });

// ── Signal scores cache (1hr TTL) ────────────────────────────────
const signalCache = new NodeCache({ stdTTL: 3600, checkperiod: 120 });

// ── Sandbox portfolio state (persistent in-memory) ───────────────
// In production you'd swap this for a database (Supabase free tier)
let sandboxState = {
  cash: 1000.00,
  positions: [],        // { ticker, shares, entry, thesis, openedAt }
  tradeLog: [],         // { type, ticker, shares, price, pnl, fee, time, thesis }
  startValue: 1000.00,
  lastUpdated: new Date().toISOString(),
};

// ── Tracked tickers ───────────────────────────────────────────────
const TICKERS = ["PLTR", "RBRK", "SOUN", "HOOD", "IONQ", "SMCI", "CELH",
                  "NVDA", "TSLA", "META", "AAPL", "MSFT", "AMD", "COIN", "CRWD"];

module.exports = {
  priceCache,
  sentimentCache,
  signalCache,
  sandboxState,
  TICKERS,
  getSandbox: () => sandboxState,
  updateSandbox: (update) => {
    sandboxState = { ...sandboxState, ...update, lastUpdated: new Date().toISOString() };
    return sandboxState;
  },
};
