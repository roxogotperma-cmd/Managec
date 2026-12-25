const { e } = require('./emoji.js');
const { handleAppealDeepLink } = require('./appeal');

function register(bot) {
  const commands = {};

  commands.start = async (ctx, args) => {
    if (ctx.chat.type !== 'private') return;

    const payload = (args || '').trim();
    if (payload.startsWith('appeal_')) {
      const handled = await handleAppealDeepLink(ctx, payload);
      if (handled) return;
    }

    await ctx.reply(
      `${e('👋')} Namaste ${ctx.from.first_name}!\n${e('🛡️')} Main ek Group Manager bot hoon — moderation, force-join, link filter aur bohot kuch.`,
      {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: `${e('🤖')} Create Your Own Group Manager Bot`, callback_data: 'clone:create' }]
          ]
        }
      }
    );
  };

  return commands;
}

module.exports = { register };
