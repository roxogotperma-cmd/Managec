// Stage 5: giveaways and the button builder.
const db = require('./database');
const { isAdmin } = require('./permissions');
const { htmlEscape } = require('./parse');
const stateMachine = require('./stateMachine');

const q = (sql) => db.raw.prepare(sql);
const UNITS = { m: 60000, h: 3600000, d: 86400000 };

function register(bot, token) {
  db.raw.exec(`
    CREATE TABLE IF NOT EXISTS giveaways (id INTEGER PRIMARY KEY AUTOINCREMENT, token TEXT, chat_id INTEGER, message_id INTEGER,
      prize TEXT, winners INTEGER, ends INTEGER, done INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS giveaway_entries (gid INTEGER, user_id INTEGER, name TEXT, PRIMARY KEY (gid, user_id));
  `);
  const out = {};
  const count = (gid) => q('SELECT COUNT(*) c FROM giveaway_entries WHERE gid = ?').get(gid).c;
  const joinKeyboard = (gid) => ({ inline_keyboard: [[{ text: `🎉 Join (${count(gid)})`, callback_data: `g|${gid}`, style: 'success' }]] });

  async function finish(g) {
    q('UPDATE giveaways SET done = 1 WHERE id = ?').run(g.id);
    const entries = q('SELECT * FROM giveaway_entries WHERE gid = ? ORDER BY RANDOM() LIMIT ?').all(g.id, g.winners);
    const names = entries.map((w) => `<a href="tg://user?id=${w.user_id}">${htmlEscape(w.name || w.user_id)}</a>`);
    const text = names.length
      ? `🎊 <b>Giveaway over</b>\nPrize: ${htmlEscape(g.prize)}\nWinners: ${names.join(', ')}`
      : `🎁 Giveaway for ${htmlEscape(g.prize)} ended with no entries.`;
    await bot.telegram.editMessageReplyMarkup(g.chat_id, g.message_id, undefined, { inline_keyboard: [] }).catch(() => {});
    await bot.telegram.sendMessage(g.chat_id, text, { parse_mode: 'HTML' }).catch((err) => console.error('[giveaway]', err.message));
  }

  out.giveaway = async (ctx, args) => {
    if (ctx.chat.type === 'private') return ctx.reply('Use this in your group.');
    if (!(await isAdmin(ctx))) return ctx.reply('🚫 This command is for admins only.');
    const m = /^(\d+)([mhd])\s+(\d+)\s+([\s\S]+)$/i.exec((args || '').trim());
    const length = m ? Number(m[1]) * UNITS[m[2].toLowerCase()] : 0;
    const winners = m ? Number(m[3]) : 0;
    if (!length || length > 30 * UNITS.d || winners < 1 || winners > 20) {
      return ctx.reply('Usage: /giveaway 1h 2 Prize name\n(time m/h/d up to 30d, then number of winners up to 20, then the prize)');
    }
    const prize = m[4].slice(0, 300);
    const id = q('INSERT INTO giveaways (token, chat_id, prize, winners, ends) VALUES (?, ?, ?, ?, ?)')
      .run(token, ctx.chat.id, prize, winners, Date.now() + length).lastInsertRowid;
    const msg = await ctx.reply(`🎁 <b>Giveaway</b>\nPrize: ${htmlEscape(prize)}\nWinners: ${winners}\nEnds in: ${m[1]}${m[2].toLowerCase()}`,
      { parse_mode: 'HTML', reply_markup: joinKeyboard(id) });
    q('UPDATE giveaways SET message_id = ? WHERE id = ?').run(msg.message_id, id);
  };

  out.endgiveaway = async (ctx) => {
    if (ctx.chat.type === 'private' || !(await isAdmin(ctx))) return;
    const replied = ctx.message.reply_to_message;
    const g = replied && q('SELECT * FROM giveaways WHERE chat_id = ? AND message_id = ? AND done = 0').get(ctx.chat.id, replied.message_id);
    if (!g) return ctx.reply('Reply to a running giveaway message.');
    return finish(g);
  };

  bot.action(/^g\|(\d+)$/, async (ctx) => {
    const g = q('SELECT * FROM giveaways WHERE id = ? AND token = ?').get(Number(ctx.match[1]), token);
    if (!g || g.done || g.chat_id !== ctx.chat.id) return ctx.answerCbQuery('This giveaway has ended.');
    const added = q('INSERT OR IGNORE INTO giveaway_entries VALUES (?, ?, ?)').run(g.id, ctx.from.id, ctx.from.first_name || ctx.from.username || '').changes;
    await ctx.answerCbQuery(added ? 'You are in! 🎉' : 'You have already joined.');
    if (added) await ctx.editMessageReplyMarkup(joinKeyboard(g.id)).catch(() => {});
  });

  const timer = setInterval(() => {
    if (bot.terminated) return clearInterval(timer);
    for (const g of q('SELECT * FROM giveaways WHERE token = ? AND done = 0 AND ends <= ?').all(token, Date.now())) finish(g);
  }, 30000);
  timer.unref();

  // ---- button builder: /buttons in DM -> message link -> button lines ----
  out.buttons = async (ctx) => {
    if (ctx.chat.type !== 'private') return ctx.reply('Open my DM and send /buttons.');
    const userId = ctx.from.id;
    const stop = (c, text) => { stateMachine.clearState(userId); return c.reply(text); };
    stateMachine.setState(userId, async (c, link) => {
      const m = /t\.me\/(?:c\/(\d+)|(\w{4,}))\/(?:\d+\/)?(\d+)/.exec(link);
      if (!m) return stop(c, 'That is not a message link. Send /buttons to try again.');
      const chatId = m[1] ? Number(`-100${m[1]}`) : `@${m[2]}`;
      const allowed = async () => {
        const member = await bot.telegram.getChatMember(chatId, userId).catch(() => null);
        return member && (member.status === 'creator' || (member.status === 'administrator' && (member.can_edit_messages || member.can_change_info)));
      };
      if (!(await allowed())) return stop(c, 'You need to be an admin there, and I must be in that chat.');
      stateMachine.setState(userId, async (c2, text) => {
        const rows = text.split('\n').filter((l) => l.trim()).map((line) => line.split('|').map((part) => {
          const b = /^\s*(.+?)\s+-\s+((?:https?:\/\/|tg:\/\/)\S+)\s*$/.exec(part);
          return b && { text: b[1], url: b[2] };
        }));
        if (!rows.length || rows.flat().some((b) => !b)) return c2.reply('Wrong format. Example:\nChannel - https://t.me/name | Chat - https://t.me/name2\nSend again, or /buttons to restart.');
        if (!(await allowed())) return stop(c2, 'You are no longer an admin there.');
        try {
          await bot.telegram.editMessageReplyMarkup(chatId, Number(m[3]), undefined, { inline_keyboard: rows });
        } catch (err) {
          return stop(c2, `Could not edit: ${err.description || err.message}`);
        }
        return stop(c2, '✅ Buttons added.');
      });
      return c.reply('Now send the buttons, one row per line:\nText - https://link\nUse | for two buttons in one row.');
    });
    return ctx.reply('Send the link of a message that I posted, or a post in a channel where I can edit messages.');
  };

  return out;
}

module.exports = { register };
