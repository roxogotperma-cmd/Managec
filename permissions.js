const config = require('./config');

function isOwner(ctx) {
  return String(ctx.from.id) === config.OWNER_ID;
}

async function isAdmin(ctx) {
  if (!ctx.chat || ctx.chat.type === 'private') return false;
  if (isOwner(ctx)) return true;
  try {
    const member = await ctx.telegram.getChatMember(ctx.chat.id, ctx.from.id);
    return member.status === 'administrator' || member.status === 'creator';
  } catch {
    return false;
  }
}

module.exports = { isOwner, isAdmin };
