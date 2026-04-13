const cron = require("node-cron");
const { fetchPolygonPrices } = require("../lib/prices");
const { fetchAllSentiment } = require("../lib/sentiment");
const { scoreAllSignals } = require("../lib/signals");
const { evaluateAndTrade } = require("../lib/trading");
const logger = require("../lib/logger");

function startCronJobs() {
  // ── Every 60 seconds: refresh prices ───────────────────────
  cron.schedule("* * * * *", async () => {
    try {
      await fetchPolygonPrices();
    } catch (err) {
      logger.error(`Price cron error: ${err.message}`);
    }
  });

  // ── Every 15 minutes: refresh sentiment (respects NewsAPI limits) ──
  cron.schedule("*/15 * * * *", async () => {
    try {
      logger.info("Running sentiment scrape...");
      await fetchAllSentiment();
    } catch (err) {
      logger.error(`Sentiment cron error: ${err.message}`);
    }
  });

  // ── Every hour: rescore all signals ────────────────────────
  cron.schedule("0 * * * *", async () => {
    try {
      logger.info("Rescoring signals...");
      await scoreAllSignals();
    } catch (err) {
      logger.error(`Signal cron error: ${err.message}`);
    }
  });

  // ── Every 4 hours (market hours only): evaluate + auto-trade ──
  // Runs at 9am, 1pm, 5pm Sydney time (UTC+10/11)
  cron.schedule("0 23,3,7 * * 1-5", async () => {
    try {
      logger.info("Running autonomous trade evaluation...");
      const result = await evaluateAndTrade();
      if (result.actions.length > 0) {
        logger.info(`Auto-trade actions: ${JSON.stringify(result.actions)}`);
      } else {
        logger.info("No trade actions taken this cycle");
      }
    } catch (err) {
      logger.error(`Trade evaluation cron error: ${err.message}`);
    }
  });

  logger.info("✓ Cron jobs started: prices(1m), sentiment(15m), signals(1h), trades(4h)");
}

module.exports = { startCronJobs };
