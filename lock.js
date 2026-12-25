const db = require('./database');
const { isAdmin } = require('./permissions');
const { e } = require('./emoji.js');
const { UNMUTED_PERMS } = require('./moderation');

const LOCKED_PERMS = Object.fromEntries(Object.keys(UNMUTED_PERMS).map(k => [k, false]));

function register(bot) {
  const commands = {};

  commands.lockall = async (ctx) => {
    if (ctx.chat.type === 'private') return;
    if (!(await isAdmin(ctx))) return ctx.reply(`${e('🚫')} Sirf admins ye command use kar sakte hain.`, { parse_mode: 'HTML' });
    try {
      await ctx.telegram.setChatPermissions(ctx.chat.id, LOCKED_PERMS);
      db.setLocked(ctx.chat.id, true);
      await ctx.reply(`${e('🔒')} Group lock kar diya gaya — sirf admins hi message bhej sakte hain.`, { parse_mode: 'HTML' });
    } catch (err) {
      await ctx.reply(`${e('❌')} ${err.description || err.message}`, { parse_mode: 'HTML' });
    }
  };

  commands.unlockall = async (ctx) => {
    if (ctx.chat.type === 'private') return;
    if (!(await isAdmin(ctx))) return ctx.reply(`${e('🚫')} Sirf admins ye command use kar sakte hain.`, { parse_mode: 'HTML' });
    try {
      await ctx.telegram.setChatPermissions(ctx.chat.id, UNMUTED_PERMS);
      db.setLocked(ctx.chat.id, false);
      await ctx.reply(`${e('🔓')} Group unlock kar diya gaya — sab members normally message bhej sakte hain.`, { parse_mode: 'HTML' });
    } catch (err) {
      await ctx.reply(`${e('❌')} ${err.description || err.message}`, { parse_mode: 'HTML' });
    }
  };

  return commands;
}

module.exports = { register };
