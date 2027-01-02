const express = require('express');
const config = require('./config');
const { backupNow, restoreOnBoot, startBackupLoop } = require('./backup');

// loaded only AFTER the database has been restored
let db, createBotInstance;

// Telegraf's launch() only resolves when the bot stops, and after a polling error
// (409 Conflict, network drop) it never polls again. So restart it here.
function startBot(bot) {
  return new Promise((resolve, reject) => {
    const run = () => {
      if (bot.terminated) return;
      bot.launch({}, resolve).catch((err) => {
        console.error(`[launch] @${bot.botInfo ? bot.botInfo.username : '?'} stopped:`, err.message);
        if (err.response && err.response.error_code === 401) return reject(err); // token revoked
        setTimeout(run, 10 * 1000);
      });
    };
    run();
  });
}

const registry = {}; // token -> running Telegraf bot instance (main + every clone)
const getRegistry = () => registry;

async function launchClone(token, ownerId) {
  if (registry[token]) return;
  const bot = createBotInstance(token, ownerId, {
    launchCloneFn: launchClone,
    terminateCloneFn: stopClone,
    getRegistry,
    isMainBot: false
  });
  await startBot(bot);
  registry[token] = bot;
  const me = await bot.telegram.getMe();
  console.log(`[clone] launched @${me.username} for owner ${ownerId}`);
  return me.username;
}

async function stopClone(token) {
  const bot = registry[token];
  if (!bot) return;
  bot.terminated = true; // do not auto-restart
  try { bot.stop('terminated'); } catch { /* ignore */ }
  delete registry[token];
  console.log(`[clone] terminated token ending in ...${token.slice(-6)}`);
}

(async () => {
  if (!config.BOT_TOKEN) {
    console.error('BOT_TOKEN missing in environment. Set it and redeploy.');
    process.exit(1);
  }

  // --- tiny express server so Render's health check sees an open port ---
  const app = express();
  const miniapp = require('./miniapp');
  miniapp.mount(app);
  app.get('/', (req, res) => res.send('Bot is running.'));
  app.listen(config.PORT, () => console.log(`[http] listening on ${config.PORT}`));

  // --- restore DB from last channel backup before anything else touches it ---
  const { Telegraf } = require('telegraf');
  const bootTelegram = new Telegraf(config.BOT_TOKEN).telegram;
  await restoreOnBoot(bootTelegram);

  db = require('./database');
  ({ createBotInstance } = require('./botFactory'));

  // --- start main bot ---
  const mainBot = createBotInstance(config.BOT_TOKEN, config.OWNER_ID, {
    launchCloneFn: launchClone,
    terminateCloneFn: stopClone,
    getRegistry,
    isMainBot: true
  });
  await startBot(mainBot);
  registry[config.BOT_TOKEN] = mainBot;
  console.log('[main] bot launched');

  miniapp.ready(mainBot.telegram);
  startBackupLoop(mainBot.telegram);

  // --- relaunch any previously-approved clone bots ---
  for (const row of db.allClones()) {
    try {
      await launchClone(row.token, row.owner_id);
    } catch (err) {
      console.error(`[clone] failed to relaunch ${row.bot_username}:`, err.message);
    }
  }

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
