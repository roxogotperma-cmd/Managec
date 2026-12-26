const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const config = require('./config');

const dir = path.dirname(config.DB_PATH);
if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

const db = new Database(config.DB_PATH);
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT,
  first_name TEXT,
  chat_id INTEGER,
  last_seen INTEGER,
  bot_banned INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS chats (
  id INTEGER PRIMARY KEY,
  title TEXT,
  force_join_target TEXT,
  force_join_enabled INTEGER DEFAULT 0,
  force_join_last_alert INTEGER DEFAULT 0,
  links_mode TEXT DEFAULT 'on',
  locked INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS gbans (
  user_id INTEGER PRIMARY KEY,
  reason TEXT,
  by_id INTEGER,
  at INTEGER
);

CREATE TABLE IF NOT EXISTS resolved_entities (
  username TEXT PRIMARY KEY,
  type TEXT,
  checked_at INTEGER
);

CREATE TABLE IF NOT EXISTS clones (
  token TEXT PRIMARY KEY,
  owner_id INTEGER,
  bot_username TEXT,
  name TEXT,
  created_at INTEGER,
  active INTEGER DEFAULT 1
);

CREATE TABLE IF NOT EXISTS broadcast_log (
  date TEXT PRIMARY KEY,
  sent_count INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS msg_stats (
  date TEXT PRIMARY KEY,
  count INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS approved_users (
  chat_id INTEGER,
  user_id INTEGER,
  PRIMARY KEY (chat_id, user_id)
);
`);

// ---------- users ----------
const upsertUserStmt = db.prepare(`
  INSERT INTO users (id, username, first_name, chat_id, last_seen, bot_banned)
  VALUES (@id, @username, @first_name, @chat_id, @last_seen, 0)
  ON CONFLICT(id) DO UPDATE SET
    username=excluded.username,
    first_name=excluded.first_name,
    chat_id=excluded.chat_id,
    last_seen=excluded.last_seen
`);
function upsertUser(user, chatId) {
  upsertUserStmt.run({
    id: user.id,
    username: user.username || null,
    first_name: user.first_name || '',
    chat_id: chatId || null,
    last_seen: Math.floor(Date.now() / 1000)
  });
}

function findUserByUsername(username) {
  const clean = username.replace('@', '').toLowerCase();
  return db.prepare('SELECT * FROM users WHERE lower(username) = ?').get(clean);
}

function getUserById(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
}

function allUserIds() {
  return db.prepare('SELECT id FROM users').all().map(r => r.id);
}

function setBotBanned(userId, val) {
  db.prepare('UPDATE users SET bot_banned = ? WHERE id = ?').run(val ? 1 : 0, userId);
}

function isBotBanned(userId) {
  const row = db.prepare('SELECT bot_banned FROM users WHERE id = ?').get(userId);
  return !!(row && row.bot_banned);
}

function removeUserData(userId) {
  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  db.prepare('DELETE FROM gbans WHERE user_id = ?').run(userId);
  db.prepare('DELETE FROM approved_users WHERE user_id = ?').run(userId);
}

// ---------- chats ----------
function ensureChat(chatId, title) {
  db.prepare(`INSERT INTO chats (id, title) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET title=excluded.title`)
    .run(chatId, title || '');
}
function getChatRow(chatId) {
  return db.prepare('SELECT * FROM chats WHERE id = ?').get(chatId);
}
function setForceJoin(chatId, target, enabled) {
  ensureChat(chatId);
  db.prepare('UPDATE chats SET force_join_target = ?, force_join_enabled = ? WHERE id = ?')
    .run(target, enabled ? 1 : 0, chatId);
}
function setForceJoinAlertTime(chatId, ts) {
  db.prepare('UPDATE chats SET force_join_last_alert = ? WHERE id = ?').run(ts, chatId);
}
function setLinksMode(chatId, mode) {
  ensureChat(chatId);
  db.prepare('UPDATE chats SET links_mode = ? WHERE id = ?').run(mode, chatId);
}
function setLocked(chatId, val) {
  ensureChat(chatId);
  db.prepare('UPDATE chats SET locked = ? WHERE id = ?').run(val ? 1 : 0, chatId);
}

// ---------- gbans ----------
function addGban(userId, reason, byId) {
  db.prepare(`INSERT INTO gbans (user_id, reason, by_id, at) VALUES (?, ?, ?, ?)
              ON CONFLICT(user_id) DO UPDATE SET reason=excluded.reason`)
    .run(userId, reason || '', byId, Math.floor(Date.now() / 1000));
}
function removeGban(userId) {
  db.prepare('DELETE FROM gbans WHERE user_id = ?').run(userId);
}
function isGbanned(userId) {
  return !!db.prepare('SELECT 1 FROM gbans WHERE user_id = ?').get(userId);
}

// ---------- approved users (exempt from filters/restrictions in a chat) ----------
function approveUser(chatId, userId) {
  db.prepare(`INSERT INTO approved_users (chat_id, user_id) VALUES (?, ?)
              ON CONFLICT(chat_id, user_id) DO NOTHING`).run(chatId, userId);
}
function unapproveUser(chatId, userId) {
  db.prepare('DELETE FROM approved_users WHERE chat_id = ? AND user_id = ?').run(chatId, userId);
}
function isApproved(chatId, userId) {
  return !!db.prepare('SELECT 1 FROM approved_users WHERE chat_id = ? AND user_id = ?').get(chatId, userId);
}

// ---------- resolved entities cache (for links filter) ----------
function cacheEntityType(username, type) {
  const clean = username.replace('@', '').toLowerCase();
  db.prepare(`INSERT INTO resolved_entities (username, type, checked_at) VALUES (?, ?, ?)
              ON CONFLICT(username) DO UPDATE SET type=excluded.type, checked_at=excluded.checked_at`)
    .run(clean, type, Math.floor(Date.now() / 1000));
}
function getCachedEntity(username, maxAgeSec = 86400) {
  const clean = username.replace('@', '').toLowerCase();
  const row = db.prepare('SELECT * FROM resolved_entities WHERE username = ?').get(clean);
  if (!row) return null;
  if (Math.floor(Date.now() / 1000) - row.checked_at > maxAgeSec) return null;
  return row.type;
}

// ---------- clones ----------
function addClone(token, ownerId, botUsername, name) {
  db.prepare(`INSERT INTO clones (token, owner_id, bot_username, name, created_at, active)
              VALUES (?, ?, ?, ?, ?, 1)`)
    .run(token, ownerId, botUsername, name, Math.floor(Date.now() / 1000));
}
function removeClone(token) {
  db.prepare('DELETE FROM clones WHERE token = ?').run(token);
}
function allClones() {
  return db.prepare('SELECT * FROM clones WHERE active = 1').all();
}

// ---------- stats ----------
function bumpMsgStat() {
  const today = new Date().toISOString().slice(0, 10);
  db.prepare(`INSERT INTO msg_stats (date, count) VALUES (?, 1)
              ON CONFLICT(date) DO UPDATE SET count = count + 1`).run(today);
}
function bumpBroadcastStat(n) {
  const today = new Date().toISOString().slice(0, 10);
  db.prepare(`INSERT INTO broadcast_log (date, sent_count) VALUES (?, ?)
              ON CONFLICT(date) DO UPDATE SET sent_count = sent_count + excluded.sent_count`).run(today, n);
}
function getTodayStats() {
  const today = new Date().toISOString().slice(0, 10);
  const msgs = db.prepare('SELECT count FROM msg_stats WHERE date = ?').get(today);
  const bdc = db.prepare('SELECT sent_count FROM broadcast_log WHERE date = ?').get(today);
  const totalUsers = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  const totalChats = db.prepare('SELECT COUNT(*) c FROM chats').get().c;
  const totalClones = db.prepare('SELECT COUNT(*) c FROM clones WHERE active = 1').get().c;
  return {
    msgsToday: msgs ? msgs.count : 0,
    broadcastsToday: bdc ? bdc.sent_count : 0,
    totalUsers,
    totalChats,
    totalClones
  };
}

module.exports = {
  raw: db,
  upsertUser, findUserByUsername, getUserById, allUserIds, setBotBanned, isBotBanned, removeUserData,
  ensureChat, getChatRow, setForceJoin, setForceJoinAlertTime, setLinksMode, setLocked,
  addGban, removeGban, isGbanned,
  approveUser, unapproveUser, isApproved,
  cacheEntityType, getCachedEntity,
  addClone, removeClone, allClones,
  bumpMsgStat, bumpBroadcastStat, getTodayStats
};
