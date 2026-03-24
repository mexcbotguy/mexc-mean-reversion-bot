require('dotenv').config();

const config = {
  // API credentials
  apiKey: process.env.MEXC_API_KEY || '',
  apiSecret: process.env.MEXC_API_SECRET || '',

  // Trading pair
  symbol: process.env.SYMBOL || 'BTCUSDT',

  // Candle interval
  candleInterval: process.env.CANDLE_INTERVAL || '15m',

  // RSI settings
  rsiPeriod: parseInt(process.env.RSI_PERIOD, 10) || 14,
  rsiOversold: parseFloat(process.env.RSI_OVERSOLD) || 30,
  rsiOverbought: parseFloat(process.env.RSI_OVERBOUGHT) || 70,

  // Bollinger Band settings
  bbPeriod: parseInt(process.env.BB_PERIOD, 10) || 20,
  bbStdDev: parseFloat(process.env.BB_STD_DEV) || 2,

  // Signal mode: "both", "rsi_only", "bb_only"
  signalMode: process.env.SIGNAL_MODE || 'both',

  // Order size in quote currency
  orderSize: parseFloat(process.env.ORDER_SIZE) || 100,

  // Stop loss percentage (0 to disable)
  stopLossPct: parseFloat(process.env.STOP_LOSS_PCT) ?? 3,

  // Cooldown in ms after a trade
  cooldownMs: parseInt(process.env.COOLDOWN_MS, 10) || 60000,

  // Polling interval in ms
  pollInterval: parseInt(process.env.POLL_INTERVAL, 10) || 15000,

  // Dry run mode
  dryRun: process.env.DRY_RUN !== 'false',

  // State file path
  stateFile: 'mr-state.json',
};

// Validate signal mode
const validModes = ['both', 'rsi_only', 'bb_only'];
if (!validModes.includes(config.signalMode)) {
  console.error(`Invalid SIGNAL_MODE "${config.signalMode}". Must be one of: ${validModes.join(', ')}`);
  process.exit(1);
}

// Validate candle interval
const validIntervals = ['1m', '5m', '15m', '30m', '1h', '4h', '1d'];
if (!validIntervals.includes(config.candleInterval)) {
  console.error(`Invalid CANDLE_INTERVAL "${config.candleInterval}". Must be one of: ${validIntervals.join(', ')}`);
  process.exit(1);
}

// We need enough candles for both RSI and BB calculations
// RSI needs rsiPeriod + 1 candles minimum, BB needs bbPeriod candles
// Request extra for stability
config.klinesLimit = Math.max(config.rsiPeriod, config.bbPeriod) + 50;

module.exports = config;
