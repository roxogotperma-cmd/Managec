// DM settings panel: /settings -> pick a group -> pick a module -> tap to change.
const db = require('./database');
const stateMachine = require('./stateMachine');
const { htmlEscape } = require('./parse');
const { UNMUTED_PERMS, MUTED_PERMS } = require('./moderation');

const btn = (text, data, style) => ({ text, callback_data: data, ...(style ? { style } : {}) });

function register(bot, token, funNames = []) {
  try { db.raw.exec("ALTER TABLE chats ADD COLUMN warn_action TEXT DEFAULT 'ban'"); } catch { /* exists */ }
  try { db.raw.exec('ALTER TABLE chats ADD COLUMN verify_enabled INTEGER DEFAULT 1'); } catch { /* exists */ }

  async function isChatAdmin(chatId, userId) {
    try {
      const m = await bot.telegram.getChatMember(chatId, userId);
      return m.status === 'creator' || m.status === 'administrator';
    } catch { return false; }
  }

  // edit the panel message, or send a new one
  async function show(ctx, text, rows) {
    const extra = { parse_mode: 'HTML', reply_markup: { inline_keyboard: rows } };
    if (ctx.callbackQuery) {
      return ctx.editMessageText(text, extra).catch((err) => {
        if (!/not modified/.test(err.description || '')) throw err;
      });
    }
    return ctx.reply(text, extra);
  }

  async function groupList(ctx) {
    const chats = db.getChatsForToken(token);
    const checks = await Promise.all(chats.map((c) => isChatAdmin(c.chat_id, ctx.from.id)));
    const mine = chats.filter((c, i) => checks[i]).slice(0, 40);
    if (!mine.length) {
      return show(ctx, 'No groups found. Add me to your group as admin, send one message there, then use /settings again.', []);
    }
    return show(ctx, '⚙️ <b>Settings</b>\nChoose a group:',
      mine.map((c) => [btn(c.title || String(c.chat_id), `p|${c.chat_id}|home`)]));
  }

  const onOff = (v) => (v ? 'ON' : 'OFF');
  const toggle = (chatId, key, on) => btn(on ? 'Turn OFF' : 'Turn ON', `p|${chatId}|${key}|${on ? 0 : 1}`, on ? 'danger' : 'success');
  const back = (chatId) => [btn('← Back', `p|${chatId}|home`)];

  const views = {
    home: (id, row) => [`⚙️ <b>${htmlEscape(row.title || id)}</b>\nChoose a module:`, [
      [btn('👋 Welcome', `p|${id}|welcome`), btn('🔎 Verify', `p|${id}|verify`)],
      [btn('🔗 Links', `p|${id}|links`), btn('🌊 Antiflood', `p|${id}|flood`)],
      [btn('⚠️ Warnings', `p|${id}|warns`), btn('🔒 Lock', `p|${id}|lock`)],
      [btn('📢 Force join', `p|${id}|fjoin`), btn('💬 Filters', `p|${id}|filters`)],
      [btn('🧹 Clean service', `p|${id}|clean`), btn('🚷 Blocklist', `p|${id}|block`)],
      [btn('🎉 Fun', `p|${id}|fun`)],
      [btn('← Groups', 'p|0|list')]
    ]],
    clean: (id, row) => [`🧹 <b>Clean service</b>: ${onOff(row.clean_service)}\nDeletes join, leave, pin, title and photo notices.`,
      [[toggle(id, 'clean', row.clean_service)], back(id)]],
    block: (id) => {
      const list = db.raw.prepare('SELECT word FROM blocklist WHERE chat_id = ? ORDER BY word').all(id);
      return [`🚷 <b>Blocklist</b>: ${list.length}\nTap a word to remove it. Add with <code>/block word</code> in the group.`,
        [...list.slice(0, 40).map((r, i) => [btn(`🗑 ${r.word}`, `p|${id}|delword|${i}`)]), back(id)]];
    },
    verify: (id, row) => [`🔎 <b>Verify</b>: ${onOff(row.verify_enabled !== 0)}\nNew members stay muted until they verify in DM.`,
      [[toggle(id, 'verify', row.verify_enabled !== 0)], back(id)]],
    links: (id, row) => { // links_mode 'off' means links are NOT allowed
      const filtering = row.links_mode === 'off';
      return [`🔗 <b>Link filter</b>: ${onOff(filtering)}\nWhen ON, links and channel mentions from members are deleted.`,
        [[toggle(id, 'links', filtering)], back(id)]];
    },
    lock: (id, row) => [`🔒 <b>Group lock</b>: ${onOff(row.locked)}\nWhen ON, only admins can send messages.`,
      [[toggle(id, 'lock', row.locked)], back(id)]],
    flood: (id, row) => [`🌊 <b>Antiflood</b>: ${row.antiflood_limit || 'OFF'}\nMessages in a row before a user is muted.`,
      [[0, 5, 10, 15].map((n) => btn(n ? String(n) : 'Off', `p|${id}|flood|${n}`, (row.antiflood_limit || 0) === n ? 'success' : undefined)), back(id)]],
    warns: (id, row) => [`⚠️ <b>Warn limit</b>: ${row.max_warns || 3}\nWhat happens at this many warnings (mute lasts 1 hour).`,
      [[2, 3, 5].map((n) => btn(String(n), `p|${id}|warns|${n}`, (row.max_warns || 3) === n ? 'success' : undefined)),
        ['ban', 'kick', 'mute'].map((a, i) => btn(a, `p|${id}|waction|${i}`, (row.warn_action || 'ban') === a ? 'success' : undefined)), back(id)]],
    fun: (id, row) => {
      const off = new Set(db.raw.prepare('SELECT cmd FROM disabled_cmds WHERE chat_id = ?').all(id).map((r) => r.cmd));
      const cells = funNames.map((n, i) => btn(`/${n}`, `p|${id}|funcmd|${i}`, off.has(n) ? 'danger' : 'success'));
      const rows = [];
      for (let i = 0; i < cells.length; i += 3) rows.push(cells.slice(i, i + 3));
      rows.push([btn(`Delete trigger: ${onOff(row.fun_delete)}`, `p|${id}|fundel|${row.fun_delete ? 0 : 1}`)], back(id));
      return ['🎉 <b>Fun commands</b>\nGreen is on, red is off. Tap to switch.', rows];
    },
    welcome: (id, row) => [`👋 <b>Welcome message</b>\n\n<code>${htmlEscape(row.welcome_text || 'Default message')}</code>`,
      [[btn('✏️ Change', `p|${id}|setwelcome`, 'primary'), btn('Reset', `p|${id}|resetwelcome`, 'danger')], back(id)]],
    fjoin: (id, row) => [`📢 <b>Force join</b>: ${onOff(row.force_join_enabled)}\nTarget: ${htmlEscape(row.force_join_target || 'not set')}`,
      [[btn('✏️ Set channel', `p|${id}|setfjoin`, 'primary')],
        ...(row.force_join_target ? [[toggle(id, 'fjoin', row.force_join_enabled)]] : []), back(id)]],
    filters: (id) => {
      const list = db.listFilters(id);
      return [`💬 <b>Filters</b>: ${list.length}\nTap one to delete it. To add: reply to a message in the group with <code>/filter word</code>.`,
        [...list.slice(0, 40).map((k, i) => [btn(`🗑 ${k}`, `p|${id}|delfilter|${i}`)]), back(id)]];
    }
  };

  const render = (ctx, id, name) => show(ctx, ...views[name](id, db.getChatRow(id) || {}));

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
    return show(ctx, question, [[btn('Cancel', `p|${id}|${view}`)]]);
  }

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
