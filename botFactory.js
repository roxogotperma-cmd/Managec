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
const ownerPanel = require('./ownerPanel');
const panel = require('./panel');
const warn = require('./warn');
const filters = require('./filters');
const welcome = require('./welcome');
const antiflood = require('./antiflood');
const fun = require('./fun');
const effects = require('./effects');
const dmpanel = require('./dmpanel');
const modextra = require('./modextra');
const funextra = require('./funextra');
const extras = require('./extras');
const giveaway = require('./giveaway');
const { backupNow, importBackup } = require('./backup');

const COMMAND_MENU = [
  { command: 'settings', description: 'Group settings panel (DM)' },
  { command: 'purge', description: 'Delete messages (reply)' },
  { command: 'rules', description: 'Show group rules' },
  { command: 'cleanservice', description: 'Delete join/leave/pin notices' },
  { command: 'block', description: 'Blocklist a word' },
  { command: 'roll', description: 'Roll dice' },
  { command: '8ball', description: 'Magic 8-ball' },
  { command: 'report', description: 'Report a message (reply)' },
  { command: 'rank', description: 'Your level' },
  { command: 'lb', description: 'Leaderboard' },
  { command: 'commands', description: 'Custom commands' },
  { command: 'giveaway', description: 'Start a giveaway' },
  { command: 'buttons', description: 'Add buttons to a post (DM)' },
  { command: 'laundry', description: 'Spin an avatar' },
  { command: 'pat', description: 'Pat someone' },
  { command: 'start', description: 'Open the bot panel' },
  { command: 'ban', description: 'Ban a user (optional duration + reason)' },
  { command: 'mute', description: 'Mute a user (optional duration + reason)' },
  { command: 'kick', description: 'Remove a user from the group' },
  { command: 'kickme', description: 'Leave the group yourself' },
  { command: 'gban', description: 'Globally ban a user across all groups' },
  { command: 'ungban', description: 'Remove a global ban' },
  { command: 'promote', description: 'Promote a user to admin' },
  { command: 'demote', description: 'Demote an admin' },
  { command: 'approve', description: 'Exempt a user from filters/restrictions' },
  { command: 'unapprove', description: 'Remove a user\'s exemption' },
  { command: 'warn', description: 'Warn a user' },
  { command: 'dwarn', description: 'Warn a user and delete their message' },
  { command: 'warncount', description: 'Set warnings needed before a ban' },
  { command: 'resetwarn', description: 'Reset a user\'s warnings' },
  { command: 'filter', description: 'Save an auto-reply (reply to a message)' },
  { command: 'filters', description: 'List saved filters' },
  { command: 'stopfilter', description: 'Remove a filter' },
  { command: 'verify', description: 'New member verification on/off' },
  { command: 'welcome', description: 'Set the welcome message' },
  { command: 'antiflood', description: 'Mute users who flood consecutively' },
  { command: 'lockall', description: 'Lock the group (admins only can chat)' },
  { command: 'unlockall', description: 'Unlock the group' },
  { command: 'forcejoin', description: 'Require membership of a channel/group' },
  { command: 'links', description: 'Toggle the link/mention filter' },
  { command: 'id', description: 'Show your ID / a user\'s ID' },
  { command: 'rep', description: 'Reply to a message via its link' },
  { command: 'bdc', description: 'Broadcast a message (owner only)' },
  { command: 'stats', description: 'Show bot usage stats' },
  { command: 'gay', description: 'Gay meter' },
  { command: 'dick', description: 'Size meter' },
  { command: 'virgin', description: 'Virgin meter' },
  { command: 'luck', description: 'Luck meter' },
  { command: 'flush', description: 'Flush someone' },
  { command: 'backup', description: 'Backup database now (owner)' },
  { command: 'db', description: 'Upload database (owner)' },
  { command: 'createbot', description: 'Create your own group manager bot' },
  { command: 'mybots', description: 'Manage your clone bots (owner only)' }
];

/**
 * Builds a fully-wired Telegraf bot instance.
 * @param {string} token
 * @param {number} instanceOwnerId - the Telegram ID that owns THIS bot
 *   (config.OWNER_ID for the main bot, or the clone's registered owner).
 * @param {object} deps
 * @param {function} deps.launchCloneFn - async (token, ownerId) => username
 * @param {function} deps.terminateCloneFn - async (token) => void
 * @param {function} deps.getRegistry - () => { [token]: TelegrafBotInstance }
 * @param {boolean} deps.isMainBot - only the main bot gets the clone-creation
 *   and clone-management (owner panel) features.
 */
function createBotInstance(token, instanceOwnerId, deps = {}) {
  const { launchCloneFn, terminateCloneFn, getRegistry, isMainBot } = deps;
  const bot = new Telegraf(token);

  let waitingForDb = false;
  // must run before every other handler so nothing else swallows the file
  bot.use(async (ctx, next) => {
    const doc = ctx.message && ctx.message.document;
    const isOwnerDm = ctx.chat && ctx.chat.type === 'private' && String(ctx.from.id) === require('./config').OWNER_ID;
    if (ctx.message && ctx.message.text === '/cancel') waitingForDb = false;
    if (!waitingForDb || !doc || !isOwnerDm) return next();
    waitingForDb = false;
    try {
      await importBackup(ctx.telegram, doc.file_id);
    } catch (err) {
      return ctx.reply(`Upload failed: ${err.message}`);
    }
    await ctx.reply('Database accepted. Restarting to load it...');
    setTimeout(() => process.exit(1), 1500); // the host restarts us, restore loads the file
  });

  // Makes ctx.instanceOwnerId available in every handler (used by permissions.js).
  bot.context.instanceOwnerId = instanceOwnerId;

  let botUsername = null;
  bot.telegram.getMe().then((me) => {
    botUsername = me.username;
    bot.telegram.setMyCommands(COMMAND_MENU).catch(() => { /* non-critical */ });
  }).catch(() => {});
  const getBotUsername = () => botUsername;

  // 1) Bot-level access gate (must run before anything else)
  const accessCommands = botAccess.register(bot);

  // 2) Track every user/chat we see, daily message counter, and which groups
  //    this specific bot token is active in (needed for cross-bot /bdc).
  bot.use(async (ctx, next) => {
    if (ctx.from) db.upsertUser(ctx.from, ctx.chat ? ctx.chat.id : null);
    // also remember replied-to users and new members, so @username works for them
    const m = ctx.message;
    if (m) {
      const extra = [m.reply_to_message && m.reply_to_message.from, ...(m.new_chat_members || [])];
      for (const u of extra) if (u && !u.is_bot) db.upsertUser(u, ctx.chat.id);
    }
    if (ctx.chat) {
      db.ensureChat(ctx.chat.id, ctx.chat.title);
      if (ctx.chat.type !== 'private') db.upsertBotChat(token, ctx.chat.id, ctx.chat.title);
    }
    if (ctx.message) db.bumpMsgStat();
    return next();
  });

  // Stop tracking a group once the bot is removed from it.
  bot.on('my_chat_member', (ctx) => {
    const status = ctx.myChatMember.new_chat_member.status;
    if (status === 'left' || status === 'kicked') {
      db.removeBotChat(token, ctx.chat.id);
    }
  });

  // 3) Pending multi-step DM flows (appeal text, broadcast text, clone wizard, verification code)
  bot.use(async (ctx, next) => {
    const msg = ctx.message;
    if (ctx.chat && ctx.chat.type === 'private' && msg && msg.text && !msg.text.startsWith('/') && !msg.text.startsWith('.') && !msg.text.startsWith('!')) {
      if (stateMachine.hasState(ctx.from.id)) {
        await stateMachine.handle(ctx, msg.text);
        return;
      }
    }
    return next();
  });

  // 4) Group protections (order matters: gban -> antiflood -> forcejoin -> links -> filters -> welcome)
  const modCommands = moderation.register(bot, getBotUsername);
  const lockCommands = lock.register(bot);
  const warnCommands = warn.register(bot);
  const antifloodCommands = antiflood.register(bot);
  const forcejoinCommands = forcejoin.register(bot);
  const linksCommands = links.register(bot);
  const filtersCommands = filters.register(bot);
  const welcomeCommands = welcome.register(bot, getBotUsername);

  // 5) Feature commands
  const idCommands = idFeature.register(bot);
  const broadcastCommands = broadcast.register(bot, token, getRegistry);
  const statsCommands = stats.register(bot);
  const repCommands = rep.register(bot);
  const panelCommands = panel.register(bot);

  let cloneCommands = {};
  let ownerPanelCommands = {};
  if (isMainBot) {
    cloneCommands = clone.register(bot, launchCloneFn);
    ownerPanelCommands = ownerPanel.register(bot, terminateCloneFn);
  }

  const commands = Object.assign(
    {},
    fun.register(),
    effects.register(),
    accessCommands, modCommands, lockCommands, warnCommands, antifloodCommands,
    forcejoinCommands, linksCommands, filtersCommands, welcomeCommands,
    idCommands, broadcastCommands, statsCommands, repCommands, panelCommands,
    cloneCommands, ownerPanelCommands
  );

  const funSet = funextra.register(commands);
  Object.assign(commands, funSet.commands);

  Object.assign(commands, dmpanel.register(bot, token, funSet.names));
  // /start in DM (without a deep link) also offers the settings panel
  const start = commands.start;
  commands.start = async (ctx, args) => {
    await start(ctx, args);
    // the Mini App is signed with the main bot's token, so only the main bot offers it
    const appUrl = isMainBot && process.env.RENDER_EXTERNAL_URL;
    if (appUrl && ctx.chat.type === 'private' && !(args || '').trim()) {
      await ctx.reply('Or open the app:', { reply_markup: { inline_keyboard: [[{ text: '📱 Open Mini App', web_app: { url: `${appUrl}/app` } }]] } });
    }
    if (ctx.chat.type === 'private' && !(args || '').trim()) {
      await ctx.reply('Manage your groups:', { reply_markup: { inline_keyboard: [[{ text: '⚙️ Settings', callback_data: 'p|0|list', style: 'primary' }]] } });
    }
  };

  Object.assign(commands, modextra.register(bot, commands));

  const extra = extras.register(bot, token, commands);
  Object.assign(commands, extra.commands);

  Object.assign(commands, giveaway.register(bot, token));

  // must come after every command is registered
  require('./appeal').protect(bot, commands);

  // Owner: force a backup right now and see the exact error if it fails
  commands.backup = async (ctx) => {
    const config = require('./config');
    if (String(ctx.from.id) !== config.OWNER_ID) return;
    const err = await backupNow(ctx.telegram);
    return ctx.reply(err ? `Backup failed: ${err}` : 'Backup uploaded and pinned.');
  };

  // Owner: /db in DM, then send the file
  commands.db = async (ctx) => {
    if (ctx.chat.type !== 'private') return ctx.reply('Use /db in my DM.');
    if (String(ctx.from.id) !== require('./config').OWNER_ID) return ctx.reply(`Owner only. Your ID: ${ctx.from.id}`);
    waitingForDb = true;
    return ctx.reply('Send the database file (database.gzp or .sqlite, max 20 MB). /cancel to stop.');
  };
  commands.cancel = commands.cancel || (async (ctx) => {
    if (String(ctx.from.id) !== require('./config').OWNER_ID) return;
    waitingForDb = false;
    return ctx.reply('Cancelled.');
  });

  // 6) Command router: works with "/", "." AND "!" prefixes
  bot.on('text', async (ctx) => {
    const text = ctx.message.text;
    if (!(text.startsWith('/') || text.startsWith('.') || text.startsWith('!'))) return;
    const body = text.slice(1);
    const [cmdRaw, ...rest] = body.split(' ');
    const cmd = cmdRaw.split('@')[0].toLowerCase();
    const args = rest.join(' ');
    if (!commands[cmd] && ctx.chat.type !== 'private') await extra.custom(ctx, cmd).catch((err) => console.error('[custom]', err.message));
    if (commands[cmd]) {
      try {
        await commands[cmd](ctx, args);
      } catch (err) {
        console.error(`[cmd:${cmd}]`, err);
      }
    }
  });

  bot.catch((err) => {
    console.error('[bot error]', err);
  });

  return bot;
}

module.exports = { createBotInstance };
