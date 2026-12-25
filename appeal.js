const { e } = require('./emoji.js');
const { htmlEscape } = require('./parse');
const stateMachine = require('./stateMachine');

// Call this from the /start handler when payload looks like appeal_<type>_<chatId>_<userId>
async function handleAppealDeepLink(ctx, payload) {
  const m = payload.match(/^appeal_(ban|mute)_(-?\d+)_(\d+)$/);
  if (!m) return false;
  const [, type, chatId, targetId] = m;

  if (String(ctx.from.id) !== String(targetId)) {
    await ctx.reply(`${e('🚫')} Ye appeal link aapke liye nahi hai.`, { parse_mode: 'HTML' });
    return true;
  }

  await ctx.reply(
    `${e('📨')} <b>Appeal</b>\nApna message likho, admins tak bhej diya jayega.`,
    { parse_mode: 'HTML' }
  );

  stateMachine.setState(ctx.from.id, async (ctx2, text) => {
    stateMachine.clearState(ctx2.from.id);
    try {
      await ctx2.telegram.sendMessage(
        chatId,
        `${e('📨')} <b>New Appeal</b> (${type})\n${e('👤')} From: ${htmlEscape(ctx2.from.first_name)} (<code>${ctx2.from.id}</code>)\n${e('📝')} ${htmlEscape(text)}`,
        { parse_mode: 'HTML' }
      );
      await ctx2.reply(`${e('✅')} Appeal bhej diya gaya, admins jald review karenge.`, { parse_mode: 'HTML' });
    } catch {
      await ctx2.reply(`${e('❌')} Appeal bhejne mein dikkat aayi, baad mein try karo.`, { parse_mode: 'HTML' });
    }
  });

  return true;
}

module.exports = { handleAppealDeepLink };
