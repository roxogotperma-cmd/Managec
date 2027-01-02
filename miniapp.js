// Telegram Mini App: group settings in a web page, served by the same Render service.
// database.js is required lazily: it must not open before the backup is restored.
const crypto = require('crypto');
const express = require('express');
const config = require('./config');

let telegram = null; // set once the database and bot are ready

// Telegram signs initData with the bot token; returns the user only if the signature is valid
function checkUser(initData) {
  const params = new URLSearchParams(String(initData || ''));
  const hash = params.get('hash') || '';
  params.delete('hash');
  const data = [...params].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(config.BOT_TOKEN).digest();
  const good = crypto.createHmac('sha256', secret).update(data).digest('hex');
  if (hash.length !== good.length || !crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(good))) return null;
  if (Date.now() / 1000 - Number(params.get('auth_date')) > 86400) return null;
  try { return JSON.parse(params.get('user')); } catch { return null; }
}

const isAdmin = async (chatId, userId) => {
  const m = await telegram.getChatMember(chatId, userId).catch(() => null);
  return !!m && (m.status === 'creator' || m.status === 'administrator');
};

// key -> [label, type, read(row), write(db, id, value)]
const column = (name) => (db, id, v) => db.raw.prepare(`UPDATE chats SET ${name} = ? WHERE id = ?`).run(v, id);
const oneOf = (list, v) => { if (!list.includes(v)) throw new Error('invalid value'); return v; };
const SETTINGS = {
  verify: ['Verify new members', 'bool', (r) => r.verify_enabled !== 0, (db, id, v) => column('verify_enabled')(db, id, v ? 1 : 0)],
  links: ['Delete links', 'bool', (r) => r.links_mode === 'off', (db, id, v) => db.setLinksMode(id, v ? 'off' : 'on')],
  lock: ['Lock group', 'bool', (r) => !!r.locked, async (db, id, v) => {
    const { MUTED_PERMS, UNMUTED_PERMS } = require('./moderation');
    await telegram.setChatPermissions(id, v ? MUTED_PERMS : UNMUTED_PERMS);
    db.setLocked(id, v ? 1 : 0);
  }],
  clean: ['Clean service messages', 'bool', (r) => !!r.clean_service, (db, id, v) => column('clean_service')(db, id, v ? 1 : 0)],
  xp: ['Levelling', 'bool', (r) => !r.xp_off, (db, id, v) => column('xp_off')(db, id, v ? 0 : 1)],
  reports: ['Reports', 'bool', (r) => !r.reports_off, (db, id, v) => column('reports_off')(db, id, v ? 0 : 1)],
  flood: ['Antiflood limit', [0, 5, 10, 15], (r) => r.antiflood_limit || 0, (db, id, v) => db.setAntiflood(id, oneOf([0, 5, 10, 15], v))],
  warns: ['Warn limit', [2, 3, 5], (r) => r.max_warns || 3, (db, id, v) => db.setMaxWarns(id, oneOf([2, 3, 5], v))],
  waction: ['Action at warn limit', ['ban', 'kick', 'mute'], (r) => r.warn_action || 'ban', (db, id, v) => column('warn_action')(db, id, oneOf(['ban', 'kick', 'mute'], v))],
  welcome: ['Welcome message ({mention} = name)', 'text', (r) => r.welcome_text || '', (db, id, v) => db.setWelcomeText(id, String(v).slice(0, 1000) || null)],
  rules: ['Rules', 'text', (r) => r.rules || '', (db, id, v) => column('rules')(db, id, String(v).slice(0, 3000) || null)]
};

const FUN = ['8ball', 'roll', 'cf', 'spin', 'rps', 'choose', 'ship', 'roast', 'compliment', 'mock', 'uwu', 'clap', 'rate', 'iq', 'hot', 'vibe', 'gay', 'dick', 'virgin', 'luck', 'flush', 'laundry', 'quake', 'pat', 'canny', 'pixel'];
const all = (db, sql, ...a) => db.raw.prepare(sql).all(...a);
const run = (db, sql, ...a) => db.raw.prepare(sql).run(...a);

// everything the app shows for one group
function snapshot(db, id) {
  const row = db.getChatRow(id) || {};
  return {
    settings: Object.fromEntries(Object.entries(SETTINGS).map(([k, [label, type, read]]) => [k, { label, type, value: read(row) }])),
    words: all(db, 'SELECT word FROM blocklist WHERE chat_id = ?', id).map((r) => r.word),
    filters: db.listFilters(id),
    cmds: all(db, 'SELECT name FROM custom_cmds WHERE chat_id = ?', id).map((r) => r.name),
    off: all(db, 'SELECT cmd FROM disabled_cmds WHERE chat_id = ?', id).map((r) => r.cmd),
    fun: FUN,
    auto: all(db, 'SELECT text, every FROM automsg WHERE chat_id = ? AND token = ?', id, config.BOT_TOKEN)[0] || null,
    giveaways: all(db, 'SELECT g.prize, g.winners, g.ends, g.done, (SELECT COUNT(*) FROM giveaway_entries WHERE gid = g.id) n FROM giveaways g WHERE chat_id = ? ORDER BY id DESC LIMIT 10', id),
    top: all(db, 'SELECT COALESCE(u.first_name, u.username, a.user_id) name, SUM(a.count) xp FROM activity a LEFT JOIN users u ON u.id = a.user_id WHERE a.chat_id = ? GROUP BY a.user_id ORDER BY xp DESC LIMIT 10', id),
    week: all(db, "SELECT COALESCE(SUM(count), 0) msgs, COUNT(DISTINCT user_id) active FROM activity WHERE chat_id = ? AND day >= date('now', '-6 days')", id)[0]
  };
}

const text = (v, max) => { const t = String(v || '').trim().slice(0, max); if (!t) throw new Error('Empty value'); return t; };
const ACTIONS = {
  addword: (db, id, v) => run(db, 'INSERT OR IGNORE INTO blocklist VALUES (?, ?)', id, text(v, 100).toLowerCase()),
  delword: (db, id, v) => run(db, 'DELETE FROM blocklist WHERE chat_id = ? AND word = ?', id, String(v)),
  delfilter: (db, id, v) => db.removeFilter(id, String(v)),
  addcmd: (db, id, v) => {
    const [name, ...rest] = text(v, 1000).split(' ');
    const key = name.replace(/^\//, '').toLowerCase();
    if (!/^\w{1,32}$/.test(key) || !rest.length) throw new Error('Write: name reply text');
    run(db, 'INSERT OR REPLACE INTO custom_cmds VALUES (?, ?, ?)', id, key, rest.join(' '));
  },
  delcmd: (db, id, v) => run(db, 'DELETE FROM custom_cmds WHERE chat_id = ? AND name = ?', id, String(v)),
  fun: (db, id, v) => {
    if (!FUN.includes(v)) throw new Error('Unknown command');
    if (!run(db, 'DELETE FROM disabled_cmds WHERE chat_id = ? AND cmd = ?', id, v).changes) run(db, 'INSERT INTO disabled_cmds VALUES (?, ?)', id, v);
  },
  auto: (db, id, v) => {
    if (v === 'off') return run(db, 'DELETE FROM automsg WHERE chat_id = ? AND token = ?', id, config.BOT_TOKEN);
    const m = /^(\d+)\s+([\s\S]+)$/.exec(text(v, 2000));
    if (!m || Number(m[1]) < 10) throw new Error('Write: minutes (10 or more) then the message');
    return run(db, 'INSERT OR REPLACE INTO automsg VALUES (?, ?, ?, ?, ?)', id, config.BOT_TOKEN, m[2], Number(m[1]), Date.now());
  },
  giveaway: async (db, id, v) => {
    const m = /^(\d+)([mhd])\s+(\d+)\s+([\s\S]+)$/i.exec(text(v, 400));
    const ms = m ? Number(m[1]) * { m: 60000, h: 3600000, d: 86400000 }[m[2].toLowerCase()] : 0;
    const winners = m ? Number(m[3]) : 0;
    if (!ms || ms > 30 * 86400000 || winners < 1 || winners > 20) throw new Error('Write like: 1h 2 Nitro');
    const gid = run(db, 'INSERT INTO giveaways (token, chat_id, prize, winners, ends) VALUES (?, ?, ?, ?, ?)', config.BOT_TOKEN, id, m[4], winners, Date.now() + ms).lastInsertRowid;
    const msg = await telegram.sendMessage(id, `🎁 Giveaway\nPrize: ${m[4]}\nWinners: ${winners}\nEnds in: ${m[1]}${m[2]}`,
      { reply_markup: { inline_keyboard: [[{ text: '🎉 Join', callback_data: `g|${gid}`, style: 'success' }]] } });
    run(db, 'UPDATE giveaways SET message_id = ? WHERE id = ?', msg.message_id, gid);
  }
};

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Group settings</title><script src="https://telegram.org/js/telegram-web-app.js"></script><style>
*{box-sizing:border-box}body{margin:0;padding:14px 14px 90px;font:15px system-ui,sans-serif;background:#0b0f17;color:#eef2f8}
header{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:14px}h2{margin:0;font-size:22px}
select,input,textarea,button{font:inherit;color:inherit;border:1px solid #232c3d;border-radius:12px;background:#151c2a;padding:10px 12px}
#group{max-width:55%;border-radius:20px}input,textarea{width:100%;margin:8px 0}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.card{background:linear-gradient(160deg,#182134,#121826);border:1px solid #222c40;border-radius:18px;padding:14px;text-align:left;margin-bottom:10px;width:100%}
.grid .card{margin:0}.icon{font-size:24px;display:block;margin-bottom:8px}.sub{color:#8c99b0;font-size:12px;display:block;margin-top:3px}
.row{display:flex;justify-content:space-between;align-items:center;gap:10px}.on{background:#1f9d62;border:0}.off{background:#b9434b;border:0}.main{background:#3d7bff;border:0;width:100%}
h4{color:#8c99b0;margin:18px 2px 8px;font-size:12px;letter-spacing:.08em;text-transform:uppercase}.num{font-size:26px;font-weight:700}
nav{position:fixed;left:0;right:0;bottom:0;display:flex;background:#111725;border-top:1px solid #222c40;padding:6px 4px calc(6px + env(safe-area-inset-bottom))}
nav button{flex:1;background:none;border:0;font-size:11px;color:#8c99b0;padding:4px}nav b{display:block;font-size:20px}nav .sel{color:#5c93ff}</style></head><body>
<header><h2 id="title">Loading…</h2><select id="group"></select></header><main id="main"></main><nav id="nav"></nav><script>
const tg = window.Telegram.WebApp; tg.ready(); tg.expand();
const $ = (i) => document.getElementById(i);
const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k !== null)); return n; };
let S, tab = 'mod', view = null;
async function api(body) {
  const res = await fetch('/app/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ initData: tg.initData, ...body }) });
  const data = await res.json(); if (!res.ok) throw new Error(data.error); return data;
}
const load = (extra) => api({ chatId: $('group').value, ...extra }).then((d) => { S = d; draw(); if (extra) tg.HapticFeedback.notificationOccurred('success'); }).catch((e) => tg.showAlert(e.message));
const save = (key, value) => load({ key, value });
const act = (action, value) => load({ action, value });
const open = (v) => { view = v; draw(); scrollTo(0, 0); };
const card = (icon, name, sub, v) => el('button', { className: 'card', onclick: () => open(v) }, el('span', { className: 'icon' }, icon), el('b', {}, name), el('span', { className: 'sub' }, sub));
const h4 = (t) => el('h4', {}, t);
const grid = (...c) => el('div', { className: 'grid' }, ...c);
const line = (label, control) => el('div', { className: 'card row' }, el('span', {}, label), control);
function setting(key) {
  const s = S.settings[key];
  if (s.type === 'bool') return line(s.label, el('button', { className: s.value ? 'on' : 'off', onclick: () => save(key, !s.value) }, s.value ? 'On' : 'Off'));
  if (s.type === 'text') { const box = el('textarea', { rows: 5, value: s.value }); return el('div', { className: 'card' }, el('b', {}, s.label), box, el('button', { className: 'main', onclick: () => save(key, box.value) }, 'Save')); }
  const pick = el('select', {}, ...s.type.map((o) => el('option', { value: o, selected: o === s.value }, String(o))));
  pick.onchange = () => save(key, s.type[pick.selectedIndex]); return line(s.label, pick);
}
function adder(placeholder, action, label) {
  const box = el('input', { placeholder });
  return el('div', { className: 'card' }, box, el('button', { className: 'main', onclick: () => act(action, box.value) }, label));
}
const items = (list, action) => list.length ? list.map((x) => line(x, el('button', { className: 'off', onclick: () => act(action, x) }, 'Delete'))) : [el('div', { className: 'card' }, 'Nothing added yet.')];
const onoff = (k) => S.settings[k].value ? 'On' : 'Off';
const TABS = { give: ['🎁', 'Giveaways'], mod: ['🛡️', 'Moderation'], eng: ['📈', 'Engage'], com: ['💬', 'Community'], stat: ['📊', 'Analytics'] };
const HOME = {
  give: () => [adder('1h 2 Nitro (time, winners, prize)', 'giveaway', '🎉 Create giveaway'), h4('Recent'),
    ...S.giveaways.map((g) => line(g.prize + ' · ' + g.n + ' joined', el('span', { className: 'sub' }, g.done ? 'Ended' : 'Live')))],
  mod: () => [grid(card('⚠️', 'Warnings', S.settings.warns.value + ' → ' + S.settings.waction.value, 'warns'), card('🌊', 'AntiFlood', String(S.settings.flood.value || 'Off'), 'flood'),
    card('🔒', 'Lock', onoff('lock'), 'lock'), card('🚷', 'Blocklist', S.words.length + ' words', 'words'),
    card('📜', 'Rules', 'Shown with /rules', 'rules'), card('🧹', 'Cleaning', onoff('clean'), 'clean')),
    h4('Protection'), grid(card('🔗', 'Links', onoff('links'), 'links'), card('🚨', 'Reports', onoff('reports'), 'reports'), card('🔎', 'Verify', onoff('verify'), 'verify'), card('🧲', 'Filters', S.filters.length + ' saved', 'filters'))],
  eng: () => [setting('xp'), h4('Leaderboard'), ...(S.top.length ? S.top.map((u, i) => line((i + 1) + '. ' + u.name, el('b', {}, u.xp + ' XP'))) : [el('div', { className: 'card' }, 'No activity yet.')])],
  com: () => [grid(card('👋', 'Welcome', 'Join message', 'welcome'), card('🎉', 'Fun commands', (S.fun.length - S.off.length) + ' on', 'fun'),
    card('⌨️', 'Custom commands', S.cmds.length + ' saved', 'cmds'), card('⏱️', 'Auto message', S.auto ? 'Every ' + S.auto.every + ' min' : 'Off', 'auto'))],
  stat: () => [grid(...[['Messages, 7 days', S.week.msgs], ['Active, 7 days', S.week.active], ['Custom commands', S.cmds.length], ['Giveaways', S.giveaways.length]].map(([n, v]) => el('div', { className: 'card' }, el('div', { className: 'num' }, String(v)), el('span', { className: 'sub' }, n))))]
};
const VIEWS = {
  warns: () => [setting('warns'), setting('waction')], flood: () => [setting('flood')], lock: () => [setting('lock')], clean: () => [setting('clean')],
  links: () => [setting('links')], reports: () => [setting('reports')], verify: () => [setting('verify')], rules: () => [setting('rules')], welcome: () => [setting('welcome')],
  words: () => [adder('Word or phrase', 'addword', 'Add word'), ...items(S.words, 'delword')],
  filters: () => [el('div', { className: 'card' }, 'Add in the group: reply to a message with /filter word'), ...items(S.filters, 'delfilter')],
  cmds: () => [adder('name reply text', 'addcmd', 'Save command'), ...items(S.cmds, 'delcmd')],
  fun: () => S.fun.map((n) => line('/' + n, el('button', { className: S.off.includes(n) ? 'off' : 'on', onclick: () => act('fun', n) }, S.off.includes(n) ? 'Off' : 'On'))),
  auto: () => [adder('60 your message (minutes first)', 'auto', 'Save'), S.auto ? line(S.auto.text, el('button', { className: 'off', onclick: () => act('auto', 'off') }, 'Stop')) : null]
};
function draw() {
  $('title').textContent = TABS[tab][1];
  if (view) { tg.BackButton.show(); $('main').replaceChildren(...VIEWS[view]().filter(Boolean)); }
  else { tg.BackButton.hide(); $('main').replaceChildren(...HOME[tab]()); }
  $('nav').replaceChildren(...Object.entries(TABS).map(([k, [i, n]]) => el('button', { className: k === tab ? 'sel' : '', onclick: () => { tab = k; open(null); } }, el('b', {}, i), n)));
}
tg.BackButton.onClick(() => open(null));
$('group').onchange = () => { view = null; load(); };
api({}).then((d) => {
  if (!d.groups.length) { $('title').textContent = 'No groups'; $('main').textContent = 'Add the bot to a group where you are admin.'; return; }
  $('group').replaceChildren(...d.groups.map((g) => el('option', { value: g.id }, g.title)));
  load();
}).catch((e) => { $('title').textContent = e.message; });
</script></body></html>`;

function mount(app) {
  app.get('/app', (req, res) => res.type('html').send(PAGE));
  app.post('/app/api', express.json({ limit: '20kb' }), async (req, res) => {
    try {
      if (!telegram) return res.status(503).json({ error: 'Bot is starting, try again in a minute.' });
      const { initData, chatId, key, action, value } = req.body || {};
      const user = checkUser(initData);
      if (!user) return res.status(401).json({ error: 'Open this page from the bot in Telegram.' });
      const db = require('./database');
      if (chatId === undefined) {
        const chats = db.getChatsForToken(config.BOT_TOKEN);
        const ok = await Promise.all(chats.map((c) => isAdmin(c.chat_id, user.id)));
        return res.json({ groups: chats.filter((c, i) => ok[i]).map((c) => ({ id: c.chat_id, title: c.title || String(c.chat_id) })) });
      }
      const id = Number(chatId);
      if (!(await isAdmin(id, user.id))) return res.status(403).json({ error: 'You are not an admin of that group.' });
      db.ensureChat(id);
      if (key !== undefined) {
        if (!Object.prototype.hasOwnProperty.call(SETTINGS, key)) return res.status(400).json({ error: 'Unknown setting.' });
        await SETTINGS[key][3](db, id, value);
      }
      if (action !== undefined) {
        if (!Object.prototype.hasOwnProperty.call(ACTIONS, action)) return res.status(400).json({ error: 'Unknown action.' });
        await ACTIONS[action](db, id, value);
      }
      return res.json(snapshot(db, id));
    } catch (err) {
      console.error('[miniapp]', err.message);
      return res.status(500).json({ error: err.description || err.message });
    }
  });
}

const ready = (tg) => { telegram = tg; };
module.exports = { mount, ready };
