// Stage 5: light avatar effects. One render at a time to stay within 512 MB.
const { resolveTarget } = require('./resolveTarget');

const SIZE = 240;
const FRAMES = 12;
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };

let busy = false;
const lastUse = new Map();

// build an animated GIF from FRAMES calls to draw(i)
async function animate(sharp, draw) {
  const frames = [];
  for (let i = 0; i < FRAMES; i++) frames.push(await draw(i));
  return sharp(Buffer.concat(frames), { raw: { width: SIZE, height: SIZE * FRAMES, channels: 4, pageHeight: SIZE } })
    .gif({ loop: 0, delay: Array(FRAMES).fill(70) })
    .toBuffer();
}

// place an image of the given size on a blank square
const place = (sharp, input, left, top) => sharp({ create: { width: SIZE, height: SIZE, channels: 4, background: '#17212b' } })
  .composite([{ input, left: Math.round(left), top: Math.round(top) }])
  .ensureAlpha().raw().toBuffer();

const EFFECTS = {
  laundry: (sharp, img) => animate(sharp, async (i) => {
    const turned = await sharp(img).rotate((360 / FRAMES) * i, { background: CLEAR }).png().toBuffer();
    const { width, height } = await sharp(turned).metadata();
    const cut = await sharp(turned).extract({ left: Math.floor((width - SIZE) / 2), top: Math.floor((height - SIZE) / 2), width: SIZE, height: SIZE }).png().toBuffer();
    return place(sharp, cut, 0, 0);
  }),
  quake: (sharp, img) => animate(sharp, async (i) => {
    const small = await sharp(img).resize(SIZE - 30, SIZE - 30).png().toBuffer();
    return place(sharp, small, 15 + Math.sin(i * 2.6) * 14, 15 + Math.cos(i * 3.4) * 14);
  }),
  pat: (sharp, img) => animate(sharp, async (i) => {
    const squash = Math.round(Math.abs(Math.sin((i / FRAMES) * Math.PI * 2)) * 40);
    const body = await sharp(img).resize(SIZE - 40, SIZE - 60 - squash, { fit: 'fill' }).png().toBuffer();
    return place(sharp, body, 20, 60 + squash);
  }),
  canny: (sharp, img) => sharp(img).flatten().grayscale()
    .convolve({ width: 3, height: 3, kernel: [-1, -1, -1, -1, 8, -1, -1, -1, -1] }).png().toBuffer(),
  pixel: async (sharp, img) => {
    const tiny = await sharp(img).resize(24, 24).png().toBuffer();
    return sharp(tiny).resize(SIZE, SIZE, { kernel: 'nearest' }).png().toBuffer();
  }
};

async function avatar(ctx, userId) {
  const photos = await ctx.telegram.getUserProfilePhotos(userId, 0, 1);
  if (!photos.total_count) return null;
  const sizes = photos.photos[0];
  const link = await ctx.telegram.getFileLink(sizes[Math.min(1, sizes.length - 1)].file_id);
  const res = await fetch(link.href);
  if (!res.ok) throw new Error(`download failed: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

function register() {
  const out = {};
  for (const [name, effect] of Object.entries(EFFECTS)) {
    out[name] = async (ctx, args) => {
      const { target, error } = await resolveTarget(ctx, args);
      if (error === 'username_not_found') return ctx.reply('I could not find that user. Reply to their message instead.');
      const user = target || ctx.from;
      if (busy || Date.now() - (lastUse.get(ctx.from.id) || 0) < 15000) return ctx.reply('Please wait a few seconds and try again.');
      busy = true;
      lastUse.set(ctx.from.id, Date.now());
      try {
        const sharp = require('sharp'); // loaded here so a failed install cannot stop the bot
        sharp.cache(false);
        sharp.concurrency(1);
        const photo = await avatar(ctx, user.id);
        if (!photo) return await ctx.reply('No profile photo to use (or it is hidden).');
        const img = await sharp(photo).resize(SIZE, SIZE).ensureAlpha().png().toBuffer();
        const result = await effect(sharp, img);
        if (result.subarray(0, 3).toString() === 'GIF') await ctx.replyWithAnimation({ source: result, filename: `${name}.gif` });
        else await ctx.replyWithPhoto({ source: result });
      } catch (err) {
        console.error(`[effect:${name}]`, err.message);
        await ctx.reply('Could not make that image.');
      } finally {
        busy = false;
      }
    };
  }
  return out;
}

module.exports = { register };
