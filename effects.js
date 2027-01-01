
// Stage 5: avatar effects.
const { resolveTarget } = require('./resolveTarget');

const SIZE = 240;
const PIXEL_OUT = 512;
const FRAMES = 12;
const FLUSH_FRAMES = 48;
const TW = 240;
const TH = 360;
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

  const bubbles = [
    [85, 168, 7],
    [106, 182, 5],
    [138, 172, 8],
    [155, 160, 4],
    [122, 160, 5]
  ].map(([x, y, r], n) =>
    `<circle cx="${x}" cy="${y + Math.sin((i + n * 2) / 2) * 6}" r="${r}" fill="#fff" fill-opacity="0.75"/>`
  ).join('');

  return svg(SIZE, SIZE, `
    <path d="M61 158 Q90 ${146 + wave} 120 158 T179 158 A62 62 0 0 1 61 158Z"
      fill="#4aa8ff" fill-opacity="0.45"/>
    ${bubbles}
    <circle cx="120" cy="140" r="65" fill="none"
      stroke="#fff" stroke-opacity="0.5" stroke-width="4"/>
  `);
};

const HAND = svg(150, 70, `
  <g fill="#f2c29b" stroke="#a8714b" stroke-width="3" stroke-linejoin="round">
    <path d="M150 4 L100 8 C75 10 55 18 36 30 L10 44 C2 50 8 62 19 58
      L42 48 L25 60 C18 66 27 74 36 68 L60 52 L48 64 C43 71 53 76 60 70
      L82 52 C96 56 112 46 150 40 Z"/>
  </g>
`);

// Animated toilet SVG.
function toiletSvg(t = 0) {
  const ease = (a, b) => {
    const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
    return x * x * (3 - 2 * x);
  };

  const press = ease(0.03, 0.08) - ease(0.12, 0.18);
  const flow = ease(0.08, 0.2) - ease(0.6, 0.75);
  const drain = ease(0.2, 0.55) - ease(0.62, 0.97);
  const spin = 1440 * ease(0.08, 0.75);

  const wr = 45 * (1 - 0.7 * drain);
  const wy = 229 + 13 * drain;

  const swirl = [38, 29, 20, 11].map((r, i) => `
    <circle r="${r}" fill="none" stroke="#fff"
      stroke-width="${3.5 - i * 0.5}"
      stroke-linecap="round"
      stroke-dasharray="${r * 1.7} ${r * 1.45}"
      transform="rotate(${spin * (1 + i * 0.25) + i * 70})"/>
  `).join('');

  const jets = [-46, -18, 18, 46].map((x, i) => `
    <path d="M${120 + x} ${i % 3 ? 193 : 200}
      q${-x * 0.15} 18 ${-x * 0.45} 34"
      fill="none"
      stroke="#e8fbff"
      stroke-width="3"
      stroke-linecap="round"
      stroke-dasharray="9 7"
      stroke-dashoffset="${-t * 640}"/>
  `).join('');

  return svg(TW, TH, `
    <defs>
      <linearGradient id="side" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#b9c0c4"/>
        <stop offset=".22" stop-color="#f4f6f6"/>
        <stop offset=".55" stop-color="#fff"/>
        <stop offset="1" stop-color="#a9b1b6"/>
      </linearGradient>

      <linearGradient id="top" x1="0" y1="0" x2=".6" y2="1">
        <stop offset="0" stop-color="#fff"/>
        <stop offset="1" stop-color="#d5dbde"/>
      </linearGradient>

      <radialGradient id="inside" cx=".5" cy=".7" r=".7">
        <stop offset="0" stop-color="#f3f7f8"/>
        <stop offset=".7" stop-color="#cbd5da"/>
        <stop offset="1" stop-color="#8d9aa2"/>
      </radialGradient>

      <radialGradient id="water">
        <stop offset="0" stop-color="#4f8796"/>
        <stop offset=".65" stop-color="#9fccd6"/>
        <stop offset="1" stop-color="#d4edf1"/>
      </radialGradient>

      <clipPath id="hole">
        <ellipse cx="120" cy="220" rx="62" ry="36"/>
      </clipPath>

      <filter id="blur">
        <feGaussianBlur stdDeviation="5"/>
      </filter>
    </defs>

    <rect width="${TW}" height="${TH}" fill="#080b0e"/>

    <ellipse cx="120" cy="342" rx="72" ry="10"
      fill="#000" filter="url(#blur)"/>

    <!-- Tank and flush button -->
    <rect x="40" y="24" width="160" height="128" rx="14"
      fill="url(#side)"/>

    <rect x="34" y="14" width="172" height="22" rx="9"
      fill="url(#top)" stroke="#b5bdc2"/>

    <ellipse cx="120" cy="20" rx="15" ry="5" fill="#8c969d"/>

    <ellipse cx="120" cy="${17 + press * 3}" rx="13" ry="4.5"
      fill="#e9eef1" stroke="#7d888f"/>

    <!-- Open lid -->
    <path d="M58 172 C48 92 66 47 120 47 S192 92 182 172 Z"
      fill="url(#side)" stroke="#aab3b8" stroke-width="1.5"/>

    <path d="M68 166 C61 100 77 59 120 59 S179 100 172 166 Z"
      fill="url(#top)" stroke="#d3d9dc"/>

    <!-- Bowl body and base -->
    <path d="M28 220 C28 270 62 292 82 299 C88 314 82 328 72 339
      Q120 354 168 339 C158 328 152 314 158 299
      C178 292 212 270 212 220 Z"
      fill="url(#side)" stroke="#a7b0b5"/>

    <path d="M46 257 Q120 304 194 257"
      fill="none" stroke="#fff" stroke-width="3" opacity=".7"/>

    <!-- Hinges -->
    <rect x="76" y="163" width="20" height="13" rx="5"
      fill="#cbd2d6" stroke="#89939a"/>

    <rect x="144" y="163" width="20" height="13" rx="5"
      fill="#cbd2d6" stroke="#89939a"/>

    <!-- Thick toilet seat -->
    <ellipse cx="120" cy="224" rx="94" ry="58" fill="#aab3b9"/>

    <ellipse cx="120" cy="218" rx="94" ry="57"
      fill="url(#top)" stroke="#b4bcc1"/>

    <ellipse cx="120" cy="217" rx="83" ry="49"
      fill="none" stroke="#fff" stroke-width="5"/>

    <ellipse cx="120" cy="220" rx="65" ry="39"
      fill="#c3cbd0"/>

    <ellipse cx="120" cy="220" rx="62" ry="36"
      fill="url(#inside)"/>

    <!-- Animated water and vortex -->
    <g clip-path="url(#hole)">
      <ellipse cx="120" cy="${wy}" rx="${wr}" ry="${wr * 0.42}"
        fill="url(#water)"/>

      <g opacity="${flow}">
        <g transform="translate(120 ${wy}) scale(${wr / 45} ${wr / 90})">
          ${swirl}
        </g>
        ${jets}
      </g>

      <ellipse cx="108" cy="${wy - 4}"
        rx="${wr * 0.25}" ry="${wr * 0.06}"
        fill="#fff" opacity="${0.6 * (1 - flow)}"/>

      <path d="M58 220 A62 36 0 0 1 182 220"
        fill="none" stroke="#5d6b73"
        stroke-width="9" opacity=".35" filter="url(#blur)"/>
    </g>
  `);
}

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

// Separate renderer for 240 x 360 toilet animation.
async function animateFlush(sharp, draw) {
  const frames = [];

  for (let i = 0; i < FLUSH_FRAMES; i++) {
    frames.push(await draw(i));
  }

  return sharp(Buffer.concat(frames), {
    raw: {
      width: TW,
      height: TH * FLUSH_FRAMES,
      channels: 4,
      pageHeight: TH
    }
  })
    .gif({
      loop: 0,
      delay: Array(FLUSH_FRAMES).fill(75)
    })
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
    .composite([
      { input, left: Math.round(left), top: Math.round(top) }
    ])
    .ensureAlpha()
    .raw()
    .toBuffer();

const EFFECTS = {
  laundry: async (sharp, img) => {
    const D = 124;

    const circle = svg(D, D,
      `<circle cx="${D / 2}" cy="${D / 2}" r="${D / 2}" fill="#fff"/>`
    );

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
    const small = await sharp(img)
      .resize(SIZE - 30, SIZE - 30)
      .png()
      .toBuffer();

    return place(
      sharp,
      small,
      15 + Math.sin(i * 2.6) * 14,
      15 + Math.cos(i * 3.4) * 14
    );
  }),

  pat: (sharp, img) => animate(sharp, async (i) => {
    const down = Math.abs(
      Math.sin((i / FRAMES) * Math.PI * 2)
    );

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
    const tiny = await sharp(img)
      .resize(64, 64)
      .png()
      .toBuffer();

    return sharp(tiny)
      .resize(PIXEL_OUT, PIXEL_OUT, { kernel: 'nearest' })
      .png()
      .toBuffer();
  },

  // Animated toilet flush using the supplied SVG design.
  flush: async (sharp, img) => {
    return animateFlush(sharp, async (i) => {
      const t = i / (FLUSH_FRAMES - 1);

      const fall = Math.max(
        0,
        Math.min(1, (t - 0.12) / 0.88)
      );

      const shrink = 1 - Math.pow(fall, 1.4) * 0.84;

      const spin = t * Math.PI * 8;
      const perspective = Math.max(0.025, Math.abs(Math.cos(spin)));

      const width = Math.max(
        2,
        Math.round(112 * shrink * perspective)
      );

      const height = Math.max(
        2,
        Math.round(112 * shrink)
      );

      const avatarFrame = await sharp(img)
        .resize(width, height, { fit: 'fill' })
        .png()
        .toBuffer();

      const left = Math.round((TW - width) / 2);

      const top = Math.round(
        220 + fall * 15 - height / 2
      );

      // Generate a fresh toilet frame for every animation frame.
      const toiletFrame = toiletSvg(t);

      const overlays = [];

      // Avatar gradually falls into the bowl.
      if (t < 0.92) {
        overlays.push({
          input: avatarFrame,
          left,
          top
        });
      }

      return sharp(toiletFrame)
        .composite(overlays)
        .ensureAlpha()
        .raw()
        .toBuffer();
    });
  }
};

async function avatar(ctx, userId) {
  const photos = await ctx.telegram.getUserProfilePhotos(
    userId,
    0,
    1
  );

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
        return ctx.reply(
          'I could not find that user. Reply to their message instead.'
        );
      }

      const user = target || ctx.from;

      if (
        busy ||
        Date.now() - (lastUse.get(ctx.from.id) || 0) < 15000
      ) {
        return ctx.reply(
          'Please wait a few seconds and try again.'
        );
      }

      busy = true;
      lastUse.set(ctx.from.id, Date.now());

      try {
        const sharp = require('sharp');

        sharp.cache(false);
        sharp.concurrency(1);

        const photo = await avatar(ctx, user.id);

        if (!photo) {
          return await ctx.reply(
            'No profile photo to use (or it is hidden).'
          );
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
          await ctx.replyWithPhoto({
            source: result
          });
        }
      } catch (err) {
        console.error(`[effect:${name}]`, err);

        await ctx.reply(
          'Could not make that image.'
        );
      } finally {
        busy = false;
      }
    };
  }

  return out;
}

module.exports = { register };
