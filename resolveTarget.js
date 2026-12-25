const db = require('./database');

/**
 * Figures out who the command is targeting and what text is left over
 * (duration + reason). Priority: reply-to-message > first argument.
 *
 * First argument can be:
 *   - a plain numeric Telegram ID
 *   - @username (resolved via our local users table, built from messages
 *     we've seen in the group — Bot API itself cannot resolve arbitrary
 *     usernames to IDs for ordinary users)
 *
 * Returns { target: {id, first_name, username} | null, rest: string, error: string | null }
 */
async function resolveTarget(ctx, args) {
  if (ctx.message && ctx.message.reply_to_message) {
    const u = ctx.message.reply_to_message.from;
    return { target: { id: u.id, first_name: u.first_name, username: u.username }, rest: args || '', error: null };
  }

  const text = (args || '').trim();
  if (!text) return { target: null, rest: '', error: 'no_target' };

  const parts = text.split(/\s+/);
  const first = parts[0];
  const rest = parts.slice(1).join(' ');

  if (/^\d+$/.test(first)) {
    const local = db.getUserById(Number(first));
    return {
      target: { id: Number(first), first_name: local ? local.first_name : '', username: local ? local.username : null },
      rest,
      error: null
    };
  }

  if (first.startsWith('@')) {
    const local = db.findUserByUsername(first);
    if (local) {
      return { target: { id: local.id, first_name: local.first_name, username: local.username }, rest, error: null };
    }
    return { target: null, rest, error: 'username_not_found' };
  }

  return { target: null, rest: text, error: 'no_target' };
}

module.exports = { resolveTarget };
