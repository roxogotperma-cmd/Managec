// DM settings panel: /settings -> pick a group -> pick a module -> tap to change.
const db = require('./database');
const stateMachine = require('./stateMachine');
const { htmlEscape } = require('./parse');
const { e } = require('./emoji.js');
const { UNMUTED_PERMS, MUTED_PERMS } = require('./moderation');

const btn = (text, data, style) => ({ text, data, style });

// swap known emoji for premium ones, leaving <code> samples untouched
const premium = (html) => html.split(/(<code>[\s\S]*?<\/code>)/).map((part, i) => (i % 2 ? part
  : part.replace(/\p{Extended_Pictographic}\uFE0F?/gu, (c) => e(c)))).join('');

// a page is a list of html strings and button rows, in the order they appear
const toRich = (page) => premium(page.map((item) => (typeof item === 'string' ? item
  : `<tg-button-row align="center">${item.map((b) => (b.data
    ? `<tg-button type="callback_data"${b.style ? ` style="${b.style}"` : ''} data="${b.data}">${htmlEscape(b.text)}</tg-button>`
    : `<tg-button type="disabled">${htmlEscape(b.text)}</tg-button>`)).join('')}</tg-button-row>`)).join(''));

const table = (head, rows) => `<table bordered striped><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`;
const chunk = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

function register(bot, token, funNames = []) {
  try { db.raw.exec("ALTER TABLE chats ADD COLUMN warn_action TEXT DEFAULT 'ban'"); } catch { /* exists */ }
  try { db.raw.exec('ALTER TABLE chats ADD COLUMN verify_enabled INTEGER DEFAULT 1'); } catch { /* exists */ }

  async function isChatAdmin(chatId, userId) {
    try {
      const m = await bot.telegram.getChatMember(chatId, userId);
      return m.status === 'creator' || m.status === 'administrator';
    } catch { return false; }
  }

  async function show(ctx, page) {
    const base = { chat_id: ctx.chat.id, ...(ctx.callbackQuery ? { message_id: ctx.callbackQuery.message.message_id } : {}) };
    const rich = ctx.callbackQuery ? 'editMessageText' : 'sendRichMessage';
    const html = toRich(page);
    // fallback for when Telegram rejects the rich version: plain text + normal keyboard
    const text = page.filter((x) => typeof x === 'string').join('\n')
      .replace(/<\/(tr|p|h\d|blockquote)>/g, '\n').replace(/<\/t[dh]>/g, '  ').replace(/<(?!\/?(b|code)>)[^>]*>/g, '');
    const keyboard = page.filter(Array.isArray).map((r) => r.map((b) => ({ text: b.text, callback_data: b.data || 'noop', ...(b.style ? { style: b.style } : {}) })));
    const attempts = [
      [rich, { rich_message: { html } }],
      [rich, { rich_message: { html: html.replace(/<\/?tg-emoji[^>]*>/g, '') } }],
      [ctx.callbackQuery ? 'editMessageText' : 'sendMessage', { text, parse_mode: 'HTML', reply_markup: { inline_keyboard: keyboard } }]
    ];
    for (const [method, payload] of attempts) {
      try {
        return await ctx.telegram.callApi(method, { ...base, ...payload });
      } catch (err) {
        if (/not modified/.test(err.description || '')) return null;
        console.error('[panel]', method, err.description || err.message);
      }
    }
    return null;
  }

  // the admin's groups, shown as a switcher on top of every page
  const groups = new Map();
  async function myGroups(userId, fresh) {
    if (!fresh && groups.has(userId)) return groups.get(userId);
    const chats = db.getChatsForToken(token);
    const checks = await Promise.all(chats.map((c) => isChatAdmin(c.chat_id, userId)));
    const mine = chats.filter((c, i) => checks[i]).slice(0, 24);
    groups.set(userId, mine);
    return mine;
  }

  async function groupList(ctx) {
    const mine = await myGroups(ctx.from.id, true);
    if (!mine.length) return show(ctx, ['<p>No groups found. Add me to your group as admin, send one message there, then use /settings again.</p>']);
    return render(ctx, mine[0].chat_id, 'home');
  }

  const onOff = (v) => (v ? 'ON' : 'OFF');
  const back = (chatId, to = 'home') => [btn('← Back', `p|${chatId}|${to}`)];
  const toggle = (chatId, key, on) => [btn(on ? 'Disable module' : 'Enable module', `p|${chatId}|${key}|${on ? 0 : 1}`, on ? 'danger' : 'success')];
  const words = (id) => db.raw.prepare('SELECT word FROM blocklist WHERE chat_id = ? ORDER BY word').all(id).map((r) => r.word);

  // standard module page: heading, description, command table, current settings
  const page = (title, about, commands, current) => [
    `<h3>${title}</h3><p>${about}</p>`,
    ...(commands ? [`<h4>Commands</h4>${table(['Command', 'What it does'], commands.map(([c, d]) => [`<code>${c}</code>`, d]))}`] : []),
    ...(current ? [`<h4>Current settings (active chat)</h4><blockquote>${current}</blockquote>`] : [])
  ];
  const choices = (id, key, values, now, label = String) => values.map((v) => btn(label(v), `p|${id}|${key}|${v}`, now === v ? 'success' : undefined));
  const module = (id, label, view, style) => btn(label, `p|${id}|${view}`, style);

  const views = {
    home: (id) => [
      '<h4>Engagement</h4>',
      [module(id, '⭐ Levelling', 'xp'), module(id, '🎉 Fun', 'fun'), module(id, '🎁 Giveaways', 'give')],
      '<h4>Protection</h4>',
      [module(id, '👋 Welcome', 'welcome'), module(id, '🔎 Verify', 'verify'), module(id, '💬 Filters', 'filters')],
      [module(id, '🚨 Reports', 'reports'), module(id, '🔗 Links', 'links'), module(id, '🚷 Blocklist', 'block')],
      '<h4>Tools</h4>',
      [module(id, '🧹 Clean Service', 'clean'), module(id, '📢 Force Join', 'fjoin'), module(id, '🧩 Buttons', 'builder')],
      '<hr/>',
      [module(id, '🛡️ Moderation', 'mod', 'danger')]
    ],
    mod: (id, row) => [
      ...page('🛡️ Moderation', 'Add <code>d</code> to also delete the message, <code>s</code> for silent, <code>t</code> for temporary.', [
        ['/mute @user', 'Mute a member'], ['/ban @user', 'Ban a member'], ['/kick @user', 'Remove a member'], ['/warn', 'Give a warning'], ['/purge', 'Delete many messages']]),
      table(['Tool', 'Status'], [['Warnings', `${row.max_warns || 3} → ${row.warn_action || 'ban'}`], ['Antiflood', row.antiflood_limit || 'off'], ['Lock', onOff(row.locked)], ['Blocklist', `${words(id).length} words`]]),
      [module(id, '⚠️ Warnings', 'warns', 'primary'), module(id, '🌊 AntiFlood', 'flood', 'primary')],
      [module(id, '🔒 Lock', 'lock'), module(id, '🚷 Blocklist', 'block')],
      back(id)
    ],
    verify: (id, row) => [...page('🔎 Verify', 'New members stay muted until they verify in DM.', [['/verify on / off', 'Turn verification on or off']], `Verify: ${onOff(row.verify_enabled !== 0)}`),
      toggle(id, 'verify', row.verify_enabled !== 0), back(id)],
    links: (id, row) => { // links_mode 'off' means links are NOT allowed
      const on = row.links_mode === 'off';
      return [...page('🔗 Link filter', 'Deletes links and channel mentions from members.', [['/links off', 'Block links'], ['/links on', 'Allow links']], `Filter: ${onOff(on)}`), toggle(id, 'links', on), back(id)];
    },
    lock: (id, row) => [...page('🔒 Group lock', 'When on, only admins can send messages.', [['/lockall', 'Lock'], ['/unlockall', 'Unlock']], `Lock: ${onOff(row.locked)}`), toggle(id, 'lock', row.locked), back(id, 'mod')],
    flood: (id, row) => [...page('🌊 AntiFlood', 'Mutes a user who sends too many messages in a row.', null, `Limit: ${row.antiflood_limit || 'off'}`),
      choices(id, 'flood', [0, 5, 10, 15], row.antiflood_limit || 0, (v) => (v ? String(v) : 'Off')), back(id, 'mod')],
    warns: (id, row) => [...page('⚠️ Warnings', 'When a user reaches the limit, the action runs automatically.', [['/warn', 'Warn (reply or @user)'], ['/resetwarn', 'Clear warnings']]),
      table(['Setting', 'Value'], [['Warn limit', row.max_warns || 3], ['Action at limit', row.warn_action || 'ban']]),
      choices(id, 'warns', [2, 3, 5], row.max_warns || 3),
      ['ban', 'kick', 'mute'].map((a, i) => btn(a, `p|${id}|waction|${i}`, (row.warn_action || 'ban') === a ? 'success' : undefined)),
      back(id, 'mod')],
    welcome: (id, row) => [...page('👋 Welcome', 'The message new members see.', [['/welcome text', 'Set from the group']], htmlEscape(row.welcome_text || 'Default message')),
      [btn('Change message', `p|${id}|setwelcome`, 'primary'), btn('Reset', `p|${id}|resetwelcome`, 'danger')], back(id)],
    fjoin: (id, row) => [...page('📢 Force Join', 'Members must join your channel before chatting.', null, `Status: ${onOff(row.force_join_enabled)}<br>Target: ${htmlEscape(row.force_join_target || 'not set')}`),
      [btn('Set channel', `p|${id}|setfjoin`, 'primary')], ...(row.force_join_target ? [toggle(id, 'fjoin', row.force_join_enabled)] : []), back(id)],
    filters: (id) => {
      const list = db.listFilters(id);
      return [...page('💬 Filters', 'Auto replies for trigger words. Tap a filter to delete it.', [['/filter word', 'Reply to a message to save it'], ['/filters', 'List'], ['/stopfilter word', 'Remove']], `${list.length} saved`),
        ...chunk(list.slice(0, 30).map((k, i) => btn(`🗑 ${k}`, `p|${id}|delfilter|${i}`)), 3), back(id)];
    },
    block: (id) => {
      const list = words(id);
      return [...page('🚷 Blocklist', 'Messages with these words are deleted. Tap a word to remove it.', [['/block word', 'Add'], ['/unblock word', 'Remove']], `${list.length} words`),
        ...chunk(list.slice(0, 30).map((w, i) => btn(`🗑 ${w}`, `p|${id}|delword|${i}`)), 3), back(id)];
    },
    clean: (id, row) => [...page('🧹 Clean Service', 'Deletes join, leave, pin, title and photo notices.', [['/cleanservice on / off', 'Turn on or off']], `Deleting notices: ${onOff(row.clean_service)}`), toggle(id, 'clean', row.clean_service), back(id)],
    xp: (id, row) => [...page('⭐ Levelling', 'Members earn XP by chatting.', [['/rank', 'Your level'], ['/lb', 'Leaderboard'], ['/daily', 'Top today'], ['/weekly', 'Top 7 days'], ['/monthly', 'Top 30 days']], `Levelling: ${onOff(!row.xp_off)}`), toggle(id, 'xp', !row.xp_off), back(id)],
    reports: (id, row) => [...page('🚨 Reports', 'Reports reach admins in DM with Mute and Ban buttons.', [['/report', 'Reply to report'], ['@admin', 'Same, without a command']], `Reports: ${onOff(!row.reports_off)}`), toggle(id, 'reports', !row.reports_off), back(id)],
    give: (id) => [...page('🎁 Giveaways', 'Members join with one tap and winners are picked automatically.', [['/giveaway 1h 2 Prize', 'Start'], ['/endgiveaway', 'Reply to end early']]), back(id)],
    builder: (id) => [...page('🧩 Button Builder', 'Add link buttons to a message I posted or to a channel post.', [['/buttons', 'Start in my DM']]), back(id)],
    fun: (id, row) => {
      const off = new Set(db.raw.prepare('SELECT cmd FROM disabled_cmds WHERE chat_id = ?').all(id).map((r) => r.cmd));
      return ['<h3>🎉 Command responses — Fun</h3><p><b>Green</b> is the current setting. <b>Text</b> replies in chat, <b>Disable</b> turns the command off.</p>',
        ...funNames.map((n, i) => [btn(`/${n}`),
          btn('Text', off.has(n) ? `p|${id}|funcmd|${i}` : `p|${id}|fun`, off.has(n) ? undefined : 'success'),
          btn('Disable', off.has(n) ? `p|${id}|fun` : `p|${id}|funcmd|${i}`, off.has(n) ? 'danger' : undefined)]),
        '<p>Delete the command message after the bot replies.</p>',
        [btn('Delete trigger'), ...[1, 0].map((v) => btn(v ? 'On' : 'Off', `p|${id}|fundel|${v}`, (row.fun_delete || 0) === v ? 'success' : undefined))],
        back(id)];
    }
  };

  async function render(ctx, id, name) {
    const mine = await myGroups(ctx.from.id);
    const row = db.getChatRow(id) || {};
    const switcher = chunk(mine.map((c) => btn((c.title || String(c.chat_id)).slice(0, 20), `p|${c.chat_id}|${name}`, c.chat_id === id ? 'success' : undefined)), 3);
    return show(ctx, [`<h3>⚙️ Settings — ${htmlEscape(row.title || String(id))}</h3><p>Tap another group to switch which one you are setting up:</p>`,
      ...switcher, '<hr/>', ...views[name](id, row)]);
  }

  // ask for a text reply in DM
  async function ask(ctx, id, view, question, save) {
    const userId = ctx.from.id;
    stateMachine.setState(userId, async (c, text) => {
      if (!(await isChatAdmin(id, userId))) return stateMachine.clearState(userId);
      stateMachine.clearState(userId);
      save(text.trim());
      await c.reply('✅ Saved.');
      return render(c, id, view);
    });
    return show(ctx, [`<p>${question}</p>`, [btn('Cancel', `p|${id}|${view}`)]]);
  }

  bot.action('noop', (ctx) => ctx.answerCbQuery());

  bot.action(/^p\|(-?\d+)\|(\w+)(?:\|(\d+))?$/, async (ctx) => {
    const id = Number(ctx.match[1]);
    const name = ctx.match[2];
    const value = ctx.match[3] === undefined ? null : Number(ctx.match[3]);
    if (ctx.chat.type !== 'private') return ctx.answerCbQuery();
    stateMachine.clearState(ctx.from.id);
    if (name === 'list') { await ctx.answerCbQuery(); return groupList(ctx); }
    // checked on every tap, so a removed admin cannot keep using an old panel
    if (!(await isChatAdmin(id, ctx.from.id))) return ctx.answerCbQuery('You are not an admin of that group.', { show_alert: true });
    const row = db.getChatRow(id) || {};
    let view = name;
    try {
      if (value !== null) {
        if (name === 'verify') db.raw.prepare('UPDATE chats SET verify_enabled = ? WHERE id = ?').run(value, id);
        if (name === 'links') db.setLinksMode(id, value ? 'off' : 'on');
        if (name === 'flood' && [0, 5, 10, 15].includes(value)) db.setAntiflood(id, value);
        if (name === 'warns' && [2, 3, 5].includes(value)) db.setMaxWarns(id, value);
        if (name === 'fjoin') db.setForceJoin(id, row.force_join_target, value);
        if (name === 'lock') {
          await ctx.telegram.setChatPermissions(id, value ? MUTED_PERMS : UNMUTED_PERMS);
          db.setLocked(id, value);
        }
        if (name === 'clean') db.raw.prepare('UPDATE chats SET clean_service = ? WHERE id = ?').run(value, id);
        if (name === 'delword') {
          const w = db.raw.prepare('SELECT word FROM blocklist WHERE chat_id = ? ORDER BY word').all(id)[value];
          if (w) db.raw.prepare('DELETE FROM blocklist WHERE chat_id = ? AND word = ?').run(id, w.word);
          view = 'block';
        }
        if (name === 'waction' && value < 3) {
          db.raw.prepare('UPDATE chats SET warn_action = ? WHERE id = ?').run(['ban', 'kick', 'mute'][value], id);
          view = 'warns';
        }
        if (name === 'funcmd' && funNames[value]) {
          const gone = db.raw.prepare('DELETE FROM disabled_cmds WHERE chat_id = ? AND cmd = ?').run(id, funNames[value]).changes;
          if (!gone) db.raw.prepare('INSERT INTO disabled_cmds VALUES (?, ?)').run(id, funNames[value]);
          view = 'fun';
        }
        if (name === 'fundel') {
          db.raw.prepare('UPDATE chats SET fun_delete = ? WHERE id = ?').run(value, id);
          view = 'fun';
        }
        if (name === 'xp') db.raw.prepare('UPDATE chats SET xp_off = ? WHERE id = ?').run(value ? 0 : 1, id);
        if (name === 'reports') db.raw.prepare('UPDATE chats SET reports_off = ? WHERE id = ?').run(value ? 0 : 1, id);
        if (name === 'delfilter') {
          const key = db.listFilters(id)[value];
          if (key) db.removeFilter(id, key);
          view = 'filters';
        }
      }
      await ctx.answerCbQuery();
      if (name === 'setwelcome') {
        return ask(ctx, id, 'welcome', 'Send the new welcome message. Use <code>{mention}</code> for the member\'s name.',
          (t) => db.setWelcomeText(id, t));
      }
      if (name === 'resetwelcome') { db.setWelcomeText(id, null); view = 'welcome'; }
      if (name === 'setfjoin') {
        return ask(ctx, id, 'fjoin', 'Send the channel @username. I must be an admin there.',
          (t) => { if (/^@\w{4,}$/.test(t)) db.setForceJoin(id, t, 1); });
      }
      if (views[view]) return render(ctx, id, view);
    } catch (err) {
      return ctx.answerCbQuery(`Failed: ${err.description || err.message}`.slice(0, 190), { show_alert: true }).catch(() => {});
    }
  });

  return {
    settings: async (ctx) => {
      if (ctx.chat.type !== 'private') return ctx.reply('Open my DM and send /settings.');
      return groupList(ctx);
    }
  };
}

module.exports = { register };
