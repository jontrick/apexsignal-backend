const { getSandbox, updateSandbox } = require("./store");
const { getPrice } = require("./prices");
const { getSignals } = require("./signals");
const logger = require("./logger");

const FEE_RATE = 0.001; // 0.1% per trade

// ── Execute a BUY ─────────────────────────────────────────────────
async function executeBuy(ticker, allocationPct, thesis = "") {
  const sandbox = getSandbox();

  // Check not already holding
  if (sandbox.positions.find(p => p.ticker === ticker)) {
    return { success: false, reason: `Already holding ${ticker}` };
  }

  const price = await getPrice(ticker);
  if (!price) return { success: false, reason: `No price for ${ticker}` };

  const spend = sandbox.cash * (allocationPct / 100);
  if (spend < 5) return { success: false, reason: "Insufficient cash" };

  const fee = parseFloat((spend * FEE_RATE).toFixed(2));
  const totalCost = spend + fee;
  if (totalCost > sandbox.cash) return { success: false, reason: "Insufficient cash including fee" };

  const shares = parseFloat((spend / price).toFixed(6));
  const entry = parseFloat(price.toFixed(2));

  const newPosition = {
    ticker,
    shares,
    entry,
    thesis,
    openedAt: new Date().toISOString(),
    allocationPct,
  };

  const logEntry = {
    type: "BUY",
    ticker,
    shares,
    price: entry,
    fee,
    value: parseFloat(spend.toFixed(2)),
    thesis,
    time: new Date().toLocaleTimeString(),
    timestamp: new Date().toISOString(),
  };

  updateSandbox({
    cash: parseFloat((sandbox.cash - totalCost).toFixed(2)),
    positions: [...sandbox.positions, newPosition],
    tradeLog: [...sandbox.tradeLog, logEntry],
  });

  logger.info(`BUY ${shares} ${ticker} @ $${entry} (alloc ${allocationPct}%, fee $${fee})`);
  return { success: true, trade: logEntry, position: newPosition };
}

// ── Execute a SELL ────────────────────────────────────────────────
async function executeSell(ticker, reason = "Manual close") {
  const sandbox = getSandbox();
  const position = sandbox.positions.find(p => p.ticker === ticker);
  if (!position) return { success: false, reason: `No position in ${ticker}` };

  const price = await getPrice(ticker);
  if (!price) return { success: false, reason: `No price for ${ticker}` };

  const proceeds = position.shares * price;
  const fee = parseFloat((proceeds * FEE_RATE).toFixed(2));
  const pnl = parseFloat(((price - position.entry) * position.shares - fee).toFixed(2));

  const logEntry = {
    type: "SELL",
    ticker,
    shares: position.shares,
    price: parseFloat(price.toFixed(2)),
    entry: position.entry,
    pnl,
    fee,
    reason,
    time: new Date().toLocaleTimeString(),
    timestamp: new Date().toISOString(),
  };

  updateSandbox({
    cash: parseFloat((sandbox.cash + proceeds - fee).toFixed(2)),
    positions: sandbox.positions.filter(p => p.ticker !== ticker),
    tradeLog: [...sandbox.tradeLog, logEntry],
  });

  logger.info(`SELL ${ticker} @ $${price.toFixed(2)} — P&L: ${pnl >= 0 ? "+" : ""}$${pnl}`);
  return { success: true, trade: logEntry, pnl };
}

// ── AI-driven autonomous trade evaluation ─────────────────────────
// Called by the cron job — Claude evaluates signals and decides
async function evaluateAndTrade() {
  const sandbox = getSandbox();
  const signals = await getSignals();
  const prices = {};

  // Update current prices for open positions
  for (const pos of sandbox.positions) {
    prices[pos.ticker] = await getPrice(pos.ticker);
  }

  const actions = [];

  // ── Check stop losses on open positions ──────────────────────
  for (const pos of sandbox.positions) {
    const currentPrice = prices[pos.ticker] || pos.entry;
    const pctChange = ((currentPrice - pos.entry) / pos.entry) * 100;

    // Auto stop-loss at -12%
    if (pctChange <= -12) {
      const result = await executeSell(pos.ticker, `Auto stop-loss triggered at ${pctChange.toFixed(1)}%`);
      if (result.success) {
        actions.push({ action: "STOP_LOSS", ticker: pos.ticker, pctChange });
        logger.info(`Stop-loss triggered: ${pos.ticker} at ${pctChange.toFixed(1)}%`);
      }
    }

    // Auto take-profit at +40%
    if (pctChange >= 40) {
      const result = await executeSell(pos.ticker, `Auto take-profit triggered at ${pctChange.toFixed(1)}%`);
      if (result.success) {
        actions.push({ action: "TAKE_PROFIT", ticker: pos.ticker, pctChange });
        logger.info(`Take-profit triggered: ${pos.ticker} at ${pctChange.toFixed(1)}%`);
      }
    }
  }

  // ── Look for new BUY opportunities ───────────────────────────
  const currentSandbox = getSandbox();
  const cashPct = (currentSandbox.cash / 1000) * 100;

  // Only deploy cash if we have > 20% cash remaining
  if (cashPct > 20) {
    const topSignals = signals
      .filter(s =>
        s.bias === "LONG" &&
        s.score >= 75 &&
        !currentSandbox.positions.find(p => p.ticker === s.ticker)
      )
      .slice(0, 2); // Max 2 new positions per evaluation

    for (const signal of topSignals) {
      // Allocate based on score: 75-84 → 10%, 85+ → 15%
      const alloc = signal.score >= 85 ? 15 : 10;
      const result = await executeBuy(
        signal.ticker,
        alloc,
        `Auto-entry: score ${signal.score}, pattern ${signal.pattern}`
      );
      if (result.success) {
        actions.push({ action: "BUY", ticker: signal.ticker, score: signal.score, alloc });
      }
    }
  }

  return { actions, evaluated: new Date().toISOString() };
}

// ── Portfolio summary ─────────────────────────────────────────────
async function getPortfolioSummary() {
  const sandbox = getSandbox();
  let totalPositionValue = 0;

  const positionsWithPnl = await Promise.all(
    sandbox.positions.map(async pos => {
      const current = await getPrice(pos.ticker) || pos.entry;
      const pnl = (current - pos.entry) * pos.shares;
      const pctChange = ((current - pos.entry) / pos.entry) * 100;
      totalPositionValue += current * pos.shares;
      return { ...pos, currentPrice: current, pnl, pctChange };
    })
  );

  const totalValue = sandbox.cash + totalPositionValue;
  const totalPnl = totalValue - sandbox.startValue;
  const totalPct = (totalPnl / sandbox.startValue) * 100;

  const closedTrades = sandbox.tradeLog.filter(t => t.type === "SELL");
  const wins = closedTrades.filter(t => t.pnl > 0).length;

  return {
    cash: sandbox.cash,
    totalValue,
    totalPnl,
    totalPct,
    positions: positionsWithPnl,
    tradeLog: sandbox.tradeLog,
    stats: {
      tradesOpen: sandbox.positions.length,
      tradesClosed: closedTrades.length,
      winRate: closedTrades.length ? ((wins / closedTrades.length) * 100).toFixed(0) : null,
      realisedPnl: closedTrades.reduce((s, t) => s + t.pnl, 0),
    },
    lastUpdated: sandbox.lastUpdated,
  };
}

module.exports = { executeBuy, executeSell, evaluateAndTrade, getPortfolioSummary };
