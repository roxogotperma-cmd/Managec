const db = require('./database');
const { e } = require('./emoji.js');
const { resolveUsernameType } = require('./client');
const { isAdmin } = require('./permissions');

function register(bot) {
  const commands = {};

  commands.links = async (ctx, args) => {
    if (ctx.chat.type === 'private') return;
    if (!(await isAdmin(ctx))) return ctx.reply(`${e('🚫')} Sirf admins ye command use kar sakte hain.`, { parse_mode: 'HTML' });
    const mode = (args || '').trim().toLowerCase();
    if (mode === 'off') {
      db.setLinksMode(ctx.chat.id, 'off');
      return ctx.reply(`${e('🚫')} Links filter ON kar diya — ab links aur bot/channel/group @mentions turant delete honge.`, { parse_mode: 'HTML' });
    }
    if (mode === 'on') {
      db.setLinksMode(ctx.chat.id, 'on');
      return ctx.reply(`${e('🔗')} Links allow kar diye gaye — ab links/@mentions delete nahi honge.`, { parse_mode: 'HTML' });
    }
    return ctx.reply(`${e('⚠️')} Use karo: <code>/links on</code> ya <code>/links off</code>`, { parse_mode: 'HTML' });
  };

  // Middleware: runs on every group text/caption message.
  bot.use(async (ctx, next) => {
    const msg = ctx.message || ctx.editedMessage;
    if (!ctx.chat || ctx.chat.type === 'private' || !msg) return next();

    const row = db.getChatRow(ctx.chat.id);
    const mode = row ? row.links_mode : 'on';
    if (mode !== 'off') return next(); // 'off' = filtering active, 'on' = links allowed

    const text = msg.text || msg.caption || '';
    if (!text) return next();

    try {
      const member = await ctx.telegram.getChatMember(ctx.chat.id, ctx.from.id);
      if (['administrator', 'creator'].includes(member.status)) return next();
    } catch { /* ignore, proceed with filtering */ }

    const entities = msg.entities || msg.caption_entities || [];
    let shouldDelete = false;

    for (const ent of entities) {
      if (ent.type === 'url' || ent.type === 'text_link') {
        shouldDelete = true;
        break;
      }
      if (ent.type === 'mention') {
        const username = text.substr(ent.offset, ent.length);
        const type = await classifyUsername(username);
        if (type === 'bot' || type === 'channel' || type === 'group' || type === 'unknown_guess_restricted') {
          shouldDelete = true;
          break;
        }
      }
      // 'text_mention' = mention of a real user without username -> always allowed, skip
    }

    if (shouldDelete) {
      try { await ctx.deleteMessage(); } catch {}
      return; // stop here, don't call next()
    }
    return next();
  });

  return commands;
}

async function classifyUsername(username) {
  const cached = db.getCachedEntity(username);
  if (cached) return cached;

  let type = 'user'; // safe default: allow if we can't determine
  const clean = username.replace('@', '');
  try {
    type = await resolveUsernameType(clean);
  } catch {
    // Fallback heuristic if the userbot (GramJS) isn't configured:
    type = clean.toLowerCase().endsWith('bot') ? 'bot' : 'user';
  }
  db.cacheEntityType(username, type);
  return type;
}

module.exports = { register };
