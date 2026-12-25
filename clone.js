const { Telegraf } = require('telegraf');
const db = require('./database');
const { e } = require('./emoji.js');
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
    await ctx.reply(`${e('🤖')} Chalo apna khud ka Group Manager bot banate hain.\n${e('📝')} Sabse pehle, bot ka <b>naam</b> batao:`, { parse_mode: 'HTML' });
    stateMachine.setState(ctx.from.id, async (ctx2, name) => {
      stateMachine.clearState(ctx2.from.id);
      await ctx2.reply(`${e('🔤')} Theek hai. Ab bot ka <b>@username</b> batao (jo BotFather ne diya):`, { parse_mode: 'HTML' });
      stateMachine.setState(ctx2.from.id, async (ctx3, username) => {
        stateMachine.clearState(ctx3.from.id);
        await ctx3.reply(`${e('🔗')} Ab BotFather se mila <b>bot token</b> bhejo:`, { parse_mode: 'HTML' });
        stateMachine.setState(ctx3.from.id, async (ctx4, token) => {
          stateMachine.clearState(ctx4.from.id);
          await ctx4.reply(`${e('👤')} Aakhri cheez — <b>Owner Telegram ID</b> batao (jo iss bot ka boss hoga):`, { parse_mode: 'HTML' });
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
      return ctx.reply(`${e('❌')} Token galat lag raha hai, /createbot se dobara try karo.`, { parse_mode: 'HTML' });
    }
    if (!/^\d+$/.test(data.ownerId)) {
      return ctx.reply(`${e('❌')} Owner ID numeric honi chahiye, /createbot se dobara try karo.`, { parse_mode: 'HTML' });
    }

    const testBot = new Telegraf(data.token);
    let me;
    try {
      me = await testBot.telegram.getMe();
    } catch {
      return ctx.reply(`${e('❌')} Ye token valid nahi hai, check karke /createbot se dobara try karo.`, { parse_mode: 'HTML' });
    }

    try {
      db.addClone(data.token, Number(data.ownerId), me.username, data.name);
      await launchCloneFn(data.token, Number(data.ownerId));
    } catch (err) {
      return ctx.reply(`${e('❌')} Bot start nahi ho paya: ${err.message}`, { parse_mode: 'HTML' });
    }

    await ctx.reply(
      `${e('✅')} <b>${data.name}</b> ban gaya!\n${e('🤖')} @${me.username}\nAb usko apne group mein admin bana ke add kar do.`,
      {
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: `${e('➕')} Add to Group`, url: `https://t.me/${me.username}?startgroup=true` }]] }
      }
    );
  }

  return commands;
}

module.exports = { register };
