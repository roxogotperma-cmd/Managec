// Appeals + protection for admins + instant repeat effects.
const { e } = require('./emoji.js');
const { htmlEscape } = require('./parse');
const stateMachine = require('./stateMachine');

const HTML = { parse_mode: 'HTML' };
const LABEL = { ban: 'banned', mute: 'muted' };
const db = () => require('./database');
const table = () => {
  db().raw.exec('CREATE TABLE IF NOT EXISTS punishments (chat_id INTEGER, user_id INTEGER, type TEXT, PRIMARY KEY (chat_id, user_id))');
  return db().raw;
};
const lastAppeal = new Map();

const person = (u) => `<a href="tg://user?id=${u.id}">${htmlEscape(u.first_name || u.username || u.id)}</a>`;

// what is the user's restriction right now: 'ban', 'mute' or null
async function current(telegram, chatId, userId) {
  const m = await telegram.getChatMember(chatId, userId).catch(() => null);
  if (!m) return null;
  if (m.status === 'kicked') return 'ban';
  return m.status === 'restricted' && m.can_send_messages === false ? 'mute' : null;
}

function askAppeal(ctx, type, chatId) {
  const userId = ctx.from.id;
  if (Date.now() - (lastAppeal.get(`${chatId}:${userId}`) || 0) < 600000) {
    return ctx.reply('You already sent an appeal. Please wait 10 minutes.');
  }
  stateMachine.setState(userId, async (c, text) => {
    stateMachine.clearState(userId);
    lastAppeal.set(`${chatId}:${userId}`, Date.now());
    const chat = await c.telegram.getChat(chatId).catch(() => null);
    const body = `${e('📨')} <b>New appeal</b> (${LABEL[type]})\nGroup: ${htmlEscape((chat && chat.title) || chatId)}\nFrom: ${person(c.from)} (<code>${userId}</code>)\n${e('📝')} ${htmlEscape(text.slice(0, 1500))}`;
    const data = (act) => `ap|${chatId}|${userId}|${type}|${act}`;
    const extra = { ...HTML, reply_markup: { inline_keyboard: [[
      { text: type === 'ban' ? 'Unban' : 'Unmute', callback_data: data('yes'), style: 'success' },
      { text: 'Reject', callback_data: data('no'), style: 'danger' }
    ]] } };
    const admins = await c.telegram.getChatAdministrators(chatId).catch(() => []);
    const targets = [chatId, ...admins.filter((a) => !a.user.is_bot).map((a) => a.user.id)];
    const results = await Promise.allSettled(targets.map((t) => c.telegram.sendMessage(t, body, extra)));
    const sent = results.some((r) => r.status === 'fulfilled');
    await c.reply(sent ? '✅ Your appeal was sent to the admins.' : 'Could not send the appeal. Try again later.');
  });
  return ctx.reply(`${e('📨')} <b>Appeal</b>\nWrite your message below. It will be sent to the group and its admins.`, HTML);
}

// /start appeal_<type>_<chatId>_<userId>
async function handleAppealDeepLink(ctx, payload) {
  const m = payload.match(/^appeal_(ban|mute)_(-?\d+)_(\d+)$/);
  if (!m) return false;
  const [, type, chatId, targetId] = m;
  if (String(ctx.from.id) !== targetId) await ctx.reply('🚫 This appeal link is not for you.');
  else if (!(await current(ctx.telegram, chatId, ctx.from.id))) await ctx.reply('You are not banned or muted there now.');
  else await askAppeal(ctx, type, chatId);
  return true;
}

function protect(bot, commands) {
  const { resolveTarget } = require('./resolveTarget');
  const { isAdmin } = require('./permissions');

  for (const name of ['warn', 'dwarn', 'mute', 'dmute', 'smute', 'tmute', 'ban', 'dban', 'sban', 'tban', 'kick', 'dkick', 'skick']) {
    const run = commands[name];
    if (!run) continue;
    commands[name] = async (ctx, args) => {
      if (ctx.chat.type === 'private' || !(await isAdmin(ctx))) return run(ctx, args);
      const { target } = await resolveTarget(ctx, args);
      if (target) {
        const m = await ctx.telegram.getChatMember(ctx.chat.id, target.id).catch(() => null);
        if (m && (m.status === 'administrator' || m.status === 'creator')) {
          return ctx.reply('🛡️ That user is an admin. Admins cannot be warned, muted, banned or kicked.');
        }
      }
      const chatId = ctx.chat.id;
      await run(ctx, args);
      if (!target) return;
      const type = await current(ctx.telegram, chatId, target.id);
      if (!type) return;
      table().prepare('INSERT OR REPLACE INTO punishments VALUES (?, ?, ?)').run(chatId, target.id, type);
      // mute and ban replies already have an Appeal button; warnings that end in one need it too
      if (name.endsWith('warn') && bot.botInfo) {
        await ctx.telegram.sendMessage(chatId, `${person(target)} was ${LABEL[type]} after warnings.`, { ...HTML, reply_markup: { inline_keyboard: [[
          { text: '📨 Appeal', url: `https://t.me/${bot.botInfo.username}?start=appeal_${type}_${chatId}_${target.id}` }
        ]] } });
      }
    };
  }

  // plain /start in DM: tell the user where they are banned or muted
  const start = commands.start;
  commands.start = async (ctx, args) => {
    await start(ctx, args);
    if (ctx.chat.type !== 'private' || (args || '').trim()) return;
    for (const p of table().prepare('SELECT * FROM punishments WHERE user_id = ?').all(ctx.from.id).slice(0, 5)) {
      const type = await current(ctx.telegram, p.chat_id, ctx.from.id);
      if (!type) continue;
      const chat = await ctx.telegram.getChat(p.chat_id).catch(() => null);
      await ctx.reply(`🚫 You are ${LABEL[type]} in <b>${htmlEscape((chat && chat.title) || p.chat_id)}</b>.`, { ...HTML, reply_markup: { inline_keyboard: [[
        { text: '📨 Appeal', callback_data: `aps|${p.chat_id}|${type}`, style: 'primary' }
      ]] } });
    }
  };

  bot.action(/^aps\|(-?\d+)\|(ban|mute)$/, async (ctx) => {
    await ctx.answerCbQuery();
    if (await current(ctx.telegram, ctx.match[1], ctx.from.id)) await askAppeal(ctx, ctx.match[2], ctx.match[1]);
  });

  bot.action(/^ap\|(-?\d+)\|(\d+)\|(ban|mute)\|(yes|no)$/, async (ctx) => {
    const [, chatId, userId, type, act] = ctx.match;
    const m = await ctx.telegram.getChatMember(chatId, ctx.from.id).catch(() => null);
    if (!m || !(m.status === 'creator' || (m.status === 'administrator' && m.can_restrict_members))) {
      return ctx.answerCbQuery('Only admins with ban rights can do this.', { show_alert: true });
    }
    if (!(await current(ctx.telegram, chatId, Number(userId)))) return ctx.answerCbQuery('Already handled.', { show_alert: true });
    try {
      if (act === 'yes') {
        const { UNMUTED_PERMS } = require('./moderation');
        if (type === 'ban') await ctx.telegram.unbanChatMember(chatId, Number(userId), { only_if_banned: true });
        else await ctx.telegram.restrictChatMember(chatId, Number(userId), { permissions: UNMUTED_PERMS });
        table().prepare('DELETE FROM punishments WHERE chat_id = ? AND user_id = ?').run(chatId, userId);
      }
    } catch (err) {
      return ctx.answerCbQuery(`Failed: ${err.description || err.message}`.slice(0, 190), { show_alert: true });
    }
    const done = act === 'yes' ? (type === 'ban' ? 'unbanned' : 'unmuted') : 'rejected';
    await ctx.answerCbQuery('Done');
    await ctx.editMessageReplyMarkup({ inline_keyboard: [] }).catch(() => {});
    const alert = act === 'yes'
      ? `✅ <code>${userId}</code> was ${done} by ${person(ctx.from)}.`
      : `❌ Appeal of <code>${userId}</code> was rejected by ${person(ctx.from)}.`;
    await ctx.telegram.sendMessage(chatId, alert, HTML).catch(() => {});
    if (ctx.chat.type === 'private') await ctx.reply(alert, HTML);
    await ctx.telegram.sendMessage(Number(userId), act === 'yes' ? `✅ You were ${done}.` : '❌ Your appeal was rejected.').catch(() => {});
  });

  // second use of an effect is instant: resend the file Telegram already has
  const cache = new Map();
  for (const name of ['laundry', 'pat', 'quake', 'canny', 'pixel']) {
    const run = commands[name];
    if (!run) continue;
    commands[name] = async (ctx, args) => {
      const { target } = await resolveTarget(ctx, args);
      const key = `${name}:${(target || ctx.from).id}`;
      const hit = cache.get(key);
      if (hit && Date.now() - hit.at < 3600000) return hit.gif ? ctx.replyWithAnimation(hit.id) : ctx.replyWithPhoto(hit.id);
      const anim = ctx.replyWithAnimation.bind(ctx);
      const photo = ctx.replyWithPhoto.bind(ctx);
      ctx.replyWithAnimation = async (file) => { const m = await anim(file); const a = m.animation || m.document; if (a) cache.set(key, { id: a.file_id, gif: true, at: Date.now() }); return m; };
      ctx.replyWithPhoto = async (file) => { const m = await photo(file); if (m.photo) cache.set(key, { id: m.photo.at(-1).file_id, at: Date.now() }); return m; };
      ctx.replyWithChatAction('upload_video').catch(() => {});
      return run(ctx, args);
    };
  }
}

module.exports = { handleAppealDeepLink, protect };
