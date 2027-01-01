// Stage 3: more fun commands, per-group enable/disable and "delete trigger".
const db = require('./database');
const { htmlEscape } = require('./parse');

const rand = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const pick = (list) => list[rand(0, list.length - 1)];

const EIGHT = ['Yes.', 'No.', 'Definitely.', 'Not a chance.', 'Ask again later.', 'Looks good.', 'Very doubtful.', 'Without a doubt.'];
const ROASTS = ['has the reaction speed of a buffering video.', 'is why instructions come with pictures.', 'types "brb" and returns next year.', 'brings a spoon to a knife fight.', 'is running on 2% battery and 1% logic.'];
const PRAISE = ['is the reason this chat is fun.', 'has elite vibes today.', 'is smarter than they let on.', 'makes the group better.', 'deserves a chai break.'];
const METERS = { rate: (n) => `gets ${rand(1, 10)}/10`, iq: () => `has an IQ of ${rand(50, 180)}`, hot: (n) => `is ${n}% hot 🔥`, vibe: (n) => `vibe check: ${n}% ✨` };

function register(commands) {
  try { db.raw.exec('ALTER TABLE chats ADD COLUMN fun_delete INTEGER DEFAULT 0'); } catch { /* exists */ }
  db.raw.exec('CREATE TABLE IF NOT EXISTS disabled_cmds (chat_id INTEGER, cmd TEXT, PRIMARY KEY (chat_id, cmd))');

  const say = (ctx, text) => ctx.reply(text, { parse_mode: 'HTML' });
  const person = (u) => `<a href="tg://user?id=${u.id}">${htmlEscape(u.first_name || u.username || u.id)}</a>`;
  const replied = (ctx) => {
    const r = ctx.message.reply_to_message;
    return r && !r.forum_topic_created ? r : null;
  };
  const target = (ctx) => (replied(ctx) ? replied(ctx).from : ctx.from);

  // text toys repeat user text, so never let them repost links, mentions or blocked words
  const toy = (change) => (ctx, args) => {
    const text = ((args || '').trim() || (replied(ctx) && replied(ctx).text) || '').slice(0, 300);
    if (!text) return ctx.reply('Send some text after the command, or reply to a message.');
    const low = text.toLowerCase();
    const blocked = db.raw.prepare('SELECT word FROM blocklist WHERE chat_id = ?').all(ctx.chat.id).some((r) => low.includes(r.word));
    if (blocked || /https?:|t\.me|www\.|@\w|\w\.(com|in|io|me|net|org)\b/i.test(text)) return ctx.reply('I will not repeat that.');
    return ctx.reply(change(text));
  };

  const fun = {
    '8ball': (ctx) => ctx.reply(`🎱 ${pick(EIGHT)}`),
    roll: (ctx, args) => {
      const m = /^(\d*)d(\d+)$/i.exec((args || '').trim());
      const times = Math.min(Number((m && m[1]) || 1), 20);
      const sides = Math.max(2, Math.min(Number((m && m[2]) || 6), 1000));
      const rolls = Array.from({ length: times || 1 }, () => rand(1, sides));
      return ctx.reply(`🎲 ${rolls.join(', ')}`);
    },
    cf: (ctx) => ctx.reply(`🪙 ${pick(['Heads', 'Tails'])}`),
    spin: (ctx) => ctx.reply(`🎡 The wheel stops at ${pick(['1x', '2x', '5x', '10x', 'nothing', 'JACKPOT'])}`),
    rps: (ctx, args) => {
      const all = ['rock', 'paper', 'scissors'];
      const me = all.indexOf((args || '').trim().toLowerCase());
      if (me < 0) return ctx.reply('Usage: /rps rock, paper or scissors');
      const bot = rand(0, 2);
      return ctx.reply(`I picked ${all[bot]}. ${['Draw!', 'You win!', 'I win!'][(me - bot + 3) % 3]}`);
    },
    choose: (ctx, args) => {
      const options = (args || '').split(/[,|]/).map((s) => s.trim()).filter(Boolean);
      return toy(() => pick(options))(ctx, options.length > 1 ? args : '');
    },
    ship: (ctx) => {
      const other = replied(ctx);
      if (!other) return ctx.reply('Reply to someone to ship yourself with them.');
      return say(ctx, `💘 ${person(ctx.from)} + ${person(other.from)} = ${rand(0, 100)}%`);
    },
    roast: (ctx) => say(ctx, `🔥 ${person(target(ctx))} ${pick(ROASTS)}`),
    compliment: (ctx) => say(ctx, `🌟 ${person(target(ctx))} ${pick(PRAISE)}`),
    mock: toy((t) => [...t.toLowerCase()].map((c, i) => (i % 2 ? c.toUpperCase() : c)).join('')),
    uwu: toy((t) => `${t.replace(/[rl]/g, 'w').replace(/[RL]/g, 'W')} uwu`),
    clap: toy((t) => t.split(/\s+/).join(' 👏 '))
  };
  for (const [name, make] of Object.entries(METERS)) {
    fun[name] = (ctx) => say(ctx, `${person(target(ctx))} ${make(rand(0, 100))}`);
  }

  const all = { ...fun };
  for (const name of ['gay', 'dick', 'virgin', 'luck', 'flush', 'laundry', 'quake', 'pat', 'canny', 'pixel']) if (commands[name]) all[name] = commands[name];
  const NAMES = Object.keys(all);

  const gate = (name, fn) => async (ctx, args) => {
    const group = ctx.chat.type !== 'private';
    if (group && db.raw.prepare('SELECT 1 FROM disabled_cmds WHERE chat_id = ? AND cmd = ?').get(ctx.chat.id, name)) return;
    await fn(ctx, args);
    const row = group && db.getChatRow(ctx.chat.id);
    if (row && row.fun_delete) await ctx.deleteMessage().catch(() => {});
  };
  const out = {};
  for (const name of NAMES) out[name] = gate(name, all[name]);
  out.coinflip = out.cf;
  out.crazytime = out.spin;
  return { commands: out, names: NAMES };
}

module.exports = { register };
