/**
 * mean-reversion-bot.js - Core bot logic
 *
 * Implements a mean reversion strategy using RSI and Bollinger Bands.
 * Polls kline data on a configurable interval, evaluates signals, and
 * manages position entry/exit with optional stop loss.
 */

const fs = require('fs');
const path = require('path');
const config = require('./config');
const exchange = require('./exchange');
const {
  closePrices,
  calculateRSI,
  calculateBollingerBands,
  percentB,
  evaluateSignal,
} = require('./indicators');

// ── State ──────────────────────────────────────────────────────────────────

let state = {
  inPosition: false,
  entryPrice: 0,
  entryQty: 0,
  entryTime: null,
  lastTradeTime: 0,
  totalTrades: 0,
  totalPnl: 0,
  wins: 0,
  losses: 0,
};

let running = false;
let pollTimer = null;
let symbolInfo = null;

// ── State persistence ──────────────────────────────────────────────────────

const stateFilePath = path.resolve(process.cwd(), config.stateFile);

function saveState() {
  try {
    fs.writeFileSync(stateFilePath, JSON.stringify(state, null, 2));
  } catch (err) {
    console.error('[state] Failed to save state:', err.message);
  }
}

function loadState() {
  try {
    if (fs.existsSync(stateFilePath)) {
      const raw = fs.readFileSync(stateFilePath, 'utf8');
      const saved = JSON.parse(raw);
      state = { ...state, ...saved };
      console.log('[state] Restored state from', config.stateFile);
      if (state.inPosition) {
        console.log(`[state]   In position: entry @ ${state.entryPrice}, qty ${state.entryQty}`);
      }
    }
  } catch (err) {
    console.error('[state] Failed to load state:', err.message);
  }
}

// ── Formatting helpers ─────────────────────────────────────────────────────

function ts() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

function fmt(num, decimals = 2) {
  if (num === null || num === undefined) return 'N/A';
  return Number(num).toFixed(decimals);
}

function fmtPrice(price) {
  if (!symbolInfo) return fmt(price, 8);
  return fmt(price, symbolInfo.quotePrecision);
}

function fmtQty(qty) {
  if (!symbolInfo) return fmt(qty, 8);
  return fmt(qty, symbolInfo.baseAssetPrecision);
}

/**
 * Truncate a quantity to the allowed precision (floor, not round).
 */
function truncateQty(qty, precision) {
  const factor = Math.pow(10, precision);
  return Math.floor(qty * factor) / factor;
}

// ── Status display ─────────────────────────────────────────────────────────

function displayStatus(price, rsi, bb) {
  const pB = bb.current ? percentB(price, bb.current.upper, bb.current.lower) : null;

  console.log('');
  console.log('┌─────────────────────────────────────────────────────────────┐');
  console.log(`│  ${config.symbol} Mean Reversion Bot  ${ts()}     │`);
  console.log('├─────────────────────────────────────────────────────────────┤');
  console.log(`│  Price:    ${fmtPrice(price).padEnd(16)} Mode: ${config.signalMode.padEnd(10)} │`);
  console.log(`│  RSI(${config.rsiPeriod}):  ${rsi.current !== null ? fmt(rsi.current).padEnd(16) : 'N/A'.padEnd(16)} ${rsiZone(rsi.current).padEnd(20)} │`);
  console.log(`│  BB Upper: ${bb.current ? fmtPrice(bb.current.upper).padEnd(16) : 'N/A'.padEnd(16)} %B: ${pB !== null ? fmt(pB, 3).padEnd(15) : 'N/A'.padEnd(15)} │`);
  console.log(`│  BB Mid:   ${bb.current ? fmtPrice(bb.current.middle).padEnd(16) : 'N/A'.padEnd(16)}                      │`);
  console.log(`│  BB Lower: ${bb.current ? fmtPrice(bb.current.lower).padEnd(16) : 'N/A'.padEnd(16)}                      │`);
  console.log('├─────────────────────────────────────────────────────────────┤');

  if (state.inPosition) {
    const unrealizedPnl = (price - state.entryPrice) * state.entryQty;
    const unrealizedPct = ((price - state.entryPrice) / state.entryPrice) * 100;
    console.log(`│  Position: LONG @ ${fmtPrice(state.entryPrice)} qty ${fmtQty(state.entryQty)}`.padEnd(62) + '│');
    console.log(`│  Unrealized P&L: ${fmt(unrealizedPnl)} (${fmt(unrealizedPct)}%)`.padEnd(62) + '│');
    if (config.stopLossPct > 0) {
      const slPrice = state.entryPrice * (1 - config.stopLossPct / 100);
      console.log(`│  Stop Loss: ${fmtPrice(slPrice)} (-${config.stopLossPct}%)`.padEnd(62) + '│');
    }
  } else {
    console.log('│  Position: FLAT (waiting for entry signal)'.padEnd(62) + '│');
  }

  console.log('├─────────────────────────────────────────────────────────────┤');
  console.log(`│  Trades: ${state.totalTrades}  W/L: ${state.wins}/${state.losses}  Total P&L: ${fmt(state.totalPnl)}`.padEnd(62) + '│');
  console.log(`│  Dry Run: ${config.dryRun ? 'YES' : 'NO'}`.padEnd(62) + '│');
  console.log('└─────────────────────────────────────────────────────────────┘');
  console.log('');
}

function rsiZone(rsi) {
  if (rsi === null) return '';
  if (rsi <= config.rsiOversold) return '** OVERSOLD **';
  if (rsi >= config.rsiOverbought) return '** OVERBOUGHT **';
  if (rsi < 40) return '(near oversold)';
  if (rsi > 60) return '(near overbought)';
  return '(neutral)';
}

// ── Order execution ────────────────────────────────────────────────────────

function executeBuy(price, reasons) {
  const quoteQty = config.orderSize;
  const rawQty = quoteQty / price;
  const precision = symbolInfo ? symbolInfo.baseAssetPrecision : 6;
  const qty = truncateQty(rawQty, precision);

  if (qty <= 0) {
    console.log(`[bot] Calculated qty is 0 - order size too small for current price`);
    return false;
  }

  console.log(`[${ts()}] *** BUY SIGNAL ***`);
  reasons.forEach((r) => console.log(`  -> ${r}`));
  console.log(`  Placing MARKET BUY: ~${fmtQty(qty)} @ ${fmtPrice(price)} (~${fmt(quoteQty)} quote)`);

  if (config.dryRun) {
    console.log('  [DRY RUN] Simulated buy executed');
    state.inPosition = true;
    state.entryPrice = price;
    state.entryQty = qty;
    state.entryTime = Date.now();
    state.lastTradeTime = Date.now();
    saveState();
    return true;
  }

  try {
    const result = exchange.placeOrder('BUY', 'MARKET', {
      quoteOrderQty: fmt(quoteQty, 2),
      newOrderRespType: 'FULL',
    });
    console.log('  Order result:', JSON.stringify(result));

    // Extract fill price and quantity from response
    const filledQty = parseFloat(result.executedQty || result.origQty || qty);
    const filledPrice = parseFloat(result.price) || price;

    state.inPosition = true;
    state.entryPrice = filledPrice;
    state.entryQty = filledQty;
    state.entryTime = Date.now();
    state.lastTradeTime = Date.now();
    saveState();
    return true;
  } catch (err) {
    console.error(`  [ERROR] Buy order failed: ${err.message}`);
    return false;
  }
}

function executeSell(price, reasons) {
  const qty = state.entryQty;
  const precision = symbolInfo ? symbolInfo.baseAssetPrecision : 6;
  const sellQty = truncateQty(qty, precision);

  console.log(`[${ts()}] *** SELL SIGNAL ***`);
  reasons.forEach((r) => console.log(`  -> ${r}`));
  console.log(`  Placing MARKET SELL: ${fmtQty(sellQty)} @ ${fmtPrice(price)}`);

  const pnl = (price - state.entryPrice) * sellQty;
  const pnlPct = ((price - state.entryPrice) / state.entryPrice) * 100;
  console.log(`  P&L: ${fmt(pnl)} (${fmt(pnlPct)}%)`);

  if (config.dryRun) {
    console.log('  [DRY RUN] Simulated sell executed');
    recordTrade(pnl);
    return true;
  }

  try {
    const result = exchange.placeOrder('SELL', 'MARKET', {
      quantity: fmtQty(sellQty),
      newOrderRespType: 'FULL',
    });
    console.log('  Order result:', JSON.stringify(result));
    recordTrade(pnl);
    return true;
  } catch (err) {
    console.error(`  [ERROR] Sell order failed: ${err.message}`);
    return false;
  }
}

function recordTrade(pnl) {
  state.inPosition = false;
  state.entryPrice = 0;
  state.entryQty = 0;
  state.entryTime = null;
  state.lastTradeTime = Date.now();
  state.totalTrades++;
  state.totalPnl += pnl;
  if (pnl >= 0) {
    state.wins++;
  } else {
    state.losses++;
  }
  saveState();
}

// ── Stop loss check ────────────────────────────────────────────────────────

function checkStopLoss(price) {
  if (!state.inPosition || config.stopLossPct <= 0) return false;

  const stopPrice = state.entryPrice * (1 - config.stopLossPct / 100);
  if (price <= stopPrice) {
    console.log(`[${ts()}] *** STOP LOSS TRIGGERED ***`);
    console.log(`  Price ${fmtPrice(price)} <= stop ${fmtPrice(stopPrice)} (-${config.stopLossPct}% from entry ${fmtPrice(state.entryPrice)})`);
    executeSell(price, [`Stop loss at ${fmtPrice(stopPrice)}`]);
    return true;
  }
  return false;
}

// ── Cooldown check ─────────────────────────────────────────────────────────

function isInCooldown() {
  if (config.cooldownMs <= 0) return false;
  const elapsed = Date.now() - state.lastTradeTime;
  if (elapsed < config.cooldownMs) {
    const remaining = Math.ceil((config.cooldownMs - elapsed) / 1000);
    console.log(`  [cooldown] ${remaining}s remaining`);
    return true;
  }
  return false;
}

// ── Main poll loop ─────────────────────────────────────────────────────────

function poll() {
  try {
    // 1. Fetch kline data
    const klines = exchange.getKlines(config.candleInterval, config.klinesLimit);
    if (!klines || klines.length === 0) {
      console.log(`[${ts()}] No kline data returned`);
      return;
    }

    // 2. Extract close prices
    const closes = closePrices(klines);

    // 3. Get current live price
    const { price } = exchange.getPrice();

    // 4. Calculate indicators
    const rsi = calculateRSI(closes, config.rsiPeriod);
    const bb = calculateBollingerBands(closes, config.bbPeriod, config.bbStdDev);

    // 5. Display status
    displayStatus(price, rsi, bb);

    // 6. Check stop loss first
    if (checkStopLoss(price)) return;

    // 7. Check cooldown
    if (isInCooldown()) return;

    // 8. Evaluate signals
    if (rsi.current === null || bb.current === null) {
      console.log('  [bot] Insufficient data for indicator calculation');
      return;
    }

    const { signal, reasons } = evaluateSignal(
      rsi.current,
      price,
      bb.current,
      { rsiOversold: config.rsiOversold, rsiOverbought: config.rsiOverbought },
      config.signalMode
    );

    // 9. Act on signals
    if (signal === 'BUY' && !state.inPosition) {
      executeBuy(price, reasons);
    } else if (signal === 'SELL' && state.inPosition) {
      executeSell(price, reasons);
    } else if (signal) {
      console.log(`  [bot] Signal ${signal} ignored (${state.inPosition ? 'already in position' : 'not in position'})`);
    } else {
      console.log('  [bot] No signal - waiting...');
    }
  } catch (err) {
    console.error(`[${ts()}] Poll error:`, err.message);
  }
}

// ── Start / Stop ───────────────────────────────────────────────────────────

function start() {
  console.log('═══════════════════════════════════════════════════════════════');
  console.log('  MEXC Mean Reversion Bot');
  console.log('  RSI + Bollinger Band Strategy');
  console.log('═══════════════════════════════════════════════════════════════');
  console.log(`  Symbol:     ${config.symbol}`);
  console.log(`  Interval:   ${config.candleInterval}`);
  console.log(`  RSI:        period=${config.rsiPeriod}, oversold=${config.rsiOversold}, overbought=${config.rsiOverbought}`);
  console.log(`  BB:         period=${config.bbPeriod}, stdDev=${config.bbStdDev}`);
  console.log(`  Signal:     ${config.signalMode}`);
  console.log(`  Order Size: ${config.orderSize} (quote)`);
  console.log(`  Stop Loss:  ${config.stopLossPct > 0 ? config.stopLossPct + '%' : 'disabled'}`);
  console.log(`  Cooldown:   ${config.cooldownMs}ms`);
  console.log(`  Poll:       ${config.pollInterval}ms`);
  console.log(`  Dry Run:    ${config.dryRun}`);
  console.log('═══════════════════════════════════════════════════════════════');

  // Initialize exchange client
  exchange.init();

  // Load symbol info for precision
  try {
    symbolInfo = exchange.getExchangeInfo();
    console.log(`  Base: ${symbolInfo.baseAsset} (precision ${symbolInfo.baseAssetPrecision})`);
    console.log(`  Quote: ${symbolInfo.quoteAsset} (precision ${symbolInfo.quotePrecision})`);
  } catch (err) {
    console.warn('[bot] Could not fetch exchange info:', err.message);
    console.warn('[bot] Proceeding with default precision');
  }

  // Load saved state
  loadState();

  // Start polling
  running = true;
  console.log(`\n[${ts()}] Bot started. Polling every ${config.pollInterval / 1000}s...\n`);

  // Run first poll immediately
  poll();

  // Schedule subsequent polls
  pollTimer = setInterval(() => {
    if (running) poll();
  }, config.pollInterval);
}

function stop() {
  console.log(`\n[${ts()}] Shutting down...`);
  running = false;
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  saveState();
  console.log('[bot] State saved. Goodbye.');
}

module.exports = { start, stop };
