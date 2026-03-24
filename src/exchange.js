/**
 * exchange.js - Wrapper around the MEXC SDK
 *
 * All SDK methods return JSON strings. This module parses them and provides
 * a clean interface for the rest of the bot.
 */

const Mexc = require('mexc-sdk');
const config = require('./config');

let client = null;

/**
 * Initialize the MEXC client.
 */
function init() {
  client = new Mexc.Spot(config.apiKey, config.apiSecret);
}

/**
 * Safe JSON parse with context for error messages.
 */
function parse(raw, context) {
  try {
    return JSON.parse(raw);
  } catch (err) {
    console.error(`[exchange] Failed to parse response for ${context}:`, raw);
    throw new Error(`Failed to parse ${context} response`);
  }
}

/**
 * Get current ticker price for the configured symbol.
 * @returns {{ price: number, symbol: string }}
 */
function getPrice() {
  const raw = client.tickerPrice(config.symbol);
  const data = parse(raw, 'tickerPrice');
  return {
    symbol: data.symbol || config.symbol,
    price: parseFloat(data.price),
  };
}

/**
 * Get exchange info for the configured symbol.
 * Returns precision and filter details needed for order formatting.
 * @returns {object}
 */
function getExchangeInfo() {
  const raw = client.exchangeInfo({ symbol: config.symbol });
  const data = parse(raw, 'exchangeInfo');
  const info = data.symbols ? data.symbols[0] : data;
  return {
    baseAsset: info.baseAsset,
    quoteAsset: info.quoteAsset,
    baseAssetPrecision: info.baseAssetPrecision || 8,
    quotePrecision: info.quotePrecision || info.quoteAssetPrecision || 8,
    filters: info.filters || [],
  };
}

/**
 * Get account balances.
 * @returns {Array<{ asset: string, free: number, locked: number }>}
 */
function getBalances() {
  const raw = client.accountInfo();
  const data = parse(raw, 'accountInfo');
  return (data.balances || []).map((b) => ({
    asset: b.asset,
    free: parseFloat(b.free),
    locked: parseFloat(b.locked),
  }));
}

/**
 * Get balance for a specific asset.
 * @param {string} asset
 * @returns {{ free: number, locked: number }}
 */
function getBalance(asset) {
  const balances = getBalances();
  const found = balances.find((b) => b.asset === asset);
  return found || { free: 0, locked: 0 };
}

/**
 * Fetch klines (candlestick data).
 * @param {string} interval - e.g. '15m'
 * @param {number} limit    - number of candles
 * @returns {Array[]} Raw kline arrays
 */
function getKlines(interval, limit) {
  const raw = client.klines(config.symbol, interval, { limit });
  return parse(raw, 'klines');
}

/**
 * Place a new order.
 * @param {string} side      - 'BUY' or 'SELL'
 * @param {string} orderType - 'LIMIT' or 'MARKET'
 * @param {object} options   - { quantity, price, timeInForce, quoteOrderQty, newOrderRespType }
 * @returns {object} Order response
 */
function placeOrder(side, orderType, options) {
  const raw = client.newOrder(config.symbol, side, orderType, options);
  return parse(raw, 'newOrder');
}

/**
 * Place a test order (no real execution).
 * @param {string} side
 * @param {string} orderType
 * @param {object} options
 * @returns {object}
 */
function placeTestOrder(side, orderType, options) {
  const raw = client.newOrderTest(config.symbol, side, orderType, options);
  return parse(raw, 'newOrderTest');
}

/**
 * Cancel an order by ID.
 * @param {string|number} orderId
 * @returns {object}
 */
function cancelOrder(orderId) {
  const raw = client.cancelOrder(config.symbol, { orderId });
  return parse(raw, 'cancelOrder');
}

/**
 * Get open orders for the configured symbol.
 * @returns {Array}
 */
function getOpenOrders() {
  const raw = client.openOrders(config.symbol);
  return parse(raw, 'openOrders');
}

/**
 * Get order book depth.
 * @param {number} limit
 * @returns {object}
 */
function getDepth(limit = 5) {
  const raw = client.depth(config.symbol, { limit });
  return parse(raw, 'depth');
}

module.exports = {
  init,
  getPrice,
  getExchangeInfo,
  getBalances,
  getBalance,
  getKlines,
  placeOrder,
  placeTestOrder,
  cancelOrder,
  getOpenOrders,
  getDepth,
};
