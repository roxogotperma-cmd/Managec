const { resolveTarget } = require('./resolveTarget');
const { htmlEscape } = require('./parse');

const rand = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

// Edit the reply texts here
const REPLIES = {
  gay: (p) => `🌈 is ${p}% gay`,
  virgin: (p) => `😇 is ${p}% virgin`,
  luck: (p) => `🍀 has ${p}% luck today`,
  flush: () => `🚽 got flushed down the toilet. Bye bye!`
};

function dickText() {
  const n = rand(1, 12);
  const art = `8${'='.repeat(n)}D`; // n inches = n "="
  const head = n <= 3 ? 'You have a micro dih 🤏' : `Your dick size is ${n} inches`;
  return `${head}\n<code>${art}</code>${n <= 3 ? `\n${n} inches` : ''}`;
}

async function who(ctx, args) {
  const { target, error } = await resolveTarget(ctx, args);
  if (error === 'username_not_found') return null;
  const u = target || ctx.from;
  return `<a href="tg://user?id=${u.id}">${htmlEscape(u.first_name || u.username || u.id)}</a>`;
}

function register() {
  const commands = {};
  const send = (ctx, text) => ctx.reply(text, { parse_mode: 'HTML' });
  const unknown = 'I have not seen that user yet. Reply to their message instead.';

  for (const name of Object.keys(REPLIES)) {
    commands[name] = async (ctx, args) => {
      const user = await who(ctx, args);
      return send(ctx, user ? `${user} ${REPLIES[name](rand(0, 100)).replace(/^(\S+) /, '$1 ')}` : unknown);
    };
  }
  commands.dick = async (ctx, args) => {
    const user = await who(ctx, args);
    return send(ctx, user ? `${user}\n${dickText()}` : unknown);
  };
  return commands;
}

module.exports = { register };
