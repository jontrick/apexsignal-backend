const axios = require("axios");
const { sentimentCache, TICKERS } = require("./store");
const logger = require("./logger");

// Simple keyword sentiment scorer
// Returns score 0-100 (50 = neutral, >65 = bullish, <35 = bearish)
function scoreHeadlines(headlines, ticker) {
  const BULLISH_WORDS = [
    "beat", "surge", "soar", "rally", "breakout", "upgrade", "record",
    "growth", "profit", "revenue", "contract", "deal", "partnership",
    "ai", "innovation", "launch", "expansion", "bullish", "buy",
  ];
  const BEARISH_WORDS = [
    "miss", "fall", "drop", "crash", "downgrade", "loss", "decline",
    "lawsuit", "investigation", "fraud", "delay", "concern", "warning",
    "sell", "short", "bearish", "risk", "debt", "accounting",
  ];

  if (!headlines.length) return 50;

  let score = 50;
  let weight = 0;

  headlines.forEach((h, i) => {
    const text = (h.title + " " + (h.description || "")).toLowerCase();
    const recency = 1 / (i + 1); // more recent = higher weight
    let delta = 0;

    BULLISH_WORDS.forEach(w => { if (text.includes(w)) delta += 3; });
    BEARISH_WORDS.forEach(w => { if (text.includes(w)) delta -= 3; });

    // Volume signal: more articles = more attention
    score += delta * recency;
    weight += recency;
  });

  // Normalise to 0-100
  return Math.min(100, Math.max(0, Math.round(score)));
}

// Fetch news for a ticker from NewsAPI
async function fetchTickerSentiment(ticker) {
  const apiKey = process.env.NEWS_API_KEY;

  if (!apiKey || apiKey === "your-newsapi-key-here") {
    // Return realistic simulated sentiment if no key
    const base = { PLTR:88, RBRK:79, SOUN:82, HOOD:71, IONQ:69,
                   SMCI:48, CELH:58, NVDA:91, TSLA:65, META:74,
                   AAPL:70, MSFT:72, AMD:68, COIN:73, CRWD:77 };
    const noise = Math.floor(Math.random() * 8) - 4;
    return {
      ticker,
      score: Math.min(100, Math.max(0, (base[ticker] || 60) + noise)),
      articleCount: Math.floor(Math.random() * 20) + 5,
      topHeadline: `Simulated sentiment for ${ticker} — connect NewsAPI for live data`,
      source: "simulated",
    };
  }

  try {
    const companyNames = {
      PLTR:"Palantir", RBRK:"Rubrik", SOUN:"SoundHound", HOOD:"Robinhood",
      IONQ:"IonQ", SMCI:"Super Micro", CELH:"Celsius", NVDA:"Nvidia",
      TSLA:"Tesla", META:"Meta", AAPL:"Apple", MSFT:"Microsoft",
      AMD:"AMD", COIN:"Coinbase", CRWD:"CrowdStrike",
    };

    const query = encodeURIComponent(`${ticker} OR "${companyNames[ticker] || ticker}" stock`);
    const url = `https://newsapi.org/v2/everything?q=${query}&sortBy=publishedAt&pageSize=20&language=en&apiKey=${apiKey}`;
    const { data } = await axios.get(url, { timeout: 8000 });

    const articles = data.articles || [];
    const score = scoreHeadlines(articles, ticker);

    const result = {
      ticker,
      score,
      articleCount: articles.length,
      topHeadline: articles[0]?.title || "No recent news",
      topUrl: articles[0]?.url || null,
      source: "newsapi",
      fetchedAt: new Date().toISOString(),
    };

    sentimentCache.set(`sentiment_${ticker}`, result);
    return result;
  } catch (err) {
    logger.warn(`NewsAPI failed for ${ticker}: ${err.message}`);
    return { ticker, score: 50, articleCount: 0, topHeadline: "Unable to fetch", source: "error" };
  }
}

// Fetch all tickers (respects NewsAPI rate limits)
async function fetchAllSentiment() {
  logger.info("Starting sentiment scrape for all tickers...");
  const results = {};

  for (const ticker of TICKERS) {
    const cached = sentimentCache.get(`sentiment_${ticker}`);
    if (cached) { results[ticker] = cached; continue; }

    results[ticker] = await fetchTickerSentiment(ticker);
    // Rate limit: 100 req/day free tier — space them out
    await new Promise(r => setTimeout(r, 1200));
  }

  logger.info(`Sentiment updated for ${Object.keys(results).length} tickers`);
  return results;
}

// Get sentiment for one or all tickers
async function getSentiment(ticker = null) {
  if (ticker) {
    const cached = sentimentCache.get(`sentiment_${ticker}`);
    return cached || fetchTickerSentiment(ticker);
  }
  return fetchAllSentiment();
}

module.exports = { getSentiment, fetchTickerSentiment, fetchAllSentiment };
