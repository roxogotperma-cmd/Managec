// Stage 5: light avatar effects. One render at a time to stay within 512 MB.
const { resolveTarget } = require('./resolveTarget');

const SIZE = 240;
const PIXEL_OUT = 512;
const FRAMES = 12;
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };

let busy = false;
const lastUse = new Map();

// drawings made from plain shapes (no fonts needed on the server)
const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`);

const WASHER = svg(SIZE, SIZE, `<rect width="${SIZE}" height="${SIZE}" fill="#17212b"/>
  <rect x="25" y="8" width="190" height="224" rx="16" fill="#e8edf2"/>
  <rect x="25" y="8" width="190" height="44" rx="16" fill="#c5ced8"/>
  <circle cx="55" cy="30" r="11" fill="#5b6b7c"/><rect x="53" y="21" width="4" height="10" fill="#fff"/>
  <rect x="120" y="21" width="74" height="18" rx="4" fill="#223"/><circle cx="133" cy="30" r="4" fill="#4d8"/><circle cx="148" cy="30" r="4" fill="#fc4"/>
  <circle cx="120" cy="140" r="78" fill="#9aa7b5"/><circle cx="120" cy="140" r="68" fill="#3a4653"/>`);

// foam and water line over the drum window; bubbles move each frame
const WATER = (i) => {
  const wave = Math.sin((i / FRAMES) * Math.PI * 2) * 7;
  const bubbles = [[85, 168, 7], [106, 182, 5], [138, 172, 8], [155, 160, 4], [122, 160, 5]]
    .map(([x, y, r], n) => `<circle cx="${x}" cy="${y + Math.sin((i + n * 2) / 2) * 6}" r="${r}" fill="#fff" fill-opacity="0.75"/>`).join('');
  return svg(SIZE, SIZE, `<path d="M61 158 Q90 ${146 + wave} 120 158 T179 158 A62 62 0 0 1 61 158Z" fill="#4aa8ff" fill-opacity="0.45"/>${bubbles}
    <circle cx="120" cy="140" r="65" fill="none" stroke="#fff" stroke-opacity="0.5" stroke-width="4"/>`);
};

// a patting hand seen from the side
const HAND = svg(150, 70, `<g fill="#f2c29b" stroke="#a8714b" stroke-width="3" stroke-linejoin="round">
  <path d="M150 4 L100 8 C75 10 55 18 36 30 L10 44 C2 50 8 62 19 58 L42 48 L25 60 C18 66 27 74 36 68 L60 52 L48 64 C43 71 53 76 60 70 L82 52 C96 56 112 46 150 40 Z"/></g>`);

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
  laundry: async (sharp, img) => {
    const D = 124; // drum window diameter
    const circle = svg(D, D, `<circle cx="${D / 2}" cy="${D / 2}" r="${D / 2}" fill="#fff"/>`);
    const machine = await sharp(WASHER).png().toBuffer();
    return animate(sharp, async (i) => {
      const small = await sharp(img).resize(D, D).png().toBuffer();
      const turned = await sharp(small).rotate((360 / FRAMES) * i, { background: CLEAR }).png().toBuffer();
      const { width, height } = await sharp(turned).metadata();
      const cut = await sharp(turned).extract({ left: Math.floor((width - D) / 2), top: Math.floor((height - D) / 2), width: D, height: D }).png().toBuffer();
      const round = await sharp(cut).composite([{ input: circle, blend: 'dest-in' }]).png().toBuffer();
      return sharp(machine).composite([
        { input: round, left: (SIZE - D) / 2, top: 78 },
        { input: WATER(i), left: 0, top: 0 }
      ]).ensureAlpha().raw().toBuffer();
    });
  },
  quake: (sharp, img) => animate(sharp, async (i) => {
    const small = await sharp(img).resize(SIZE - 30, SIZE - 30).png().toBuffer();
    return place(sharp, small, 15 + Math.sin(i * 2.6) * 14, 15 + Math.cos(i * 3.4) * 14);
  }),
  pat: (sharp, img) => animate(sharp, async (i) => {
    const down = Math.abs(Math.sin((i / FRAMES) * Math.PI * 2)); // 0 = hand up, 1 = touching
    const squash = Math.round(down * 30);
    const body = await sharp(img).resize(170, 150 - squash, { fit: 'fill' }).png().toBuffer();
    return sharp({ create: { width: SIZE, height: SIZE, channels: 4, background: '#17212b' } })
      .composite([{ input: body, left: 35, top: 85 + squash }, { input: HAND, left: 55, top: Math.round(down * 42) }])
      .ensureAlpha().raw().toBuffer();
  }),
  canny: (sharp, img) => sharp(img).flatten().grayscale()
    .convolve({ width: 3, height: 3, kernel: [-1, -1, -1, -1, 8, -1, -1, -1, -1] }).png().toBuffer(),
  pixel: async (sharp, img) => {
    const tiny = await sharp(img).resize(64, 64).png().toBuffer();
    return sharp(tiny).resize(PIXEL_OUT, PIXEL_OUT, { kernel: 'nearest' }).png().toBuffer();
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
