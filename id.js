const db = require('./database');
const { e } = require('./emoji.js');

function register(bot) {
  const commands = {};

  commands.id = async (ctx, args) => {
    const arg = (args || '').trim();

    if (!arg) {
      let text = `${e('🆔')} Your ID: <code>${ctx.from.id}</code>`;
      if (ctx.chat.type !== 'private') text += `\n${e('👥')} Chat ID: <code>${ctx.chat.id}</code>`;
      return ctx.reply(text, { parse_mode: 'HTML' });
    }

    let target = null;
    if (/^\d+$/.test(arg)) {
      target = db.getUserById(Number(arg));
    } else if (arg.startsWith('@')) {
      target = db.findUserByUsername(arg);
    }

    if (!target) {
      return ctx.reply(`${e('⚠️')} Is user ka ID nahi mila (bot ne abhi tak inka message nahi dekha).`, { parse_mode: 'HTML' });
    }

    return ctx.reply(
      `${e('🆔')} ID: <code>${target.id}</code>\n${e('👤')} Name: ${target.first_name || '-'}\n${e('🔤')} Username: ${target.username ? '@' + target.username : '-'}`,
      { parse_mode: 'HTML' }
    );
  };

  return commands;
}

module.exports = { register };
