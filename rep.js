const { e } = require('./emoji.js');
const { isAdmin } = require('./permissions');

function parseMessageLink(link) {
  // https://t.me/c/1234567890/42   (private chat: internal id, prefix with -100)
  let m = link.match(/t\.me\/c\/(\d+)\/(\d+)/);
  if (m) return { chatId: Number('-100' + m[1]), messageId: Number(m[2]) };

  // https://t.me/somepublicchannel/42
  m = link.match(/t\.me\/([A-Za-z0-9_]+)\/(\d+)/);
  if (m) return { chatId: '@' + m[1], messageId: Number(m[2]) };

  return null;
}

function register(bot) {
  const commands = {};

  commands.rep = async (ctx, args) => {
    if (ctx.chat.type === 'private') return;
    if (!(await isAdmin(ctx))) return ctx.reply(`${e('🚫')} Sirf admins ye command use kar sakte hain.`, { parse_mode: 'HTML' });

    const text = (args || '').trim();
    const firstSpace = text.indexOf(' ');
    if (firstSpace === -1) {
      return ctx.reply(`${e('⚠️')} Use karo: <code>/rep (message link) text</code>`, { parse_mode: 'HTML' });
    }
    const link = text.slice(0, firstSpace);
    const replyText = text.slice(firstSpace + 1).trim();
    const parsed = parseMessageLink(link);
    if (!parsed || !replyText) {
      return ctx.reply(`${e('⚠️')} Use karo: <code>/rep (message link) text</code>`, { parse_mode: 'HTML' });
    }

    try {
      await ctx.telegram.sendMessage(parsed.chatId, replyText, { reply_to_message_id: parsed.messageId });
    } catch (err) {
      await ctx.reply(`${e('❌')} Reply nahi bhej paya: ${err.description || err.message}`, { parse_mode: 'HTML' });
    }
  };

  return commands;
}

module.exports = { register };
