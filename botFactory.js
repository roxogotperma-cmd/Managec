const { Telegraf } = require('telegraf');
const db = require('./database');
const stateMachine = require('./stateMachine');

const moderation = require('./moderation');
const lock = require('./lock');
const forcejoin = require('./forcejoin');
const links = require('./links');
const idFeature = require('./id');
const broadcast = require('./broadcast');
const stats = require('./stats');
const rep = require('./rep');
const botAccess = require('./botAccess');
const clone = require('./clone');
const panel = require('./panel');

/**
 * Builds a fully-wired Telegraf bot instance.
 * @param {string} token
 * @param {function} launchCloneFn - async (token, ownerId) => username, used by /createbot
 */
function createBotInstance(token, launchCloneFn) {
  const bot = new Telegraf(token);
  let botUsername = null;
  bot.telegram.getMe().then((me) => { botUsername = me.username; }).catch(() => {});
  const getBotUsername = () => botUsername;

  // 1) Bot-level access gate (must run before anything else)
  const accessCommands = botAccess.register(bot);

  // 2) Track every user we see + daily message counter
  bot.use(async (ctx, next) => {
    if (ctx.from) db.upsertUser(ctx.from, ctx.chat ? ctx.chat.id : null);
    if (ctx.chat) db.ensureChat(ctx.chat.id, ctx.chat.title);
    if (ctx.message) db.bumpMsgStat();
    return next();
  });

  // 3) Pending multi-step DM flows (appeal text, broadcast text, clone wizard answers)
  bot.use(async (ctx, next) => {
    const msg = ctx.message;
    if (ctx.chat && ctx.chat.type === 'private' && msg && msg.text && !msg.text.startsWith('/') && !msg.text.startsWith('.')) {
      if (stateMachine.hasState(ctx.from.id)) {
        await stateMachine.handle(ctx, msg.text);
        return;
      }
    }
    return next();
  });

  // 4) Group protections (order matters: gban -> forcejoin -> links)
  const modCommands = moderation.register(bot, getBotUsername);
  const lockCommands = lock.register(bot);
  const forcejoinCommands = forcejoin.register(bot);
  const linksCommands = links.register(bot);

  // 5) Feature commands
  const idCommands = idFeature.register(bot);
  const broadcastCommands = broadcast.register(bot);
  const statsCommands = stats.register(bot);
  const repCommands = rep.register(bot);
  const cloneCommands = clone.register(bot, launchCloneFn);
  const panelCommands = panel.register(bot);

  const commands = Object.assign(
    {},
    accessCommands, modCommands, lockCommands, forcejoinCommands, linksCommands,
    idCommands, broadcastCommands, statsCommands, repCommands, cloneCommands, panelCommands
  );

  // 6) Command router: works with BOTH "/" and "." prefixes
  bot.on('text', async (ctx) => {
    const text = ctx.message.text;
    if (!(text.startsWith('/') || text.startsWith('.'))) return;
    const body = text.slice(1);
    const [cmdRaw, ...rest] = body.split(' ');
    const cmd = cmdRaw.split('@')[0].toLowerCase();
    const args = rest.join(' ');
    if (commands[cmd]) {
      try {
        await commands[cmd](ctx, args);
      } catch (err) {
        console.error(`[cmd:${cmd}]`, err);
      }
    }
  });

  bot.catch((err, ctx) => {
    console.error('[bot error]', err);
  });

  return bot;
}

module.exports = { createBotInstance };
