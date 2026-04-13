const express = require("express");
const axios = require("axios");
const router = express.Router();

const { getPrices, getPrice } = require("../lib/prices");
const { getSentiment } = require("../lib/sentiment");
const { getSignals } = require("../lib/signals");
const { executeBuy, executeSell, evaluateAndTrade, getPortfolioSummary } = require("../lib/trading");
const logger = require("../lib/logger");

// ── Health check ──────────────────────────────────────────────
router.get("/health", (req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// ── Prices ────────────────────────────────────────────────────
// GET /api/prices          → all tracked tickers
// GET /api/prices/:ticker  → single ticker
router.get("/prices", async (req, res) => {
  try {
    const prices = await getPrices();
    res.json({ prices, timestamp: new Date().toISOString() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/prices/:ticker", async (req, res) => {
  try {
    const price = await getPrice(req.params.ticker.toUpperCase());
    if (!price) return res.status(404).json({ error: "Ticker not found" });
    res.json({ ticker: req.params.ticker.toUpperCase(), price });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Sentiment ─────────────────────────────────────────────────
// GET /api/sentiment           → all tickers
// GET /api/sentiment/:ticker   → single ticker
router.get("/sentiment", async (req, res) => {
  try {
    const data = await getSentiment();
    res.json({ sentiment: data, timestamp: new Date().toISOString() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/sentiment/:ticker", async (req, res) => {
  try {
    const data = await getSentiment(req.params.ticker.toUpperCase());
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Signals ───────────────────────────────────────────────────
// GET /api/signals             → scored + ranked signal list
// GET /api/signals?refresh=1   → force rescore
router.get("/signals", async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === "1";
    const signals = await getSignals(forceRefresh);
    res.json({ signals, count: signals.length, timestamp: new Date().toISOString() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Portfolio ─────────────────────────────────────────────────
// GET  /api/portfolio          → full portfolio summary
// POST /api/portfolio/buy      → open a position
// POST /api/portfolio/sell     → close a position
// POST /api/portfolio/evaluate → trigger autonomous trade evaluation
router.get("/portfolio", async (req, res) => {
  try {
    const summary = await getPortfolioSummary();
    res.json(summary);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/portfolio/buy", async (req, res) => {
  try {
    const { ticker, allocationPct, thesis } = req.body;
    if (!ticker || !allocationPct) {
      return res.status(400).json({ error: "ticker and allocationPct required" });
    }
    const result = await executeBuy(
      ticker.toUpperCase(),
      parseFloat(allocationPct),
      thesis || ""
    );
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/portfolio/sell", async (req, res) => {
  try {
    const { ticker, reason } = req.body;
    if (!ticker) return res.status(400).json({ error: "ticker required" });
    const result = await executeSell(ticker.toUpperCase(), reason || "Manual close");
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/portfolio/evaluate", async (req, res) => {
  try {
    logger.info("Manual trade evaluation triggered via API");
    const result = await evaluateAndTrade();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Anthropic AI proxy ────────────────────────────────────────
// POST /api/chat  → proxies to Anthropic, keeps API key server-side
router.post("/chat", async (req, res) => {
  try {
    const { messages, system, max_tokens = 600 } = req.body;
    if (!messages?.length) return res.status(400).json({ error: "messages required" });

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey || apiKey === "sk-ant-your-key-here") {
      return res.status(503).json({ error: "Anthropic API key not configured" });
    }

    const payload = {
      model: "claude-sonnet-4-20250514",
      max_tokens,
      messages,
    };
    if (system) payload.system = system;

    const { data } = await axios.post(
      "https://api.anthropic.com/v1/messages",
      payload,
      {
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        timeout: 30000,
      }
    );

    res.json(data);
  } catch (err) {
    logger.error(`AI proxy error: ${err.message}`);
    const status = err.response?.status || 500;
    res.status(status).json({ error: err.response?.data || err.message });
  }
});

// ── AI trade recommendations ──────────────────────────────────
// POST /api/recommendations → Claude generates trade calls based on live signals
router.post("/recommendations", async (req, res) => {
  try {
    const [signals, summary] = await Promise.all([
      getSignals(),
      getPortfolioSummary(),
    ]);

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey || apiKey === "sk-ant-your-key-here") {
      return res.status(503).json({ error: "Anthropic API key not configured" });
    }

    const prompt = `You are an AI trading analyst for a paper trading sandbox.
Portfolio: $${summary.cash.toFixed(2)} cash, ${summary.stats.tradesOpen} open positions.
Open positions: ${summary.positions.map(p => `${p.ticker}@$${p.entry}(${p.pctChange >= 0 ? "+" : ""}${p.pctChange?.toFixed(1)}%)`).join(", ") || "none"}.
Live signals (scored): ${signals.slice(0, 8).map(s => `${s.ticker}(score:${s.score},bias:${s.bias})`).join(", ")}.

Generate exactly 3 trade recommendations. Return ONLY valid JSON array, no markdown:
[{"ticker":"X","action":"BUY","allocation":15,"entry":0,"target":0,"stop":0,"timeframe":"X weeks","rationale":"2-3 sentences","confidence":75}]
allocation is % of available cash (5-25). Use live prices approx: ${signals.slice(0,8).map(s=>`${s.ticker}:$${s.price}`).join(",")}`;

    const { data } = await axios.post(
      "https://api.anthropic.com/v1/messages",
      { model:"claude-sonnet-4-20250514", max_tokens:800, messages:[{ role:"user", content:prompt }] },
      { headers:{ "x-api-key":apiKey, "anthropic-version":"2023-06-01", "content-type":"application/json" }, timeout:30000 }
    );

    const text = data.content?.map(b => b.text || "").join("") || "[]";
    const recs = JSON.parse(text.replace(/```json|```/g, "").trim());
    res.json({ recommendations: recs, generatedAt: new Date().toISOString() });
  } catch (err) {
    logger.error(`Recommendations error: ${err.message}`);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
