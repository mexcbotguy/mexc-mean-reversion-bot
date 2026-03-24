# MEXC Mean Reversion Bot

A Node.js trading bot for MEXC exchange that uses **RSI** (Relative Strength Index) and **Bollinger Bands** to identify mean reversion opportunities.

## Strategy Overview

Mean reversion assumes that prices tend to return to their average over time. This bot identifies extremes using two complementary indicators:

### RSI Zones

```
100 ┬─────────────────────────────────────
    │
 70 ┤ - - - - - OVERBOUGHT ZONE - - - - -   <- SELL signal
    │  ~~~~~~~~~~~~~~~~~~~~~~~~~~~~
    │       Price oscillates here
 50 ┤ - - - - - - NEUTRAL - - - - - - - -
    │       Price oscillates here
    │  ~~~~~~~~~~~~~~~~~~~~~~~~~~~~
 30 ┤ - - - - - OVERSOLD ZONE  - - - - - -  <- BUY signal
    │
  0 ┴─────────────────────────────────────
```

RSI measures momentum on a 0-100 scale:
- **Below 30** (oversold): selling pressure is exhausted, price likely to bounce up
- **Above 70** (overbought): buying pressure is exhausted, price likely to pull back

### Bollinger Bands

```
Price
  ^
  |     .  *  .              .  *  .
  |   .        .   Upper   .        .        <- SELL when price hits upper
  |  .    ___   .  Band   .          .
  | .   /     \  .       .    ___     .
  |.  /    *    \ .     .   /     \    .     <- Middle = 20-period SMA
  | /   (SMA)    \  .  .  /         \   .
  |/               \/  \/    ___      \  .
  |                          Lower     \  .  <- BUY when price hits lower
  |                          Band       \.
  +──────────────────────────────────────> Time
```

Bollinger Bands create a dynamic envelope around price:
- **Lower Band** = SMA - 2 * StdDev (statistically, ~95% of price action stays within bands)
- **Upper Band** = SMA + 2 * StdDev
- Touches of the lower band suggest the price is stretched below its mean
- Touches of the upper band suggest the price is stretched above its mean

### Combined Signal Logic

```
                        SELL when BOTH:
                        RSI >= 70 AND price >= upper BB
                               |
     Upper BB  ------*---------*--------*------
                    /           |         \
     SMA (mid) --/----+---------+----+-----\---
                /      \       / \  /       \
     Lower BB  *--------*----*----*----------*-
               |                              |
        BUY when BOTH:               BUY when BOTH:
        RSI <= 30 AND                RSI <= 30 AND
        price <= lower BB            price <= lower BB
```

In **"both"** mode (default), both indicators must agree -- this reduces false signals.
You can also run in **"rsi_only"** or **"bb_only"** mode for single-indicator operation.

## Setup

1. **Clone Repo**
   ```bash
   git clone https://github.com/mexcbotguy/mexc-mean-reversion-bot
   cd mexc-mean-reversion-bot
   npm install
   ```
   
2. **Copy environment file:**
   ```bash
   cp .env.example .env
   ```

3. **Edit `.env`** with your MEXC API credentials and desired settings.

4. **Start the bot:**
   ```bash
   npm start
   ```

## Configuration

| Variable | Default | Description |
|---|---|---|
| `MEXC_API_KEY` | | Your MEXC API key |
| `MEXC_API_SECRET` | | Your MEXC API secret |
| `SYMBOL` | `BTCUSDT` | Trading pair |
| `CANDLE_INTERVAL` | `15m` | Kline interval (1m, 5m, 15m, 30m, 1h, 4h, 1d) |
| `RSI_PERIOD` | `14` | RSI look-back period |
| `RSI_OVERSOLD` | `30` | RSI oversold threshold (buy signal) |
| `RSI_OVERBOUGHT` | `70` | RSI overbought threshold (sell signal) |
| `BB_PERIOD` | `20` | Bollinger Band SMA period |
| `BB_STD_DEV` | `2` | Bollinger Band standard deviation multiplier |
| `SIGNAL_MODE` | `both` | `both`, `rsi_only`, or `bb_only` |
| `ORDER_SIZE` | `100` | Trade size in quote currency (e.g., USDT) |
| `STOP_LOSS_PCT` | `3` | Stop loss % below entry (0 to disable) |
| `COOLDOWN_MS` | `60000` | Milliseconds to wait after a trade |
| `POLL_INTERVAL` | `15000` | Polling interval in milliseconds |
| `DRY_RUN` | `true` | Simulate trades with live prices |

## Signal Modes

- **`both`** -- Buy requires RSI oversold AND price at/below lower BB. Sell requires RSI overbought AND price at/above upper BB. Most conservative.
- **`rsi_only`** -- Uses only RSI for signals. More frequent signals.
- **`bb_only`** -- Uses only Bollinger Band touches. More frequent signals.

## Features

- **Dry run mode** -- Simulates trades using real market prices without placing orders
- **State persistence** -- Saves position and trade history to `mr-state.json` so the bot can resume after restart
- **Stop loss** -- Configurable percentage-based stop loss to limit downside
- **Cooldown timer** -- Prevents rapid-fire trading after a signal is executed
- **Live status display** -- Shows current RSI, Bollinger Band values, position, and P&L each polling cycle
- **Graceful shutdown** -- Saves state on SIGINT/SIGTERM (Ctrl+C)

## Project Structure

```
mexc-mean-reversion-bot/
├── index.js                  # Entry point, signal handling
├── src/
│   ├── config.js             # Environment variable parsing & validation
│   ├── exchange.js           # MEXC SDK wrapper
│   ├── indicators.js         # RSI and Bollinger Band calculations
│   └── mean-reversion-bot.js # Core bot logic, polling, order execution
├── .env.example              # Environment variable template
├── .gitignore
├── package.json
└── README.md
```

## Risk Warning

This bot is for educational purposes. Cryptocurrency trading carries significant risk. Always start with `DRY_RUN=true` and small order sizes. Never trade with funds you cannot afford to lose.
