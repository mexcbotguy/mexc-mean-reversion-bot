#!/usr/bin/env node

/**
 * MEXC Mean Reversion Bot
 *
 * Entry point. Handles startup and graceful shutdown.
 */

const bot = require('./src/mean-reversion-bot');

// ── Graceful shutdown ──────────────────────────────────────────────────────

function shutdown(signal) {
  console.log(`\nReceived ${signal}`);
  bot.stop();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err);
  bot.stop();
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason);
});

// ── Start ──────────────────────────────────────────────────────────────────

bot.start();
