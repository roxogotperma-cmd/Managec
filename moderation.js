const db = require('./database');
const { isAdmin, isOwner } = require('./permissions');
const { resolveTarget } = require('./resolveTarget');
const { parseDurationReason, untilDateFromDuration, humanizeDuration, htmlEscape } = require('./parse');
const { e } = require('./emoji.js');

const UNMUTED_PERMS = {
  can_send_messages: true, can_send_audios: true, can_send_documents: true, can_send_photos: true,
  can_send_videos: true, can_send_video_notes: true, can_send_voice_notes: true, can_send_polls: true,
  can_send_other_messages: true, can_add_web_page_previews: true, can_invite_users: true
};
const MUTED_PERMS = Object.fromEntries(Object.keys(UNMUTED_PERMS).map(k => [k, false]));

function mention(target) {
  const name = htmlEscape(target.first_name || target.username || target.id);
  return `<a href="tg://user?id=${target.id}">${name}</a>`;
}

function appealUrl(botUsername, chatId, type, targetId) {
  return `https://t.me/${botUsername}?start=appeal_${type}_${chatId}_${targetId}`;
}

function register(bot, botUsernameGetter) {
  const commands = {};

  commands.ban = async (ctx, args) => {
    if (ctx.chat.type === 'private') return;
    if (!(await isAdmin(ctx))) return ctx.reply(`${e('🚫')} Sirf admins ye command use kar sakte hain.`, { parse_mode: 'HTML' });
    const { target, rest, error } = await resolveTarget(ctx, args);
    if (error) return ctx.reply(`${e('⚠️')} User specify karo — reply karke ya @username/ID dekar.`, { parse_mode: 'HTML' });

    const { duration, reason } = parseDurationReason(rest);
    const untilDate = untilDateFromDuration(duration);
    try {
      await ctx.telegram.banChatMember(ctx.chat.id, target.id, { until_date: untilDate });
    } catch (err) {
      return ctx.reply(`${e('❌')} Ban nahi ho paya: ${htmlEscape(err.description || err.message)}`, { parse_mode: 'HTML' });
    }

    const durText = humanizeDuration(duration);
    const reasonText = reason ? htmlEscape(reason) : 'Not specified';
    await ctx.reply(
      `${e('🚫')} <b>User Banned</b>\n${mention(target)}\n${e('⏱️')} Duration: ${durText}\n${e('📝')} Reason: ${reasonText}`,
      {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[
            { text: `${e('✅')} Unban`, callback_data: `unban:${target.id}` }
          ], [
            { text: `${e('📨')} Appeal`, url: appealUrl(botUsernameGetter(), ctx.chat.id, 'ban', target.id) }
          ]]
        }
      }
    );
  };

  commands.mute = async (ctx, args) => {
    if (ctx.chat.type === 'private') return;
    if (!(await isAdmin(ctx))) return ctx.reply(`${e('🚫')} Sirf admins ye command use kar sakte hain.`, { parse_mode: 'HTML' });
    const { target, rest, error } = await resolveTarget(ctx, args);
    if (error) return ctx.reply(`${e('⚠️')} User specify karo — reply karke ya @username/ID dekar.`, { parse_mode: 'HTML' });

    const { duration, reason } = parseDurationReason(rest);
    const untilDate = untilDateFromDuration(duration);
    try {
      await ctx.telegram.restrictChatMember(ctx.chat.id, target.id, { permissions: MUTED_PERMS, until_date: untilDate });
    } catch (err) {
      return ctx.reply(`${e('❌')} Mute nahi ho paya: ${htmlEscape(err.description || err.message)}`, { parse_mode: 'HTML' });
    }

    const durText = humanizeDuration(duration);
    const reasonText = reason ? htmlEscape(reason) : 'Not specified';
    await ctx.reply(
      `${e('🔇')} <b>User Muted</b>\n${mention(target)}\n${e('⏱️')} Duration: ${durText}\n${e('📝')} Reason: ${reasonText}`,
      {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[
            { text: `${e('🔊')} Unmute`, callback_data: `unmute:${target.id}` }
          ], [
            { text: `${e('📨')} Appeal`, url: appealUrl(botUsernameGetter(), ctx.chat.id, 'mute', target.id) }
          ]]
        }
      }
    );
  };

  commands.kick = async (ctx, args) => {
    if (ctx.chat.type === 'private') return;
    if (!(await isAdmin(ctx))) return ctx.reply(`${e('🚫')} Sirf admins ye command use kar sakte hain.`, { parse_mode: 'HTML' });
    const { target, error } = await resolveTarget(ctx, args);
    if (error) return ctx.reply(`${e('⚠️')} User specify karo — reply karke ya @username/ID dekar.`, { parse_mode: 'HTML' });
    try {
      await ctx.telegram.banChatMember(ctx.chat.id, target.id);
      await ctx.telegram.unbanChatMember(ctx.chat.id, target.id, { only_if_banned: true });
    } catch (err) {
      return ctx.reply(`${e('❌')} Kick nahi ho paya: ${htmlEscape(err.description || err.message)}`, { parse_mode: 'HTML' });
    }
    await ctx.reply(`${e('👢')} ${mention(target)} group se kick kar diya gaya.`, { parse_mode: 'HTML' });
  };

  commands.kickme = async (ctx) => {
    if (ctx.chat.type === 'private') return;
    try {
      await ctx.telegram.banChatMember(ctx.chat.id, ctx.from.id);
      await ctx.telegram.unbanChatMember(ctx.chat.id, ctx.from.id, { only_if_banned: true });
      await ctx.reply(`${e('👋')} Theek hai, phir milenge!`, { parse_mode: 'HTML' });
    } catch (err) {
      await ctx.reply(`${e('❌')} ${htmlEscape(err.description || err.message)}`, { parse_mode: 'HTML' });
    }
  };

  commands.gban = async (ctx, args) => {
    if (!(await isOwner(ctx)) && !(await isAdmin(ctx))) {
      return ctx.reply(`${e('🚫')} Sirf admins ye command use kar sakte hain.`, { parse_mode: 'HTML' });
    }
    const { target, rest, error } = await resolveTarget(ctx, args);
    if (error) return ctx.reply(`${e('⚠️')} User specify karo — reply karke ya @username/ID dekar.`, { parse_mode: 'HTML' });
    const { reason } = parseDurationReason(rest);
    db.addGban(target.id, reason, ctx.from.id);
    if (ctx.chat.type !== 'private') {
      try { await ctx.telegram.banChatMember(ctx.chat.id, target.id); } catch {}
    }
    await ctx.reply(`${e('🌍')} ${mention(target)} ko globally ban kar diya gaya.`, { parse_mode: 'HTML' });
  };

  commands.ungban = async (ctx, args) => {
    if (!(await isOwner(ctx))) return ctx.reply(`${e('🚫')} Sirf owner.`, { parse_mode: 'HTML' });
    const { target, error } = await resolveTarget(ctx, args);
    if (error) return ctx.reply(`${e('⚠️')} User specify karo.`, { parse_mode: 'HTML' });
    db.removeGban(target.id);
    await ctx.reply(`${e('✅')} Global ban hata diya gaya.`, { parse_mode: 'HTML' });
  };

  commands.promote = async (ctx, args) => {
    if (ctx.chat.type === 'private') return;
    if (!(await isAdmin(ctx))) return ctx.reply(`${e('🚫')} Sirf admins ye command use kar sakte hain.`, { parse_mode: 'HTML' });
    const { target, error } = await resolveTarget(ctx, args);
    if (error) return ctx.reply(`${e('⚠️')} User specify karo — reply karke ya @username/ID dekar.`, { parse_mode: 'HTML' });
    try {
      await ctx.telegram.promoteChatMember(ctx.chat.id, target.id, {
        can_change_info: false, can_delete_messages: true, can_invite_users: true,
        can_restrict_members: true, can_pin_messages: true, can_promote_members: false
      });
    } catch (err) {
      return ctx.reply(`${e('❌')} ${htmlEscape(err.description || err.message)}`, { parse_mode: 'HTML' });
    }
    await ctx.reply(`${e('👑')} ${mention(target)} ab admin hai.`, { parse_mode: 'HTML' });
  };

  commands.demote = async (ctx, args) => {
    if (ctx.chat.type === 'private') return;
    if (!(await isAdmin(ctx))) return ctx.reply(`${e('🚫')} Sirf admins ye command use kar sakte hain.`, { parse_mode: 'HTML' });
    const { target, error } = await resolveTarget(ctx, args);
    if (error) return ctx.reply(`${e('⚠️')} User specify karo — reply karke ya @username/ID dekar.`, { parse_mode: 'HTML' });
    try {
      await ctx.telegram.promoteChatMember(ctx.chat.id, target.id, {
        can_change_info: false, can_delete_messages: false, can_invite_users: false,
        can_restrict_members: false, can_pin_messages: false, can_promote_members: false
      });
    } catch (err) {
      return ctx.reply(`${e('❌')} ${htmlEscape(err.description || err.message)}`, { parse_mode: 'HTML' });
    }
    await ctx.reply(`${e('📉')} ${mention(target)} ko demote kar diya gaya.`, { parse_mode: 'HTML' });
  };

  // ---- callback buttons ----
  bot.action(/^unban:(-?\d+)$/, async (ctx) => {
    if (!(await isAdmin(ctx))) return ctx.answerCbQuery('Admins only', { show_alert: true });
    const userId = ctx.match[1];
    try {
      await ctx.telegram.unbanChatMember(ctx.chat.id, userId, { only_if_banned: true });
      await ctx.answerCbQuery('Unbanned ✅');
      await ctx.editMessageReplyMarkup({ inline_keyboard: [[{ text: `${e('✅')} Unbanned`, callback_data: 'noop' }]] });
    } catch (err) {
      await ctx.answerCbQuery('Failed: ' + (err.description || err.message), { show_alert: true });
    }
  });

  bot.action(/^unmute:(-?\d+)$/, async (ctx) => {
    if (!(await isAdmin(ctx))) return ctx.answerCbQuery('Admins only', { show_alert: true });
    const userId = ctx.match[1];
    try {
      await ctx.telegram.restrictChatMember(ctx.chat.id, userId, { permissions: UNMUTED_PERMS });
      await ctx.answerCbQuery('Unmuted 🔊');
      await ctx.editMessageReplyMarkup({ inline_keyboard: [[{ text: `${e('🔊')} Unmuted`, callback_data: 'noop' }]] });
    } catch (err) {
      await ctx.answerCbQuery('Failed: ' + (err.description || err.message), { show_alert: true });
    }
  });

  bot.action('noop', (ctx) => ctx.answerCbQuery());

  // Global enforcement: auto-ban anyone globally gbanned who tries to message in a group.
  bot.use(async (ctx, next) => {
    if (ctx.chat && ctx.chat.type !== 'private' && ctx.from && db.isGbanned(ctx.from.id)) {
      try {
        await ctx.telegram.banChatMember(ctx.chat.id, ctx.from.id);
        if (ctx.message) await ctx.deleteMessage();
      } catch { /* bot may not be admin here, ignore */ }
      return;
    }
    return next();
  });

  return commands;
}

module.exports = { register, UNMUTED_PERMS, MUTED_PERMS };
