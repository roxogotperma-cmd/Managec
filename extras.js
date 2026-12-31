// Stage 4: reports, custom commands, auto messages, levelling.
const db = require('./database');
const { isAdmin } = require('./permissions');
const { htmlEscape } = require('./parse');
const { MUTED_PERMS } = require('./moderation');

const q = (sql) => db.raw.prepare(sql);
const day = (ago = 0) => new Date(Date.now() - ago * 86400000 + 19800000).toISOString().slice(0, 10); // IST

function register(bot, token, commands) {
  for (const sql of ['ALTER TABLE chats ADD COLUMN xp_off INTEGER DEFAULT 0', 'ALTER TABLE chats ADD COLUMN reports_off INTEGER DEFAULT 0']) {
    try { db.raw.exec(sql); } catch { /* exists */ }
  }
  db.raw.exec(`
    CREATE TABLE IF NOT EXISTS custom_cmds (chat_id INTEGER, name TEXT, reply TEXT, PRIMARY KEY (chat_id, name));
    CREATE TABLE IF NOT EXISTS automsg (chat_id INTEGER, token TEXT, text TEXT, every INTEGER, last INTEGER, PRIMARY KEY (chat_id, token));
    CREATE TABLE IF NOT EXISTS activity (chat_id INTEGER, user_id INTEGER, day TEXT, count INTEGER, PRIMARY KEY (chat_id, user_id, day));
  `);

  const out = {};
  const name = (id) => { const u = db.getUserById(id); return htmlEscape((u && (u.first_name || u.username)) || id); };
  const link = (id) => `<a href="tg://user?id=${id}">${name(id)}</a>`;
  const html = { parse_mode: 'HTML' };
  const group = (fn) => async (ctx, args) => (ctx.chat.type === 'private' ? null : fn(ctx, args));
  const admin = (fn) => group(async (ctx, args) => {
    if (!(await isAdmin(ctx))) return ctx.reply('🚫 This command is for admins only.');
    db.ensureChat(ctx.chat.id, ctx.chat.title);
    return fn(ctx, args);
  });

  // ---- reports: sent to the DM of every admin who has started the bot ----
  const lastReport = new Map();
  async function report(ctx) {
    const row = db.getChatRow(ctx.chat.id);
    const bad = ctx.message.reply_to_message;
    if (row && row.reports_off) return;
    if (!bad || bad.forum_topic_created) return ctx.reply('Reply to the message you want to report.');
    const admins = await ctx.getChatAdministrators();
    if (admins.some((a) => a.user.id === bad.from.id)) return ctx.reply('Admins cannot be reported.');
    const key = `${ctx.chat.id}:${ctx.from.id}`;
    if (Date.now() - (lastReport.get(key) || 0) < 60000) return;
    lastReport.set(key, Date.now());
    const chatPart = String(ctx.chat.id).replace('-100', '');
    const data = (act) => `r|${ctx.chat.id}|${bad.from.id}|${act}`;
    const text = `🚨 <b>Report</b> in ${htmlEscape(ctx.chat.title)}\nUser: ${link(bad.from.id)}\nBy: ${link(ctx.from.id)}\n<a href="https://t.me/c/${chatPart}/${bad.message_id}">Open message</a>`;
    let sent = 0;
    for (const a of admins) {
      if (a.user.is_bot) continue;
      try {
        await ctx.telegram.sendMessage(a.user.id, text, { ...html, reply_markup: { inline_keyboard: [
          [{ text: 'Mute', callback_data: data('mute') }, { text: 'Ban', callback_data: data('ban'), style: 'danger' }],
          [{ text: 'Ignore', callback_data: data('no') }]
        ] } });
        sent++;
      } catch { /* this admin never started the bot */ }
    }
    return ctx.reply(sent ? '✅ Report sent to the admins.' : 'No admin can receive reports yet. Admins: send /start to me in DM.');
  }
  out.report = group(report);

  bot.action(/^r\|(-?\d+)\|(\d+)\|(mute|ban|no)$/, async (ctx) => {
    const [, chatId, userId, act] = ctx.match;
    const m = await ctx.telegram.getChatMember(chatId, ctx.from.id).catch(() => null);
    const allowed = m && (m.status === 'creator' || (m.status === 'administrator' && m.can_restrict_members));
    if (!allowed) return ctx.answerCbQuery('You need ban rights in that group.', { show_alert: true });
    try {
      if (act === 'mute') await ctx.telegram.restrictChatMember(chatId, Number(userId), { permissions: MUTED_PERMS });
      if (act === 'ban') await ctx.telegram.banChatMember(chatId, Number(userId));
      await ctx.answerCbQuery('Done');
      await ctx.editMessageReplyMarkup({ inline_keyboard: [] });
    } catch (err) {
      await ctx.answerCbQuery(`Failed: ${err.description || err.message}`.slice(0, 190), { show_alert: true });
    }
  });

  // ---- custom commands ----
  out.add = admin(async (ctx, args) => {
    const [cmd = '', ...rest] = (args || '').trim().split(' ');
    const key = cmd.replace(/^\//, '').toLowerCase();
    const reply = rest.join(' ').trim();
    if (!/^\w{1,32}$/.test(key) || !reply) return ctx.reply('Usage: /add name reply text');
    if (commands[key]) return ctx.reply('That name is already a bot command.');
    q('INSERT OR REPLACE INTO custom_cmds VALUES (?, ?, ?)').run(ctx.chat.id, key, reply);
    return ctx.reply(`✅ /${key} saved.`);
  });
  out.remove = admin(async (ctx, args) => {
    q('DELETE FROM custom_cmds WHERE chat_id = ? AND name = ?').run(ctx.chat.id, (args || '').trim().replace(/^\//, '').toLowerCase());
    return ctx.reply('✅ Removed.');
  });
  out.commands = group(async (ctx) => {
    const list = q('SELECT name FROM custom_cmds WHERE chat_id = ?').all(ctx.chat.id).map((r) => `/${r.name}`);
    return ctx.reply(list.join('\n') || 'No custom commands yet.');
  });
  const custom = async (ctx, cmd) => {
    const row = q('SELECT reply FROM custom_cmds WHERE chat_id = ? AND name = ?').get(ctx.chat.id, cmd);
    if (row) await ctx.reply(row.reply);
  };

  // ---- auto messages ----
  out.automsg = admin(async (ctx, args) => {
    const [first = '', ...rest] = (args || '').trim().split(' ');
    if (first === 'off') {
      q('DELETE FROM automsg WHERE chat_id = ? AND token = ?').run(ctx.chat.id, token);
      return ctx.reply('Auto message is off.');
    }
    const minutes = parseInt(first, 10);
    const text = rest.join(' ').trim();
    if (!(minutes >= 10) || !text) return ctx.reply('Usage: /automsg 60 your message (minimum 10 minutes) or /automsg off');
    q('INSERT OR REPLACE INTO automsg VALUES (?, ?, ?, ?, ?)').run(ctx.chat.id, token, text, minutes, Date.now());
    return ctx.reply(`✅ I will post it every ${minutes} minutes.`);
  });
  const timer = setInterval(() => {
    if (bot.terminated) return clearInterval(timer);
    for (const r of q('SELECT * FROM automsg WHERE token = ?').all(token)) {
      if (Date.now() - r.last < r.every * 60000) continue;
      q('UPDATE automsg SET last = ? WHERE chat_id = ? AND token = ?').run(Date.now(), r.chat_id, token);
      bot.telegram.sendMessage(r.chat_id, r.text).catch((err) => console.error('[automsg]', err.message));
    }
  }, 60000);
  timer.unref();

  // ---- levelling: 1 XP per message, at most one every 10 seconds ----
  const lastXp = new Map();
  bot.use(async (ctx, next) => {
    const m = ctx.message;
    if (!m || ctx.chat.type === 'private') return next();
    if (m.text && /^@admins?\b/i.test(m.text) && m.reply_to_message) await report(ctx);
    if (!ctx.from.is_bot && !m.new_chat_members && !m.left_chat_member) {
      const key = `${ctx.chat.id}:${ctx.from.id}`;
      const row = db.getChatRow(ctx.chat.id);
      if (!(row && row.xp_off) && Date.now() - (lastXp.get(key) || 0) >= 10000) {
        lastXp.set(key, Date.now());
        q('INSERT INTO activity VALUES (?, ?, ?, 1) ON CONFLICT DO UPDATE SET count = count + 1').run(ctx.chat.id, ctx.from.id, day());
      }
    }
    return next();
  });

  const top = (title, since) => group(async (ctx) => {
    const rows = q('SELECT user_id, SUM(count) n FROM activity WHERE chat_id = ? AND day >= ? GROUP BY user_id ORDER BY n DESC LIMIT 10').all(ctx.chat.id, since());
    return ctx.reply(`🏆 <b>${title}</b>\n${rows.map((r, i) => `${i + 1}. ${name(r.user_id)}: ${r.n} XP`).join('\n') || 'No activity yet.'}`, html);
  });
  out.lb = top('Leaderboard', () => '0000');
  out.leaderboard = out.lb;
  out.daily = top('Today', () => day());
  out.weekly = top('Last 7 days', () => day(6));
  out.monthly = top('Last 30 days', () => day(29));
  out.rank = group(async (ctx) => {
    const r = ctx.message.reply_to_message;
    const user = r && !r.forum_topic_created ? r.from : ctx.from;
    const xp = q('SELECT COALESCE(SUM(count), 0) n FROM activity WHERE chat_id = ? AND user_id = ?').get(ctx.chat.id, user.id).n;
    const level = Math.floor(Math.sqrt(xp / 20));
    return ctx.reply(`⭐ ${link(user.id)}\nLevel ${level}, ${xp} XP\nNext level in ${20 * (level + 1) ** 2 - xp} XP`, html);
  });

  return { commands: out, custom };
}

module.exports = { register };
