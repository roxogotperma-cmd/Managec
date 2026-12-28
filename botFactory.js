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
const { backupNow, importBackup } = require('./backup');

const COMMAND_MENU = [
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
    const isOwnerDm = ctx.
