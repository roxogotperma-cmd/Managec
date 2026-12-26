const { Telegraf } = require('telegraf');
const db = require('./database');
const { e, buildButton } = require('./emoji.js');
const stateMachine = require('./stateMachine');

/**
 * launchCloneFn: async (token, ownerId) => Promise<botUsername>
 * Provided by index.js, actually builds + launches a new Telegraf instance
 * using the shared botFactory, so clone.js doesn't need to know about it.
 */
function register(bot, launchCloneFn) {
  const commands = {};

  commands.createbot = (ctx) => startCloneWizard(ctx);

  bot.action('clone:create', async (ctx) => {
    await ctx.answerCbQuery();
    await startCloneWizard(ctx);
  });

  async function startCloneWizard(ctx) {
    await ctx.reply(`${e('🤖')} Let's set up your own Group Manager bot.\n${e('📝')} First, what should it be called?`, { parse_mode: 'HTML' });
    stateMachine.setState(ctx.from.id, async (ctx2, name) => {
      stateMachine.clearState(ctx2.from.id);
      await ctx2.reply(`${e('🔤')} Got it. Now send its <b>@username</b> (the one BotFather gave you):`, { parse_mode: 'HTML' });
      stateMachine.setState(ctx2.from.id, async (ctx3, username) => {
        stateMachine.clearState(ctx3.from.id);
        await ctx3.reply(`${e('🔗')} Now send the <b>bot token</b> from BotFather:`, { parse_mode: 'HTML' });
        stateMachine.setState(ctx3.from.id, async (ctx4, token) => {
          stateMachine.clearState(ctx4.from.id);
          await ctx4.reply(`${e('👤')} Last thing — the <b>owner's Telegram ID</b> (who will control this bot):`, { parse_mode: 'HTML' });
          stateMachine.setState(ctx4.from.id, async (ctx5, ownerIdText) => {
            stateMachine.clearState(ctx5.from.id);
            await finalizeClone(ctx5, { name, username: username.replace('@', ''), token: token.trim(), ownerId: ownerIdText.trim() });
          });
        });
      });
    });
  }

  async function finalizeClone(ctx, data) {
    if (!/^\d+:[\w-]+$/.test(data.token)) {
      return ctx.reply(`${e('❌')} That doesn't look like a valid token. Run /createbot to try again.`, { parse_mode: 'HTML' });
    }
    if (!/^\d+$/.test(data.ownerId)) {
      return ctx.reply(`${e('❌')} The owner ID must be numeric. Run /createbot to try again.`, { parse_mode: 'HTML' });
    }

    const testBot = new Telegraf(data.token);
    let me;
    try {
      me = await testBot.telegram.getMe();
    } catch {
      return ctx.reply(`${e('❌')} That token isn't valid. Double-check it and run /createbot again.`, { parse_mode: 'HTML' });
    }

    try {
      db.addClone(data.token, Number(data.ownerId), me.username, data.name);
      await launchCloneFn(data.token, Number(data.ownerId));
    } catch (err) {
      return ctx.reply(`${e('❌')} Couldn't start the bot: ${err.message}`, { parse_mode: 'HTML' });
    }

    await ctx.reply(
      `${e('✅')} <b>${data.name}</b> is live!\n${e('🤖')} @${me.username}\nAdd it to your group and promote it to admin.`,
      {
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[buildButton('➕', 'Add to Group', { url: `https://t.me/${me.username}?startgroup=true` })]] }
      }
    );
  }

  return commands;
}

module.exports = { register };
