const db = require('./database');
const { e, buildButton } = require('./emoji.js');
const { isOwner } = require('./permissions');
const stateMachine = require('./stateMachine');

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function register(bot) {
  const commands = {};

  commands.bdc = async (ctx) => {
    if (!isOwner(ctx)) return ctx.reply(`${e('🚫')} This command is for the owner only.`, { parse_mode: 'HTML' });
    await ctx.reply(`${e('📢')} Who should receive this broadcast?`, {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[
          buildButton('👥', 'All Users', { callback_data: 'bdc:all' }),
          buildButton('🎯', 'Targeted Users', { callback_data: 'bdc:target' })
        ]]
      }
    });
  };

  bot.action('bdc:all', async (ctx) => {
    if (!isOwner(ctx)) return ctx.answerCbQuery('Owner only', { show_alert: true });
    await ctx.answerCbQuery();
    await ctx.editMessageText(`${e('📝')} Send the broadcast text now (it will go to all users):`, { parse_mode: 'HTML' });
    stateMachine.setState(ctx.from.id, async (ctx2, text) => {
      stateMachine.clearState(ctx2.from.id);
      await runBroadcast(ctx2, db.allUserIds(), text);
    });
  });

  bot.action('bdc:target', async (ctx) => {
    if (!isOwner(ctx)) return ctx.answerCbQuery('Owner only', { show_alert: true });
    await ctx.answerCbQuery();
    await ctx.editMessageText(
      `${e('🎯')} Send the target user IDs (comma-separated for multiple):\n<code>988373636</code> or <code>585884777,88387337,7282828</code>`,
      { parse_mode: 'HTML' }
    );
    stateMachine.setState(ctx.from.id, async (ctx2, idsText) => {
      const ids = idsText.split(',').map((s) => s.trim()).filter((s) => /^\d+$/.test(s)).map(Number);
      if (!ids.length) {
        stateMachine.clearState(ctx2.from.id);
        return ctx2.reply(`${e('❌')} No valid ID found, run /bdc again.`, { parse_mode: 'HTML' });
      }
      await ctx2.reply(`${e('📝')} Now send the broadcast text:`, { parse_mode: 'HTML' });
      stateMachine.setState(ctx2.from.id, async (ctx3, text) => {
        stateMachine.clearState(ctx3.from.id);
        await runBroadcast(ctx3, ids, text);
      });
    });
  });

  async function runBroadcast(ctx, userIds, text) {
    await ctx.reply(`${e('⏳')} Starting broadcast (${userIds.length} users)...`, { parse_mode: 'HTML' });
    let sent = 0, failed = 0;
    for (const id of userIds) {
      try {
        await ctx.telegram.sendMessage(id, text);
        sent++;
      } catch {
        failed++;
      }
      await sleep(40); // stay well under Telegram's rate limits
    }
    db.bumpBroadcastStat(sent);
    await ctx.reply(`${e('✅')} Broadcast complete.\n${e('🚀')} Sent: ${sent}\n${e('❌')} Failed: ${failed}`, { parse_mode: 'HTML' });
  }

  return commands;
}

module.exports = { register };
