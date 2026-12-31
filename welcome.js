const db = require('./database');
const { isAdmin } = require('./permissions');
const { htmlEscape } = require('./parse');
const { e, buildButton } = require('./emoji.js');
const stateMachine = require('./stateMachine');
const { UNMUTED_PERMS, MUTED_PERMS } = require('./moderation');

function mention(user) {
  const name = htmlEscape(user.first_name || user.username || user.id);
  return `<a href="tg://user?id=${user.id}">${name}</a>`;
}

function generateCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I to avoid confusion
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function buildWelcomeText(chatRow, user) {
  const m = mention(user);
  const template = chatRow && chatRow.welcome_text;
  if (!template) return `${e('👋')} Welcome, ${m}!`;
  if (template.includes('{mention}')) return template.replace(/{mention}/g, m);
  return `${m}\n${template}`;
}

/**
 * Called from the /start handler when the deep-link payload is "verify_<chatId>".
 */
async function handleVerifyDeepLink(ctx, chatId) {
  const verification = db.raw
    .prepare('SELECT * FROM verifications WHERE chat_id = ? AND user_id = ?')
    .get(chatId, ctx.from.id);

  if (!verification) {
    await ctx.reply(`${e('⚠️')} I don't have a pending verification for you in that group.`, { parse_mode: 'HTML' });
    return true;
  }
  if (verification.verified) {
    await ctx.reply(`${e('✅')} You're already verified there.`, { parse_mode: 'HTML' });
    return true;
  }

  await ctx.reply(
    `${e('🔎')} <b>Verification</b>\nSend me this code to prove you're human:\n<code>${verification.code}</code>`,
    { parse_mode: 'HTML' }
  );

  stateMachine.setState(ctx.from.id, async (ctx2, text) => {
    if (text.trim().toUpperCase() === verification.code) {
      db.markVerified(chatId, ctx2.from.id);
      stateMachine.clearState(ctx2.from.id);
      try {
        await ctx2.telegram.restrictChatMember(chatId, ctx2.from.id, { permissions: UNMUTED_PERMS });
      } catch { /* bot may have lost admin rights, ignore */ }
      await ctx2.reply(`${e('✅')} Verified! You can now chat in the group.`, { parse_mode: 'HTML' });
    } else {
      await ctx2.reply(`${e('❌')} That code doesn't match. Please try again.`, { parse_mode: 'HTML' });
      // leave the state active so they can retry
    }
  });

  return true;
}

function register(bot, botUsernameGetter) {
  const commands = {};

  // per-group switch for the captcha, on by default
  try { db.raw.exec('ALTER TABLE chats ADD COLUMN verify_enabled INTEGER DEFAULT 1'); } catch { /* column exists */ }

  commands.verify = async (ctx, args) => {
    if (ctx.chat.type === 'private') return;
    if (!(await isAdmin(ctx))) return ctx.reply(`${e('🚫')} This command is for admins only.`, { parse_mode: 'HTML' });
    const mode = (args || '').trim().toLowerCase();
    if (mode !== 'on' && mode !== 'off') {
      return ctx.reply(`${e('⚠️')} Usage: <code>/verify on</code> or <code>/verify off</code>`, { parse_mode: 'HTML' });
    }
    db.ensureChat(ctx.chat.id, ctx.chat.title);
    db.raw.prepare('UPDATE chats SET verify_enabled = ? WHERE id = ?').run(mode === 'on' ? 1 : 0, ctx.chat.id);
    await ctx.reply(`${e('✅')} New member verification is now <b>${mode}</b>.`, { parse_mode: 'HTML' });
  };

  commands.welcome = async (ctx, args) => {
    if (ctx.chat.type === 'private') return;
    if (!(await isAdmin(ctx))) return ctx.reply(`${e('🚫')} This command is for admins only.`, { parse_mode: 'HTML' });
    const text = (args || '').trim();
    if (!text) {
      return ctx.reply(
        `${e('⚠️')} Usage: <code>/welcome Welcome {mention} to the group!</code>\nUse <code>{mention}</code> anywhere you want the new member tagged.`,
        { parse_mode: 'HTML' }
      );
    }
    db.setWelcomeText(ctx.chat.id, text);
    await ctx.reply(`${e('✅')} Welcome message updated.`, { parse_mode: 'HTML' });
  };

  // New member handling: mute until verified, send welcome + Verify in DM button.
  // Uses chat_member updates: they arrive even when Telegram posts no "joined" message.
  // The bot must be an admin of the group to receive them.
  bot.on('chat_member', async (ctx, next) => {
    const { old_chat_member: before, new_chat_member: after } = ctx.chatMember;
    const inGroup = (m) => ['member', 'administrator', 'creator'].includes(m.status) || (m.status === 'restricted' && m.is_member);
    const member = after.user;
    if (inGroup(before) || !inGroup(after) || member.is_bot) return next();

    db.upsertUser(member, ctx.chat.id);
    const chatRow = db.getChatRow(ctx.chat.id);

    const verify = !chatRow || chatRow.verify_enabled !== 0;
    if (verify) {
      try {
        await ctx.telegram.restrictChatMember(ctx.chat.id, member.id, { permissions: MUTED_PERMS });
      } catch (err) {
        console.error('[welcome] cannot mute:', err.message);
      }
      db.createVerification(ctx.chat.id, member.id, generateCode());
    }

    const username = verify ? botUsernameGetter() : null;
    const note = !verify ? '' : `\n\n${e('🔎')} Please verify you're human before you can chat here.`;
    const extra = {
      parse_mode: 'HTML',
      reply_markup: username
        ? { inline_keyboard: [[buildButton('🔎', 'Verify in DM', { url: `https://t.me/${username}?start=verify_${ctx.chat.id}` })]] }
        : undefined
    };
    try {
      await ctx.reply(buildWelcomeText(chatRow, member) + note, extra);
    } catch (err) {
      // usually a "<" in the custom welcome text breaking HTML: send the default instead
      console.error('[welcome] custom text failed:', err.message);
      await ctx.reply(buildWelcomeText(null, member) + note, extra).catch((e2) => console.error('[welcome]', e2.message));
    }
    return next();
  });

  return commands;
}

module.exports = { register, handleVerifyDeepLink };
