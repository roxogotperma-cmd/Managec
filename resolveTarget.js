const db = require('./database');
const { getUserbotClient } = require('./client');

// Looks up an @username: first in our DB, then through the userbot (if configured).
async function findByUsername(ctx, username) {
  const local = db.findUserByUsername(username);
  if (local) return local;
  // group admins can always be listed by the Bot API
  try {
    const name = username.slice(1).toLowerCase();
    const admins = await ctx.getChatAdministrators();
    const found = admins.find((a) => (a.user.username || '').toLowerCase() === name);
    if (found) return found.user;
  } catch (err) {
    console.error('[resolve] admin list:', err.message);
  }
  try {
    const client = await getUserbotClient();
    if (!client) return null;
    const u = await client.getEntity(username);
    if (u.className !== 'User') return null;
    return { id: Number(u.id.toString()), first_name: u.firstName || '', username: u.username || null };
  } catch (err) {
    console.error('[resolve] userbot:', username, err.message);
    return null;
  }
}

const pick = (u) => ({ id: u.id, first_name: u.first_name || '', username: u.username || null });

// Priority: @username / ID / name-mention typed in the command, then the replied message.
async function resolveTarget(ctx, args) {
  const text = (args || '').trim();
  const [first = '', ...others] = text.split(/\s+/);
  const rest = others.join(' ');

  // users without a username: Telegram sends a "text_mention" entity
  const msg = ctx.message || {};
  const tm = (msg.entities || []).find((x) => x.type === 'text_mention' && x.offset === msg.text.indexOf(' ') + 1);
  if (tm) {
    const after = msg.text.slice(tm.offset + tm.length).trim();
    return { target: pick(tm.user), rest: after, error: null };
  }

  if (/^@\w+$/.test(first)) {
    const u = await findByUsername(ctx, first);
    return u ? { target: pick(u), rest, error: null } : { target: null, rest, error: 'username_not_found' };
  }
  if (/^\d{5,}$/.test(first)) {
    const local = db.getUserById(Number(first));
    return { target: pick(local || { id: Number(first) }), rest, error: null };
  }

  const replied = msg.reply_to_message;
  if (replied && !replied.forum_topic_created) return { target: pick(replied.from), rest: text, error: null };

  return { target: null, rest: text, error: 'no_target' };
}

function targetError(error) {
  if (error === 'username_not_found') {
    return 'I could not find that @username. Reply to their message or use their numeric ID.';
  }
  return 'Specify a user by replying to their message, or with @username / ID.';
}

module.exports = { resolveTarget, targetError };
