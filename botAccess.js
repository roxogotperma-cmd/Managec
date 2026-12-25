const db = require('./database');
const { e } = require('./emoji.js');
const { isOwner } = require('./permissions');
const { resolveTarget } = require('./resolveTarget');

// NOTE: group-level /ban (moderation.js) is different from this.
// These two commands control whether someone can use THIS BOT at all
// (works in the bot's DM / any chat it's in), not whether they're in a group.

function register(bot) {
  const commands = {};

  commands.botban = async (ctx, args) => {
    if (!isOwner(ctx)) return ctx.reply(`${e('🚫')} Sirf owner.`, { parse_mode: 'HTML' });
    const { target, error } = await resolveTarget(ctx, args);
    if (error || !target) return ctx.reply(`${e('⚠️')} User ID ya @username do.`, { parse_mode: 'HTML' });
    db.setBotBanned(target.id, true);
    await ctx.reply(`${e('🚫')} User <code>${target.id}</code> ab bot use nahi kar sakta.`, { parse_mode: 'HTML' });
  };

  commands.botunban = async (ctx, args) => {
    if (!isOwner(ctx)) return ctx.reply(`${e('🚫')} Sirf owner.`, { parse_mode: 'HTML' });
    const { target, error } = await resolveTarget(ctx, args);
    if (error || !target) return ctx.reply(`${e('⚠️')} User ID ya @username do.`, { parse_mode: 'HTML' });
    db.setBotBanned(target.id, false);
    await ctx.reply(`${e('✅')} User <code>${target.id}</code> wapas bot use kar sakta hai.`, { parse_mode: 'HTML' });
  };

  commands.remove = async (ctx, args) => {
    if (!isOwner(ctx)) return ctx.reply(`${e('🚫')} Sirf owner.`, { parse_mode: 'HTML' });
    const { target, error } = await resolveTarget(ctx, args);
    if (error || !target) return ctx.reply(`${e('⚠️')} User ID ya @username do.`, { parse_mode: 'HTML' });
    db.removeUserData(target.id);
    await ctx.reply(`${e('🗑️')} User <code>${target.id}</code> ka saara data remove kar diya gaya.`, { parse_mode: 'HTML' });
  };

  // Global gate: blocks bot-banned users everywhere this bot is used.
  bot.use(async (ctx, next) => {
    if (!ctx.from) return next();
    if (db.isBotBanned(ctx.from.id)) {
      if (ctx.chat && ctx.chat.type === 'private') {
        await ctx.reply(`${e('🚫')} <b>Banned Account</b>\nAap is bot ko use nahi kar sakte.`, { parse_mode: 'HTML' });
      }
      return; // swallow the update
    }
    return next();
  });

  return commands;
}

module.exports = { register };
