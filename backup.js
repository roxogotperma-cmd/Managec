const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const config = require('./config');

/**
 * Gzips the sqlite file and uploads it as a .gzp document to the backup
 * channel, then pins it (so restore-on-boot can always find the latest one
 * via the channel's pinned message, without needing to read channel history).
 */
async function backupNow(telegram) {
  if (!config.BACKUP_CHANNEL_ID) return;
  try {
    const dbFile = path.resolve(config.DB_PATH);
    if (!fs.existsSync(dbFile)) return;
    const data = fs.readFileSync(dbFile);
    const gz = zlib.gzipSync(data);
    const tmpPath = path.join(os.tmpdir(), `backup_${Date.now()}.gzp`);
    fs.writeFileSync(tmpPath, gz);

    const msg = await telegram.sendDocument(config.BACKUP_CHANNEL_ID, {
      source: tmpPath,
      filename: 'database.gzp'
    }, {
      caption: `DB backup — ${new Date().toISOString()}`
    });

    await telegram.pinChatMessage(config.BACKUP_CHANNEL_ID, msg.message_id, { disable_notification: true });
    fs.unlinkSync(tmpPath);
    console.log('[backup] uploaded + pinned');
  } catch (err) {
    console.error('[backup] failed:', err.message);
  }
}

/**
 * On boot: reads the channel's currently pinned message, downloads its
 * .gzp document and overwrites the local sqlite file with it.
 * Returns true if a restore happened.
 */
async function restoreOnBoot(telegram) {
  if (!config.BACKUP_CHANNEL_ID) return false;
  try {
    const chat = await telegram.getChat(config.BACKUP_CHANNEL_ID);
    const pinned = chat.pinned_message;
    if (!pinned || !pinned.document) {
      console.log('[restore] no pinned backup found, starting fresh');
      return false;
    }
    const fileLink = await telegram.getFileLink(pinned.document.file_id);
    const res = await fetch(fileLink.href);
    const buf = Buffer.from(await res.arrayBuffer());
    const data = zlib.gunzipSync(buf);

    const dbFile = path.resolve(config.DB_PATH);
    const dir = path.dirname(dbFile);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(dbFile, data);
    console.log('[restore] database restored from channel backup');
    return true;
  } catch (err) {
    console.error('[restore] failed, starting fresh:', err.message);
    return false;
  }
}

function startBackupLoop(telegram) {
  setInterval(() => backupNow(telegram), config.BACKUP_INTERVAL_MS);
}

module.exports = { backupNow, restoreOnBoot, startBackupLoop };
