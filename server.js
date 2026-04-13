require("dotenv").config();
const express = require("express");
const cors = require("cors");
const logger = require("./lib/logger");
const routes = require("./api/routes");
const { startCronJobs } = require("./cron/jobs");
const { scoreAllSignals } = require("./lib/signals");
const { fetchPolygonPrices } = require("./lib/prices");

const app = express();
const PORT = process.env.PORT || 3001;

// ── Middleware ────────────────────────────────────────────────
app.use(cors({
  origin: [
    process.env.FRONTEND_URL || "http://localhost:3000",
    "http://localhost:3000",
    /\.vercel\.app$/,  // Allow all Vercel preview URLs
  ],
  methods: ["GET", "POST"],
  allowedHeaders: ["Content-Type", "Authorization"],
}));

app.use(express.json({ limit: "1mb" }));

// Request logging
app.use((req, res, next) => {
  logger.info(`${req.method} ${req.path}`);
  next();
});

// ── Routes ────────────────────────────────────────────────────
app.use("/api", routes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: "Route not found" });
});

// Error handler
app.use((err, req, res, next) => {
  logger.error(`Unhandled error: ${err.message}`);
  res.status(500).json({ error: "Internal server error" });
});

// ── Startup ───────────────────────────────────────────────────
async function start() {
  app.listen(PORT, () => {
    logger.info(`\n🚀 ApexSignal backend running on port ${PORT}`);
    logger.info(`   Health: http://localhost:${PORT}/api/health`);
    logger.info(`   Prices: http://localhost:${PORT}/api/prices`);
    logger.info(`   Signals: http://localhost:${PORT}/api/signals`);
    logger.info(`   Portfolio: http://localhost:${PORT}/api/portfolio\n`);
  });

  // Initial data load on startup
  logger.info("Loading initial data...");
  try {
    await fetchPolygonPrices();
    logger.info("✓ Prices loaded");
    await scoreAllSignals();
    logger.info("✓ Signals scored");
  } catch (err) {
    logger.warn(`Startup data load partial: ${err.message}`);
  }

  // Start background jobs
  startCronJobs();
}

start();
