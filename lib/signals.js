const { getPrices } = require("./prices");
const { getSentiment } = require("./sentiment");
const { signalCache } = require("./store");
const logger = require("./logger");

// Anchor pattern definitions with historical returns
const ANCHORS = {
  "NVDA-Phase2": { ref:"NVIDIA Phase 2", ret:340, tf:"9-14mo" },
  "CRWD-Early":  { ref:"CrowdStrike Early", ret:180, tf:"6-10mo" },
  "COIN-Cycle":  { ref:"Coinbase Cycle", ret:210, tf:"4-8mo" },
  "NVDA-Early":  { ref:"NVIDIA Early", ret:520, tf:"18-36mo" },
  "SENTI-Spike": { ref:"Social Surge", ret:95, tf:"1-3mo" },
  "PTON-Risk":   { ref:"Peloton Risk", ret:-60, tf:"varies" },
  "CAUTIONARY":  { ref:"Cautionary", ret:-40, tf:"varies" },
};

// Static fundamentals per ticker (would come from financial API in prod)
const FUNDAMENTALS = {
  PLTR: { arr:"+38% YoY", margin:"16%", pattern:"NVDA-Phase2", bias:"LONG" },
  RBRK: { arr:"+48% YoY", margin:"-8%", pattern:"CRWD-Early", bias:"LONG" },
  SOUN: { arr:"+82% YoY", margin:"-34%", pattern:"SENTI-Spike", bias:"LONG" },
  HOOD: { arr:"+24% YoY", margin:"11%", pattern:"COIN-Cycle", bias:"LONG" },
  IONQ: { arr:"+95% YoY", margin:"-180%", pattern:"NVDA-Early", bias:"LONG" },
  SMCI: { arr:"+14% YoY", margin:"6%", pattern:"CAUTIONARY", bias:"AVOID" },
  CELH: { arr:"-4% YoY", margin:"12%", pattern:"PTON-Risk", bias:"WATCH" },
  NVDA: { arr:"+122% YoY", margin:"55%", pattern:"NVDA-Phase2", bias:"LONG" },
  TSLA: { arr:"-1% YoY", margin:"8%", pattern:"CAUTIONARY", bias:"WATCH" },
  META: { arr:"+22% YoY", margin:"38%", pattern:"NVDA-Phase2", bias:"LONG" },
  AAPL: { arr:"+6% YoY", margin:"26%", pattern:"NVDA-Phase2", bias:"WATCH" },
  MSFT: { arr:"+16% YoY", margin:"43%", pattern:"NVDA-Phase2", bias:"LONG" },
  AMD:  { arr:"+10% YoY", margin:"14%", pattern:"CRWD-Early", bias:"WATCH" },
  COIN: { arr:"+108% YoY", margin:"46%", pattern:"COIN-Cycle", bias:"LONG" },
  CRWD: { arr:"+33% YoY", margin:"75%", pattern:"CRWD-Early", bias:"LONG" },
};

// Calculate momentum score from price change (simulated or real)
function calcMomentumScore(priceChange30d) {
  // Map -20% to +20% change → 0-100 score
  return Math.min(100, Math.max(0, Math.round(50 + priceChange30d * 2.5)));
}

// Composite signal score
function calcCompositeScore(sentiment, momentum, bias) {
  const biasMultiplier = bias === "LONG" ? 1.0 : bias === "WATCH" ? 0.85 : 0.5;
  const raw = (sentiment * 0.5 + momentum * 0.5) * biasMultiplier;
  return Math.min(100, Math.max(0, Math.round(raw)));
}

// Score all tickers and return ranked signal list
async function scoreAllSignals() {
  logger.info("Scoring signals...");

  const [prices, allSentiment] = await Promise.all([
    getPrices(),
    getSentiment(),
  ]);

  const signals = [];

  for (const [ticker, fund] of Object.entries(FUNDAMENTALS)) {
    const price = prices[ticker] || 0;
    const sentimentData = allSentiment[ticker] || { score: 50 };

    // Simulate 30d momentum (replace with real 30d price delta from Polygon)
    const momentum30d = (Math.random() - 0.4) * 20;
    const momentumScore = calcMomentumScore(momentum30d);

    const compositeScore = calcCompositeScore(
      sentimentData.score,
      momentumScore,
      fund.bias
    );

    signals.push({
      ticker,
      price,
      sentiment: sentimentData.score,
      momentum: momentumScore,
      score: compositeScore,
      bias: fund.bias,
      pattern: fund.pattern,
      anchor: ANCHORS[fund.pattern] || null,
      fundamentals: {
        arr: fund.arr,
        margin: fund.margin,
      },
      topHeadline: sentimentData.topHeadline,
      articleCount: sentimentData.articleCount,
      lastUpdated: new Date().toISOString(),
    });
  }

  // Sort by score descending, AVOID at bottom
  signals.sort((a, b) => {
    if (a.bias === "AVOID" && b.bias !== "AVOID") return 1;
    if (b.bias === "AVOID" && a.bias !== "AVOID") return -1;
    return b.score - a.score;
  });

  signalCache.set("signals", signals);
  logger.info(`Signal scoring complete — top pick: ${signals[0]?.ticker} (${signals[0]?.score})`);
  return signals;
}

async function getSignals(forceRefresh = false) {
  const cached = signalCache.get("signals");
  if (cached && !forceRefresh) return cached;
  return scoreAllSignals();
}

module.exports = { getSignals, scoreAllSignals, FUNDAMENTALS, ANCHORS };
