const express = require('express');
const config = require('./config');
const db = require('./database');
const { backupNow, restoreOnBoot, startBackupLoop } = require('./backup');
const { createBotInstance } = require('./botFactory');

const runningClones = new Map(); // token -> bot instance

async function launchClone(token, ownerId) {
  if (runningClones.has(token)) return;
  const bot = createBotInstance(token, launchClone);
  await bot.launch();
  runningClones.set(token, bot);
  const me = await bot.telegram.getMe();
  console.log(`[clone] launched @${me.username} for owner ${ownerId}`);
  return me.username;
}

(async () => {
  if (!config.BOT_TOKEN) {
    console.error('BOT_TOKEN missing in environment. Set it and redeploy.');
    process.exit(1);
  }

  // --- tiny express server so Render's health check sees an open port ---
  const app = express();
  app.get('/', (req, res) => res.send('Bot is running.'));
  app.listen(config.PORT, () => console.log(`[http] listening on ${config.PORT}`));

  // --- restore DB from last channel backup before anything else touches it ---
  const { Telegraf } = require('telegraf');
  const bootTelegram = new Telegraf(config.BOT_TOKEN).telegram;
  await restoreOnBoot(bootTelegram);

  // --- start main bot ---
  const mainBot = createBotInstance(config.BOT_TOKEN, launchClone);
  await mainBot.launch();
  console.log('[main] bot launched');

  // --- relaunch any previously-created clone bots ---
  for (const row of db.allClones()) {
    try {
      await launchClone(row.token, row.owner_id);
    } catch (err) {
      console.error(`[clone] failed to relaunch ${row.bot_username}:`, err.message);
    }
  }

  // --- periodic backup ---
  startBackupLoop(mainBot.telegram);

  process.once('SIGINT', async () => {
    await backupNow(mainBot.telegram);
    mainBot.stop('SIGINT');
    process.exit(0);
  });
  process.once('SIGTERM', async () => {
    await backupNow(mainBot.telegram);
    mainBot.stop('SIGTERM');
    process.exit(0);
  });
})();
