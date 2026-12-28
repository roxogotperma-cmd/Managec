// Telegram channel backup. NOTE: must NOT require database.js at the top:
// restore has to finish before the database file is opened.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const config = require('./config');

let restoreOk = false; // never overwrite a good backup if restore failed
let running = false;

async function restoreOnce(telegram) {
  const chat = await telegram.getChat(config.BACKUP_CHANNEL_ID);
  const doc = chat.pinned_message && chat.pinned_message.document;
  if (!doc) {
    console.log('[restore] no pinned backup, starting fresh');
    return;
  }
  const link = await telegram.getFileLink(doc.file_id);
  const res = await fetch(link.href);
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
  const data = zlib.gunzipSync(Buffer.from(await res.arrayBuffer()));
  if (data.subarray(0, 15).toString() !== 'SQLite format 3') throw new Error('pinned file is not a database');

  const file = path.resolve(config.DB_PATH);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  for (const f of [file + '-wal', file + '-shm']) fs.rmSync(f, { force: true });
  fs.writeFileSync(file, data);
  console.log(`[restore] restored ${data.length} bytes`);
}

async function restoreOnBoot(telegram) {
  if (!config.BACKUP_CHANNEL_ID) {
    console.error('[restore] BACKUP_CHANNEL_ID missing: data will NOT survive restarts');
    return false;
  }
  for (let i = 1; i <= 5; i++) {
    try {
      await restoreOnce(telegram);
      restoreOk = true;
      return true;
    } catch (err) {
      console.error(`[restore] attempt ${i} failed:`, err.message);
      await new Promise((r) => setTimeout(r, i * 2000));
    }
  }
  console.error('[restore] giving up. Backups are OFF to protect the old backup. Fix and restart.');
  return false;
}

async function backupNow(telegram) {
  if (!config.BACKUP_CHANNEL_ID) return 'BACKUP_CHANNEL_ID is not set';
  if (!restoreOk) return 'Backups are off because restore failed at startup';
  if (running) return 'A backup is already running';
  running = true;
  try {
    const db = require('./database');
    // serialize() includes recent writes that are still in the WAL file
    const gz = zlib.gzipSync(db.raw.serialize());
    // safety: never pin a near-empty database over a much bigger backup
    const chat = await telegram.getChat(config.BACKUP_CHANNEL_ID);
    const old = chat.pinned_message && chat.pinned_message.document;
    if (old && old.file_size > 10000 && gz.length < old.file_size / 4) {
      console.error(`[backup] BLOCKED: new ${gz.length} bytes vs pinned ${old.file_size} bytes`);
      return 'Blocked: current database is much smaller than the pinned backup. Upload a good backup with /db.';
    }
    const msg = await telegram.sendDocument(
      config.BACKUP_CHANNEL_ID,
      { source: gz, filename: 'database.gzp' },
      { caption: `DB backup ${new Date().toISOString()}`, disable_notification: true }
    );
    await telegram.pinChatMessage(config.BACKUP_CHANNEL_ID, msg.message_id, { disable_notification: true });
    console.log('[backup] uploaded + pinned');
    return null;
  } catch (err) {
    console.error('[backup] failed:', err.message);
    return err.message;
  } finally {
    running = false;
  }
}

function startBackupLoop(telegram) {
  setTimeout(() => backupNow(telegram), 60 * 1000);
  setInterval(() => backupNow(telegram), config.BACKUP_INTERVAL_MS);
}

module.exports = { backupNow, restoreOnBoot, startBackupLoop };

// Manual upload: validate the file, make it the pinned backup, then the caller restarts.
async function importBackup(telegram, fileId) {
  if (!config.BACKUP_CHANNEL_ID) throw new Error('BACKUP_CHANNEL_ID is not set');
  const link = await telegram.getFileLink(fileId);
  const res = await fetch(link.href);
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
  let data = Buffer.from(await res.arrayBuffer());
  if (data[0] === 0x1f && data[1] === 0x8b) data = zlib.gunzipSync(data);
  if (data.subarray(0, 15).toString() !== 'SQLite format 3') throw new Error('this is not a database file');

  const tmp = path.resolve(config.DB_PATH) + '.import';
  fs.writeFileSync(tmp, data);
  try {
    const Database = require('better-sqlite3');
    const test = new Database(tmp);
    const ok = test.pragma('integrity_check', { simple: true });
    const users = test.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='users'").get();
    test.close();
    if (ok !== 'ok' || !users) throw new Error('database is damaged or belongs to another bot');
  } finally {
    for (const f of [tmp, tmp + '-wal', tmp + '-shm']) fs.rmSync(f, { force: true });
  }

  await backupNow(telegram); // keep a copy of the current data in the channel
  const wasOk = restoreOk;
  restoreOk = false; // stop the old data from being pinned over the upload
  try {
    const msg = await telegram.sendDocument(
      config.BACKUP_CHANNEL_ID,
      { source: zlib.gzipSync(data), filename: 'database.gzp' },
      { caption: `Manual DB upload ${new Date().toISOString()}` }
    );
    await telegram.pinChatMessage(config.BACKUP_CHANNEL_ID, msg.message_id, { disable_notification: true });
  } catch (err) {
    restoreOk = wasOk;
    throw err;
  }
}
module.exports.importBackup = importBackup;
