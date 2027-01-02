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

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Group settings</title><script src="https://telegram.org/js/telegram-web-app.js"></script><style>
body{margin:0;padding:16px;font:15px system-ui,sans-serif;background:var(--tg-theme-bg-color,#0e1621);color:var(--tg-theme-text-color,#fff)}
.card{background:var(--tg-theme-secondary-bg-color,#17212b);border-radius:14px;padding:14px;margin:10px 0}
.row{display:flex;justify-content:space-between;align-items:center;gap:10px}
button,select,textarea{font:inherit;border:0;border-radius:10px;padding:9px 14px;background:var(--tg-theme-bg-color,#0e1621);color:inherit}
.on{background:#2e9e5b;color:#fff}.off{background:#c94a4a;color:#fff}.save{background:var(--tg-theme-button-color,#2f8cff);color:var(--tg-theme-button-text-color,#fff)}
textarea,#group{width:100%;box-sizing:border-box;margin:8px 0}</style></head><body>
<h2>⚙️ Group settings</h2><select id="group"></select><div id="list"></div><script>
const tg = window.Telegram.WebApp; tg.ready(); tg.expand();
const $ = (id) => document.getElementById(id);
const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
async function api(body) {
  const res = await fetch('/app/api', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ initData: tg.initData, ...body }) });
  const data = await res.json(); if (!res.ok) throw new Error(data.error); return data;
}
const fail = (e) => tg.showAlert(e.message);
const save = (key, value) => api({ chatId: $('group').value, key, value }).then(draw).catch(fail);
function draw(data) {
  $('list').replaceChildren(...data.settings.map((s) => {
    if (s.type === 'text') {
      const box = el('textarea', { rows: 4, value: s.value });
      return el('div', { className: 'card' }, el('b', {}, s.label), box, el('button', { className: 'save', onclick: () => save(s.key, box.value) }, 'Save'));
    }
    let control;
    if (s.type === 'bool') control = el('button', { className: s.value ? 'on' : 'off', onclick: () => save(s.key, !s.value) }, s.value ? 'On' : 'Off');
    else {
      control = el('select', {}, ...s.type.map((o) => el('option', { value: o, selected: o === s.value }, String(o))));
      control.onchange = () => save(s.key, s.type[control.selectedIndex]);
    }
    return el('div', { className: 'card row' }, el('span', {}, s.label), control);
  }));
}
$('group').onchange = () => api({ chatId: $('group').value }).then(draw).catch(fail);
api({}).then((d) => {
  if (!d.groups.length) { $('list').textContent = 'No groups found where you are admin.'; return; }
  $('group').replaceChildren(...d.groups.map((g) => el('option', { value: g.id }, g.title)));
  $('group').onchange();
}).catch(fail);
</script></body></html>`;

function mount(app) {
  app.get('/app', (req, res) => res.type('html').send(PAGE));
  app.post('/app/api', express.json({ limit: '20kb' }), async (req, res) => {
    try {
      if (!telegram) return res.status(503).json({ error: 'Bot is starting, try again in a minute.' });
      const { initData, chatId, key, value } = req.body || {};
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
      const row = db.getChatRow(id);
      return res.json({ settings: Object.entries(SETTINGS).map(([k, [label, type, read]]) => ({ key: k, label, type, value: read(row) })) });
    } catch (err) {
      console.error('[miniapp]', err.message);
      return res.status(500).json({ error: err.description || err.message });
    }
  });
}

const ready = (tg) => { telegram = tg; };
module.exports = { mount, ready };
