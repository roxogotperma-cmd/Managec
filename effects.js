
// Stage 5: avatar effects.
const { resolveTarget } = require('./resolveTarget');

const SIZE = 240;
const PIXEL_OUT = 512;
const FRAMES = 12;
const FLUSH_FRAMES = 48;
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
  <defs>
    <linearGradient id="porcelain" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset=".35" stop-color="#edf1f3"/>
      <stop offset=".7" stop-color="#c5cdd2"/>
      <stop offset="1" stop-color="#ffffff"/>
    </linearGradient>

    <linearGradient id="tank" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset=".65" stop-color="#e1e7eb"/>
      <stop offset="1" stop-color="#aebbc3"/>
    </linearGradient>

    <linearGradient id="bowl" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#dce8ed"/>
      <stop offset=".45" stop-color="#8da9b8"/>
      <stop offset="1" stop-color="#263f50"/>
    </linearGradient>

    <linearGradient id="water" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#d9fbff"/>
      <stop offset=".5" stop-color="#53c5e9"/>
      <stop offset="1" stop-color="#08739d"/>
    </linearGradient>

    <filter id="toiletShadow">
      <feGaussianBlur stdDeviation="5"/>
    </filter>
  </defs>

  <rect width="240" height="240" fill="#080b0e"/>

  <!-- Ground shadow -->
  <ellipse cx="120" cy="220" rx="88" ry="12"
    fill="#000" opacity=".65" filter="url(#toiletShadow)"/>

  <!-- Flush tank -->
  <rect x="73" y="8" width="94" height="66" rx="10"
    fill="url(#tank)" stroke="#aab5bd" stroke-width="2.5"/>

  <path d="M82 17 Q120 9 158 17"
    fill="none" stroke="#fff" stroke-width="4" opacity=".9"/>

  <rect x="107" y="15" width="26" height="5" rx="2.5"
    fill="#a4b0b8"/>

  <path d="M78 61 Q120 69 162 61"
    fill="none" stroke="#c0cbd1" stroke-width="2"/>

  <!-- Tank to bowl connector -->
  <path d="M88 69 L152 69 L157 91 L83 91Z"
    fill="url(#porcelain)" stroke="#b7c1c7" stroke-width="2"/>

  <!-- Raised toilet lid -->
  <path d="
    M48 100
    Q33 73 47 42
    Q59 23 120 23
    Q181 23 193 42
    Q207 73 192 100
    Q178 116 120 117
    Q62 116 48 100Z"
    fill="url(#porcelain)"
    stroke="#aeb9c0"
    stroke-width="3"/>

  <path d="M57 91 Q48 49 78 37 Q120 23 162 37 Q192 49 183 91"
    fill="none" stroke="#fff" stroke-width="4" opacity=".9"/>

  <!-- Seat hinges -->
  <rect x="82" y="91" width="18" height="13" rx="5"
    fill="#c4cdd2" stroke="#87949c" stroke-width="1.5"/>

  <rect x="140" y="91" width="18" height="13" rx="5"
    fill="#c4cdd2" stroke="#87949c" stroke-width="1.5"/>

  <!-- Main toilet body -->
  <path d="
    M36 105
    Q29 94 48 89
    Q120 70 192 89
    Q211 94 204 105
    L194 161
    Q187 183 165 190
    L158 222
    Q120 236 82 222
    L75 190
    Q53 183 46 161Z"
    fill="url(#porcelain)"
    stroke="#a8b4bc"
    stroke-width="3"/>

  <!-- Thick oval toilet seat -->
  <path d="
    M25 113
    Q17 96 42 88
    Q120 65 198 88
    Q223 96 215 113
    L202 151
    Q193 178 120 184
    Q47 178 38 151Z"
    fill="url(#porcelain)"
    stroke="#aab6bd"
    stroke-width="3.5"/>

  <!-- Actual seat opening -->
  <path d="
    M55 115
    Q120 91 185 115
    Q193 119 185 143
    Q175 166 120 169
    Q65 166 55 143Z"
    fill="#101b23"
    stroke="#d1dce1"
    stroke-width="3"/>

  <!-- Deep inner ceramic bowl -->
  <path d="
    M65 119
    Q120 100 175 119
    Q184 143 165 158
    Q145 172 120 174
    Q95 172 75 158
    Q56 143 65 119Z"
    fill="url(#bowl)"
    stroke="#dbe5e9"
    stroke-width="2"/>

  <!-- Water inside bowl -->
  <ellipse cx="120" cy="145" rx="43" ry="17"
    fill="url(#water)" opacity=".95"/>

  <path d="M83 143 Q103 133 120 140 Q140 148 158 138"
    fill="none" stroke="#e7fcff"
    stroke-width="2.5" stroke-linecap="round" opacity=".8"/>

  <!-- Front pedestal -->
  <path d="
    M79 177
    Q120 190 161 177
    L153 222
    Q120 234 87 222Z"
    fill="url(#porcelain)"
    stroke="#aab6bd"
    stroke-width="2.5"/>

  <path d="M91 204 Q120 215 149 204"
    fill="none" stroke="#fff" stroke-width="3" opacity=".8"/>

  <!-- Ceramic reflections -->
  <path d="M39 112 Q32 140 54 159"
    fill="none" stroke="#fff" stroke-width="4"
    stroke-linecap="round" opacity=".85"/>

  <path d="M201 111 Q208 138 187 157"
    fill="none" stroke="#fff" stroke-width="3"
    stroke-linecap="round" opacity=".65"/>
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

  // Improved glossy toilet flush animation.
  flush: async (sharp, img) => {
    const toilet = await sharp(TOILET).png().toBuffer();

    return animateFlush(sharp, async (i) => {
      const t = i / (FLUSH_FRAMES - 1);

      const fall = Math.max(0, Math.min(1, (t - 0.12) / 0.88));
      const shrink = 1 - Math.pow(fall, 1.4) * 0.84;

      const spin = t * Math.PI * 8;
      const perspective = Math.max(0.025, Math.abs(Math.cos(spin)));

      const width = Math.max(2, Math.round(112 * shrink * perspective));
      const height = Math.max(2, Math.round(112 * shrink));

      const avatarFrame = await sharp(img)
        .resize(width, height, { fit: 'fill' })
        .png()
        .toBuffer();

      const left = Math.round((SIZE - width) / 2);
      const top = Math.round(125 + fall * 39 - height / 2);

      const rotation = t * 1080;
      const waterOpacity = Math.min(1, t * 2);

      // Rotating water vortex.
      const vortex = svg(SIZE, SIZE, `
        <g transform="translate(120 140)">
          <g transform="rotate(${rotation})">
            <path d="
              M-53 -5
              C-45 -34 10 -48 38 -22
              C62 1 37 37 8 33
              C-18 29 -25 4 -5 -9
              C8 -18 24 -7 17 5
            "
            fill="none"
            stroke="#dffaff"
            stroke-width="5"
            stroke-linecap="round"
            opacity="${waterOpacity * 0.9}"/>

            <path d="
              M-39 7
              C-25 -19 17 -31 34 -8
              C47 13 19 28 4 19
              C-8 12 -3 0 7 -2
            "
            fill="none"
            stroke="#ffffff"
            stroke-width="3"
            opacity="${waterOpacity * 0.8}"/>

            <ellipse cx="0" cy="0" rx="12" ry="5"
              fill="#153e56" opacity="${waterOpacity}"/>
          </g>
        </g>
      `);

      // Expanding water ripples.
      const rippleProgress = Math.max(0, (t - 0.2) / 0.8);

      const ripple = svg(SIZE, SIZE, `
        <g fill="none" stroke="#ffffff"
          stroke-width="2"
          opacity="${0.65 * (1 - rippleProgress * 0.5)}">

          <ellipse cx="120" cy="140"
            rx="${18 + rippleProgress * 38}"
            ry="${6 + rippleProgress * 12}"/>

          <ellipse cx="120" cy="140"
            rx="${12 + rippleProgress * 24}"
            ry="${4 + rippleProgress * 8}"/>
        </g>
      `);

      // Animated water droplets.
      const droplets = svg(SIZE, SIZE, `
        ${Array.from({ length: 9 }, (_, n) => {
          const angle = n * 40 + t * 500;
          const radius = 43 + Math.sin(t * 12 + n) * 7;
          const x = 120 + Math.cos(angle * Math.PI / 180) * radius;
          const y = 140 + Math.sin(angle * Math.PI / 180) * radius * 0.35;
          const opacity = Math.max(0, Math.sin(t * Math.PI * 2 + n) * 0.7);

          return `<circle cx="${x}" cy="${y}"
            r="${2 + opacity * 2}"
            fill="#ffffff"
            opacity="${opacity}"/>`;
        }).join('')}
      `);

      const overlays = [
        { input: vortex, left: 0, top: 0 },
        { input: ripple, left: 0, top: 0 },
        { input: droplets, left: 0, top: 0 }
      ];

      if (t < 0.92) {
        overlays.push({
          input: avatarFrame,
          left,
          top
        });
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
