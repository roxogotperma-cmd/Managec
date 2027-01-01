
// Stage 5: avatar effects.
const { resolveTarget } = require('./resolveTarget');

const SIZE = 240;
const PIXEL_OUT = 512;
const FRAMES = 12;
const FLUSH_FRAMES = 30;
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };

let busy = false;
const lastUse = new Map();

const svg = (w, h, body) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`);

const WASHER = svg(SIZE, SIZE, `
  <rect width="${SIZE}" height="${SIZE}" fill="#17212b"/>
  <rect x="25" y="8" width="190" height="224" rx="16" fill="#e8edf2"/>
  <rect x="25" y="8" width="190" height="44" rx="16" fill="#c5ced8"/>
  <circle cx="55" cy="30" r="11" fill="#5b6b7c"/>
  <rect x="53" y="21" width="4" height="10" fill="#fff"/>
  <rect x="120" y="21" width="74" height="18" rx="4" fill="#223"/>
  <circle cx="133" cy="30" r="4" fill="#4d8"/>
  <circle cx="148" cy="30" r="4" fill="#fc4"/>
  <circle cx="120" cy="140" r="78" fill="#9aa7b5"/>
  <circle cx="120" cy="140" r="68" fill="#3a4653"/>
`);

const WATER = (i) => {
  const wave = Math.sin((i / FRAMES) * Math.PI * 2) * 7;
  const bubbles = [[85, 168, 7], [106, 182, 5], [138, 172, 8], [155, 160, 4], [122, 160, 5]]
    .map(([x, y, r], n) =>
      `<circle cx="${x}" cy="${y + Math.sin((i + n * 2) / 2) * 6}" r="${r}" fill="#fff" fill-opacity="0.75"/>`
    ).join('');

  return svg(SIZE, SIZE, `
    <path d="M61 158 Q90 ${146 + wave} 120 158 T179 158 A62 62 0 0 1 61 158Z"
      fill="#4aa8ff" fill-opacity="0.45"/>
    ${bubbles}
    <circle cx="120" cy="140" r="65" fill="none" stroke="#fff" stroke-opacity="0.5" stroke-width="4"/>
  `);
};

const HAND = svg(150, 70, `
  <g fill="#f2c29b" stroke="#a8714b" stroke-width="3" stroke-linejoin="round">
    <path d="M150 4 L100 8 C75 10 55 18 36 30 L10 44 C2 50 8 62 19 58
      L42 48 L25 60 C18 66 27 74 36 68 L60 52 L48 64 C43 71 53 76 60 70
      L82 52 C96 56 112 46 150 40 Z"/>
  </g>
`);

const TOILET = svg(SIZE, SIZE, `
  <rect width="240" height="240" fill="#050505"/>
  <path d="M43 13 Q120 -3 197 13 Q213 18 211 39 L199 105
    Q196 119 181 119 L59 119 Q44 119 41 105 L29 39 Q27 18 43 13Z"
    fill="#f8f8f8" stroke="#d7d7d7" stroke-width="3"/>
  <path d="M58 25 Q120 12 182 25 L190 91 Q190 104 177 105
    L63 105 Q50 104 50 91Z" fill="#fff" stroke="#e5e5e5" stroke-width="3"/>
  <path d="M73 35 Q120 25 167 35 L174 85 Q174 94 164 95
    L76 95 Q66 94 66 85Z" fill="#f4f4f4" stroke="#e8e8e8" stroke-width="3"/>
  <path d="M22 105 Q120 78 218 105 Q232 110 225 130
    Q215 160 190 180 Q166 200 120 202
    Q74 200 50 180 Q25 160 15 130 Q8 110 22 105Z"
    fill="#fff" stroke="#d9d9d9" stroke-width="4"/>
  <path d="M43 119 Q120 99 197 119 Q205 123 198 142
    Q184 177 120 184 Q56 177 42 142 Q35 123 43 119Z"
    fill="#e9e9e9" stroke="#d0d0d0" stroke-width="3"/>
  <path d="M57 130 Q120 114 183 130 Q185 146 168 159
    Q146 176 120 176 Q94 176 72 159 Q55 146 57 130Z"
    fill="#f8f8f8"/>
  <ellipse cx="120" cy="164" rx="28" ry="9" fill="#d6d6d6"/>
  <ellipse cx="120" cy="164" rx="17" ry="5" fill="#bfc3c7"/>
  <path d="M58 177 Q120 196 182 177 L174 226 Q120 239 66 226Z"
    fill="#f4f4f4" stroke="#d8d8d8" stroke-width="3"/>
  <path d="M78 205 Q120 216 162 205 L158 225 Q120 234 82 225Z"
    fill="#e7e7e7"/>
`);

async function animate(sharp, draw) {
  const frames = [];

  for (let i = 0; i < FRAMES; i++) {
    frames.push(await draw(i));
  }

  return sharp(Buffer.concat(frames), {
    raw: {
      width: SIZE,
      height: SIZE * FRAMES,
      channels: 4,
      pageHeight: SIZE
    }
  })
    .gif({ loop: 0, delay: Array(FRAMES).fill(70) })
    .toBuffer();
}

async function animateFlush(sharp, draw) {
  const frames = [];

  for (let i = 0; i < FLUSH_FRAMES; i++) {
    frames.push(await draw(i));
  }

  return sharp(Buffer.concat(frames), {
    raw: {
      width: SIZE,
      height: SIZE * FLUSH_FRAMES,
      channels: 4,
      pageHeight: SIZE
    }
  })
    .gif({ loop: 0, delay: Array(FLUSH_FRAMES).fill(75) })
    .toBuffer();
}

const place = (sharp, input, left, top) =>
  sharp({
    create: {
      width: SIZE,
      height: SIZE,
      channels: 4,
      background: '#17212b'
    }
  })
    .composite([{ input, left: Math.round(left), top: Math.round(top) }])
    .ensureAlpha()
    .raw()
    .toBuffer();

const EFFECTS = {
  laundry: async (sharp, img) => {
    const D = 124;
    const circle = svg(D, D, `<circle cx="${D / 2}" cy="${D / 2}" r="${D / 2}" fill="#fff"/>`);
    const machine = await sharp(WASHER).png().toBuffer();

    return animate(sharp, async (i) => {
      const small = await sharp(img).resize(D, D).png().toBuffer();
      const turned = await sharp(small)
        .rotate((360 / FRAMES) * i, { background: CLEAR })
        .png()
        .toBuffer();

      const { width, height } = await sharp(turned).metadata();

      const cut = await sharp(turned)
        .extract({
          left: Math.max(0, Math.floor((width - D) / 2)),
          top: Math.max(0, Math.floor((height - D) / 2)),
          width: Math.min(D, width),
          height: Math.min(D, height)
        })
        .png()
        .toBuffer();

      const round = await sharp(cut)
        .composite([{ input: circle, blend: 'dest-in' }])
        .png()
        .toBuffer();

      return sharp(machine)
        .composite([
          { input: round, left: (SIZE - D) / 2, top: 78 },
          { input: WATER(i), left: 0, top: 0 }
        ])
        .ensureAlpha()
        .raw()
        .toBuffer();
    });
  },

  quake: (sharp, img) => animate(sharp, async (i) => {
    const small = await sharp(img).resize(SIZE - 30, SIZE - 30).png().toBuffer();

    return place(
      sharp,
      small,
      15 + Math.sin(i * 2.6) * 14,
      15 + Math.cos(i * 3.4) * 14
    );
  }),

  pat: (sharp, img) => animate(sharp, async (i) => {
    const down = Math.abs(Math.sin((i / FRAMES) * Math.PI * 2));
    const squash = Math.round(down * 30);

    const body = await sharp(img)
      .resize(170, 150 - squash, { fit: 'fill' })
      .png()
      .toBuffer();

    return sharp({
      create: {
        width: SIZE,
        height: SIZE,
        channels: 4,
        background: '#17212b'
      }
    })
      .composite([
        { input: body, left: 35, top: 85 + squash },
        { input: HAND, left: 55, top: Math.round(down * 42) }
      ])
      .ensureAlpha()
      .raw()
      .toBuffer();
  }),

  canny: (sharp, img) => sharp(img)
    .flatten()
    .grayscale()
    .convolve({
      width: 3,
      height: 3,
      kernel: [-1, -1, -1, -1, 8, -1, -1, -1, -1]
    })
    .png()
    .toBuffer(),

  pixel: async (sharp, img) => {
    const tiny = await sharp(img).resize(64, 64).png().toBuffer();

    return sharp(tiny)
      .resize(PIXEL_OUT, PIXEL_OUT, { kernel: 'nearest' })
      .png()
      .toBuffer();
  },
  // Beem-style toilet flush animation.
  flush: async (sharp, img) => {
    const toilet = await sharp(TOILET).png().toBuffer();

    return animateFlush(sharp, async (i) => {
      const t = i / (FLUSH_FRAMES - 1);
      const spin = t * Math.PI * 10;

      const fall = Math.min(1, Math.max(0, (t - 0.08) / 0.92));
      const shrink = 1 - Math.pow(fall, 1.15) * 0.78;

      const perspective = Math.max(0.025, Math.abs(Math.cos(spin)));

      const width = Math.max(2, Math.round(112 * shrink * perspective));
      const height = Math.max(2, Math.round(112 * shrink));

      const avatarFrame = await sharp(img)
        .resize(width, height, { fit: 'fill' })
        .png()
        .toBuffer();

      const left = Math.round((SIZE - width) / 2);
      const top = Math.round(104 + fall * 66 - height / 2);

      const overlays = [
        { input: avatarFrame, left, top }
      ];

      if (t > 0.28 && t < 0.94) {
        const ringProgress = (t - 0.28) / 0.66;
        const rx = Math.round(12 + ringProgress * 25);
        const ry = Math.max(2, Math.round(4 + ringProgress * 7));
        const opacity = Math.max(0.08, 0.42 - ringProgress * 0.32);

        const ripple = svg(SIZE, SIZE, `
          <ellipse cx="120" cy="${164 + ringProgress * 3}"
            rx="${rx}" ry="${ry}" fill="none"
            stroke="#aebbc4" stroke-width="2"
            stroke-opacity="${opacity}"/>
        `);

        overlays.push({ input: ripple, left: 0, top: 0 });
      }

      return sharp(toilet)
        .composite(overlays)
        .ensureAlpha()
        .raw()
        .toBuffer();
    });
  }
};

async function avatar(ctx, userId) {
  const photos = await ctx.telegram.getUserProfilePhotos(userId, 0, 1);

  if (!photos.total_count) return null;

  const sizes = photos.photos[0];
  const chosen = sizes[Math.min(1, sizes.length - 1)];

  const link = await ctx.telegram.getFileLink(chosen.file_id);
  const res = await fetch(link.href);

  if (!res.ok) {
    throw new Error(`download failed: ${res.status}`);
  }

  return Buffer.from(await res.arrayBuffer());
}

function register() {
  const out = {};

  for (const [name, effect] of Object.entries(EFFECTS)) {
    out[name] = async (ctx, args) => {
      const { target, error } = await resolveTarget(ctx, args);

      if (error === 'username_not_found') {
        return ctx.reply('I could not find that user. Reply to their message instead.');
      }

      const user = target || ctx.from;

      if (busy || Date.now() - (lastUse.get(ctx.from.id) || 0) < 15000) {
        return ctx.reply('Please wait a few seconds and try again.');
      }

      busy = true;
      lastUse.set(ctx.from.id, Date.now());

      try {
        const sharp = require('sharp');
        sharp.cache(false);
        sharp.concurrency(1);

        const photo = await avatar(ctx, user.id);

        if (!photo) {
          return await ctx.reply('No profile photo to use (or it is hidden).');
        }

        const img = await sharp(photo)
          .resize(SIZE, SIZE, { fit: 'cover' })
          .ensureAlpha()
          .png()
          .toBuffer();

        const result = await effect(sharp, img);

        if (result.subarray(0, 3).toString() === 'GIF') {
          await ctx.replyWithAnimation({
            source: result,
            filename: `${name}.gif`
          });
        } else {
          await ctx.replyWithPhoto({ source: result });
        }
      } catch (err) {
        console.error(`[effect:${name}]`, err);
        await ctx.reply('Could not make that image.');
      } finally {
        busy = false;
      }
    };
  }

  return out;
}

module.exports = { register };
