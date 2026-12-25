const db = require('./database');
const { e } = require('./emoji.js');

// group owner check (not just admin) — Telegram chat "creator" status
async function isChatOwner(ctx) {
  if (!ctx.chat || ctx.chat.type === 'private') return false;
  try {
    const member = await ctx.telegram.getChatMember(ctx.chat.id, ctx.from.id);
    return member.status === 'creator';
  } catch {
    return false;
  }
}

function register(bot) {
  const commands = {};

  commands.forcejoin = async (ctx, args) => {
    if (ctx.chat.type === 'private') return;
    if (!(await isChatOwner(ctx))) {
      return ctx.reply(`${e('🚫')} Ye command sirf group ke owner use kar sakte hain.`, { parse_mode: 'HTML' });
    }
    const target = (args || '').trim();
    if (!target) {
      return ctx.reply(`${e('⚠️')} Use karo: <code>/forcejoin @channelusername</code> ya <code>/forcejoin off</code>`, { parse_mode: 'HTML' });
    }
    if (target.toLowerCase() === 'off') {
      db.setForceJoin(ctx.chat.id, null, false);
      return ctx.reply(`${e('✅')} Force-join band kar diya gaya.`, { parse_mode: 'HTML' });
    }

    let identifier = target;
    const tMatch = target.match(/t\.me\/(\w+)/i);
    if (tMatch) identifier = '@' + tMatch[1];
    if (!identifier.startsWith('@')) identifier = '@' + identifier;

    try {
      const chat = await ctx.telegram.getChat(identifier);
      db.setForceJoin(ctx.chat.id, identifier, true);
      await ctx.reply(`${e('✅')} Force-join set ho gaya: <b>${chat.title}</b>`, { parse_mode: 'HTML' });
    } catch (err) {
      await ctx.reply(
        `${e('❌')} Channel/group nahi mila. Check karo ki bot usme member/admin ho aur username public ho.`,
        { parse_mode: 'HTML' }
      );
    }
  };

  // Middleware: block non-members from sending messages in groups that have force-join enabled.
  bot.use(async (ctx, next) => {
    if (!ctx.chat || ctx.chat.type === 'private' || !ctx.message) return next();
    const row = db.getChatRow(ctx.chat.id);
    if (!row || !row.force_join_enabled || !row.force_join_target) return next();

    try {
      const member = await ctx.telegram.getChatMember(ctx.chat.id, ctx.from.id);
      if (['administrator', 'creator'].includes(member.status)) return next();
    } catch { /* ignore */ }

    try {
      const status = await ctx.telegram.getChatMember(row.force_join_target, ctx.from.id);
      if (['member', 'administrator', 'creator'].includes(status.status)) return next();
    } catch {
      // not a member (or lookup failed) — fall through to block
    }

    try { await ctx.deleteMessage(); } catch {}
    const link = row.force_join_target.startsWith('@')
      ? `https://t.me/${row.force_join_target.slice(1)}`
      : row.force_join_target;

    await ctx.reply(
      `${e('🔗')} <b>Pehle join karo</b>\nIs group mein message bhejne ke liye pehle neeche diye gaye channel/group ko join karo.`,
      {
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: `${e('👉')} Join`, url: link }]] }
      }
    );
    // do not call next() — message already removed and user informed
  });

  return commands;
}

module.exports = { register };
