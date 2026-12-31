// Stage 2: d/s/t punishment variants, purges, clean service, rules, blocklist.
const db = require('./database');
const { isAdmin } = require('./permissions');
const { htmlEscape } = require('./parse');

function register(bot, commands) {
  try { db.raw.exec('ALTER TABLE chats ADD COLUMN clean_service INTEGER DEFAULT 0'); } catch { /* exists */ }
  try { db.raw.exec('ALTER TABLE chats ADD COLUMN rules TEXT'); } catch { /* exists */ }
  db.raw.exec('CREATE TABLE IF NOT EXISTS blocklist (chat_id INTEGER, word TEXT, PRIMARY KEY (chat_id, word))');

  const out = {};
  const del = (ctx, id) => ctx.telegram.deleteMessage(ctx.chat.id, id).catch(() => {});

  // wraps a group command so only admins can run it
  const adminOnly = (fn) => async (ctx, args) => {
    if (ctx.chat.type === 'private') return;
    if (!(await isAdmin(ctx))) return ctx.reply('🚫 This command is for admins only.');
    return fn(ctx, args);
  };

  for (const base of ['mute', 'ban', 'kick']) {
    // d = also delete the replied message
    out[`d${base}`] = adminOnly(async (ctx, args) => {
      const replied = ctx.message.reply_to_message;
      await commands[base](ctx, args);
      if (replied && !replied.forum_topic_created) await del(ctx, replied.message_id);
    });
    // s = silent: delete the command, no public reply
    out[`s${base}`] = adminOnly(async (ctx, args) => {
      ctx.reply = async () => {};
      await commands[base](ctx, args);
      await del(ctx, ctx.message.message_id);
    });
  }
  // t = temporary: a duration such as 30m, 2h or 1d is required
  for (const base of ['mute', 'ban']) {
    out[`t${base}`] = adminOnly(async (ctx, args) => {
      if (!/(^|\s)\d+[smhdw](\s|$)/i.test(args || '')) return ctx.reply(`Usage: /t${base} @user 1h reason`);
      return commands[base](ctx, args);
    });
  }

  async function purge(ctx, args, silent) {
    const replied = ctx.message.reply_to_message;
    if (!replied || replied.forum_topic_created) return ctx.reply('Reply to the message where the purge should start.');
    const count = parseInt(args, 10);
    const cmdId = ctx.message.message_id;
    const end = count > 0 ? Math.min(replied.message_id + count - 1, cmdId) : cmdId;
    const ids = [];
    for (let i = replied.message_id; i <= end && ids.length < 1000; i++) ids.push(i);
    if (!ids.includes(cmdId)) ids.push(cmdId);
    for (let i = 0; i < ids.length; i += 100) {
      try {
        await ctx.telegram.callApi('deleteMessages', { chat_id: ctx.chat.id, message_ids: ids.slice(i, i + 100) });
      } catch (err) {
        return ctx.telegram.sendMessage(ctx.chat.id, `Could not delete: ${err.description || err.message}`);
      }
    }
    if (!silent) await ctx.telegram.sendMessage(ctx.chat.id, '🧹 Purge done.');
  }
  out.purge = adminOnly((ctx, args) => purge(ctx, args, false));
  out.spurge = adminOnly((ctx, args) => purge(ctx, args, true));
  out.del = adminOnly(async (ctx) => {
    if (ctx.message.reply_to_message) await del(ctx, ctx.message.reply_to_message.message_id);
    await del(ctx, ctx.message.message_id);
  });

  out.cleanservice = adminOnly(async (ctx, args) => {
    const mode = (args || '').trim().toLowerCase();
    if (mode !== 'on' && mode !== 'off') return ctx.reply('Usage: /cleanservice on or /cleanservice off');
    db.ensureChat(ctx.chat.id, ctx.chat.title);
    db.raw.prepare('UPDATE chats SET clean_service = ? WHERE id = ?').run(mode === 'on' ? 1 : 0, ctx.chat.id);
    return ctx.reply(`Clean service is now ${mode}.`);
  });

  out.setrules = adminOnly(async (ctx, args) => {
    const text = (args || '').trim() || (ctx.message.reply_to_message && ctx.message.reply_to_message.text);
    if (!text) return ctx.reply('Usage: /setrules your rules');
    db.ensureChat(ctx.chat.id, ctx.chat.title);
    db.raw.prepare('UPDATE chats SET rules = ? WHERE id = ?').run(text, ctx.chat.id);
    return ctx.reply('✅ Rules saved.');
  });
  out.rules = async (ctx) => {
    const row = db.getChatRow(ctx.chat.id);
    return ctx.reply(row && row.rules ? `📜 <b>Rules</b>\n${htmlEscape(row.rules)}` : 'No rules set yet.', { parse_mode: 'HTML' });
  };

  const words = (chatId) => db.raw.prepare('SELECT word FROM blocklist WHERE chat_id = ? ORDER BY word').all(chatId).map((r) => r.word);
  out.block = adminOnly(async (ctx, args) => {
    const word = (args || '').trim().toLowerCase();
    if (!word) return ctx.reply('Usage: /block word or phrase');
    db.raw.prepare('INSERT OR IGNORE INTO blocklist VALUES (?, ?)').run(ctx.chat.id, word);
    return ctx.reply('✅ Added to the blocklist.');
  });
  out.unblock = adminOnly(async (ctx, args) => {
    db.raw.prepare('DELETE FROM blocklist WHERE chat_id = ? AND word = ?').run(ctx.chat.id, (args || '').trim().toLowerCase());
    return ctx.reply('✅ Removed.');
  });
  out.blocklist = adminOnly(async (ctx) => ctx.reply(words(ctx.chat.id).join('\n') || 'The blocklist is empty.'));

  bot.use(async (ctx, next) => {
    const m = ctx.message;
    if (!m || ctx.chat.type === 'private') return next();
    if (m.new_chat_members || m.left_chat_member || m.pinned_message || m.new_chat_title || m.new_chat_photo) {
      const row = db.getChatRow(ctx.chat.id);
      if (row && row.clean_service) await del(ctx, m.message_id);
      return next();
    }
    const text = (m.text || m.caption || '').toLowerCase();
    if (text && words(ctx.chat.id).some((w) => text.includes(w)) && !(await isAdmin(ctx))) {
      return del(ctx, m.message_id);
    }
    return next();
  });

  return out;
}

module.exports = { register };
