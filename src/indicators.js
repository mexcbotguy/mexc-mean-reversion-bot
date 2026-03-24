/**
 * indicators.js - RSI and Bollinger Band calculations from scratch
 *
 * All calculations use standard formulas applied to close prices
 * extracted from MEXC kline data.
 */

// ---------------------------------------------------------------------------
// Helper: extract close prices from klines
// ---------------------------------------------------------------------------
// MEXC kline format: [openTime, open, high, low, close, volume, closeTime,
//                     quoteVolume, trades, takerBuyBase, takerBuyQuote, ignore]
//
// close is at index 4 and comes as a string.
// ---------------------------------------------------------------------------

/**
 * Extract an array of numeric close prices from raw kline arrays.
 *
 * @param {Array[]} klines - Raw kline arrays from MEXC
 * @returns {number[]} Close prices oldest-first
 */
function closePrices(klines) {
  return klines.map((k) => parseFloat(k[4]));
}

// ---------------------------------------------------------------------------
// RSI  -  Relative Strength Index
// ---------------------------------------------------------------------------
//
// The standard RSI formula (Wilder's smoothing):
//
//   1. Compute price changes:  delta[i] = close[i] - close[i-1]
//   2. Separate gains (positive deltas) and losses (abs of negative deltas).
//   3. First average gain = SMA of first `period` gains.
//      First average loss = SMA of first `period` losses.
//   4. Subsequent values use exponential (Wilder) smoothing:
//        avgGain = (prevAvgGain * (period - 1) + currentGain) / period
//        avgLoss = (prevAvgLoss * (period - 1) + currentLoss) / period
//   5. RS = avgGain / avgLoss
//   6. RSI = 100 - (100 / (1 + RS))
//
// Returns an array of RSI values aligned with the input prices. The first
// `period` entries will be null (insufficient data).
// ---------------------------------------------------------------------------

/**
 * Calculate RSI for an array of close prices.
 *
 * @param {number[]} closes - Close prices (oldest first)
 * @param {number}   period - Look-back period (default 14)
 * @returns {{ values: (number|null)[], current: number|null }}
 */
function calculateRSI(closes, period = 14) {
  if (closes.length < period + 1) {
    return { values: closes.map(() => null), current: null };
  }

  const rsi = new Array(closes.length).fill(null);

  // Step 1 & 2: compute deltas, separate gains and losses
  const gains = [];
  const losses = [];
  for (let i = 1; i < closes.length; i++) {
    const delta = closes[i] - closes[i - 1];
    gains.push(delta > 0 ? delta : 0);
    losses.push(delta < 0 ? Math.abs(delta) : 0);
  }

  // Step 3: first average gain/loss via simple mean of first `period` values
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 0; i < period; i++) {
    avgGain += gains[i];
    avgLoss += losses[i];
  }
  avgGain /= period;
  avgLoss /= period;

  // RSI at index `period` (the first computable point)
  if (avgLoss === 0) {
    rsi[period] = 100;
  } else {
    const rs = avgGain / avgLoss;
    rsi[period] = 100 - 100 / (1 + rs);
  }

  // Step 4-6: Wilder smoothing for remaining values
  for (let i = period; i < gains.length; i++) {
    avgGain = (avgGain * (period - 1) + gains[i]) / period;
    avgLoss = (avgLoss * (period - 1) + losses[i]) / period;

    if (avgLoss === 0) {
      rsi[i + 1] = 100;
    } else {
      const rs = avgGain / avgLoss;
      rsi[i + 1] = 100 - 100 / (1 + rs);
    }
  }

  return {
    values: rsi,
    current: rsi[rsi.length - 1],
  };
}

// ---------------------------------------------------------------------------
// Bollinger Bands
// ---------------------------------------------------------------------------
//
// Bollinger Bands consist of three lines plotted relative to a security's
// price:
//
//   Middle Band = SMA(close, period)           (typically 20)
//   Upper Band  = Middle Band + (stdDev * K)   (K typically 2)
//   Lower Band  = Middle Band - (stdDev * K)
//
// Where stdDev is the population standard deviation of the last `period`
// closing prices.
//
//   stdDev = sqrt( (1/N) * sum( (close[i] - SMA)^2 ) )
//
// Returns arrays aligned with input prices. Entries before index period-1
// will be null (insufficient data).
// ---------------------------------------------------------------------------

/**
 * Calculate Bollinger Bands for an array of close prices.
 *
 * @param {number[]} closes  - Close prices (oldest first)
 * @param {number}   period  - SMA look-back period (default 20)
 * @param {number}   mult    - Standard deviation multiplier (default 2)
 * @returns {{ upper: (number|null)[], middle: (number|null)[], lower: (number|null)[], current: { upper: number, middle: number, lower: number }|null }}
 */
function calculateBollingerBands(closes, period = 20, mult = 2) {
  const upper = new Array(closes.length).fill(null);
  const middle = new Array(closes.length).fill(null);
  const lower = new Array(closes.length).fill(null);

  if (closes.length < period) {
    return { upper, middle, lower, current: null };
  }

  for (let i = period - 1; i < closes.length; i++) {
    // Slice the window of `period` closes ending at index i
    const window = closes.slice(i - period + 1, i + 1);

    // Simple Moving Average
    const sma = window.reduce((sum, v) => sum + v, 0) / period;

    // Population standard deviation
    const variance = window.reduce((sum, v) => sum + (v - sma) ** 2, 0) / period;
    const stdDev = Math.sqrt(variance);

    middle[i] = sma;
    upper[i] = sma + mult * stdDev;
    lower[i] = sma - mult * stdDev;
  }

  const last = closes.length - 1;
  const current =
    middle[last] !== null
      ? { upper: upper[last], middle: middle[last], lower: lower[last] }
      : null;

  return { upper, middle, lower, current };
}

// ---------------------------------------------------------------------------
// Bandwidth & %B  (useful for status display)
// ---------------------------------------------------------------------------

/**
 * Bollinger %B tells us where the price is relative to the bands.
 *   %B = (price - lowerBand) / (upperBand - lowerBand)
 *
 * %B < 0  => price is below the lower band
 * %B = 0  => price is at the lower band
 * %B = 0.5 => price is at the middle band (SMA)
 * %B = 1  => price is at the upper band
 * %B > 1  => price is above the upper band
 *
 * @param {number} price
 * @param {number} upperBand
 * @param {number} lowerBand
 * @returns {number}
 */
function percentB(price, upperBand, lowerBand) {
  const width = upperBand - lowerBand;
  if (width === 0) return 0.5;
  return (price - lowerBand) / width;
}

// ---------------------------------------------------------------------------
// Signal evaluation
// ---------------------------------------------------------------------------

/**
 * Evaluate buy/sell signals based on RSI and Bollinger Bands.
 *
 * @param {number} rsi           - Current RSI value
 * @param {number} price         - Current price
 * @param {object} bb            - Current Bollinger Band values { upper, middle, lower }
 * @param {object} thresholds    - { rsiOversold, rsiOverbought }
 * @param {string} mode          - "both", "rsi_only", or "bb_only"
 * @returns {{ signal: 'BUY'|'SELL'|null, reasons: string[] }}
 */
function evaluateSignal(rsi, price, bb, thresholds, mode) {
  const { rsiOversold, rsiOverbought } = thresholds;
  const reasons = [];

  const rsiOversoldSignal = rsi !== null && rsi <= rsiOversold;
  const rsiOverboughtSignal = rsi !== null && rsi >= rsiOverbought;
  const bbLowerSignal = bb !== null && price <= bb.lower;
  const bbUpperSignal = bb !== null && price >= bb.upper;

  let buySignal = false;
  let sellSignal = false;

  if (mode === 'both') {
    // Require BOTH indicators to agree
    buySignal = rsiOversoldSignal && bbLowerSignal;
    sellSignal = rsiOverboughtSignal && bbUpperSignal;
  } else if (mode === 'rsi_only') {
    buySignal = rsiOversoldSignal;
    sellSignal = rsiOverboughtSignal;
  } else if (mode === 'bb_only') {
    buySignal = bbLowerSignal;
    sellSignal = bbUpperSignal;
  }

  if (buySignal) {
    if (rsiOversoldSignal) reasons.push(`RSI oversold (${rsi.toFixed(2)} <= ${rsiOversold})`);
    if (bbLowerSignal) reasons.push(`Price at/below lower BB (${price} <= ${bb.lower.toFixed(2)})`);
    return { signal: 'BUY', reasons };
  }

  if (sellSignal) {
    if (rsiOverboughtSignal) reasons.push(`RSI overbought (${rsi.toFixed(2)} >= ${rsiOverbought})`);
    if (bbUpperSignal) reasons.push(`Price at/above upper BB (${price} >= ${bb.upper.toFixed(2)})`);
    return { signal: 'SELL', reasons };
  }

  return { signal: null, reasons: [] };
}

module.exports = {
  closePrices,
  calculateRSI,
  calculateBollingerBands,
  percentB,
  evaluateSignal,
};
