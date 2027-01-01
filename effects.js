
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
    <linearGradient id="ceramic" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="0.35" stop-color="#e8edf0"/>
      <stop offset="0.7" stop-color="#bfc9ce"/>
      <stop offset="1" stop-color="#f9fbfc"/>
    </linearGradient>
    <linearGradient id="inside" x1="0" y1="0" x2="0.8" y2="1">
      <stop offset="0" stop-color="#f9fcff"/>
      <stop offset="0.5" stop-color="#b8cbd4"/>
      <stop offset="1" stop-color="#718d9b"/>
    </linearGradient>
    <linearGradient id="water" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#dffaff"/>
      <stop offset="0.5" stop-color="#63c8e8"/>
      <stop offset="1" stop-color="#167ca8"/>
    </linearGradient>
    <filter id="shadow">
      <feGaussianBlur stdDeviation="5"/>
    </filter>
  </defs>

  <rect width="240" height="240" fill="#080b0e"/>

  <ellipse cx="120" cy="214" rx="91" ry="15"
    fill="#000" opacity=".65" filter="url(#shadow)"/>

  <!-- Cistern -->
  <rect x="67" y="5" width="106" height="54" rx="13"
    fill="url(#ceramic)" stroke="#aab5bb" stroke-width="2"/>
  <path d="M79 14 Q120 4 161 14"
    fill="none" stroke="#fff" stroke-width="4" opacity=".9"/>
  <rect x="108" y="15" width="24" height="5" rx="2.5"
    fill="#aab5bb"/>

  <!-- Raised toilet lid -->
  <path d="M48 75 Q35 25 120 21 Q205 25 192 75
    Q186 96 120 98 Q54 96 48 75Z"
    fill="url(#ceramic)" stroke="#aeb9bf" stroke-width="3"/>
  <path d="M59 70 Q57 36 120 33 Q183 36 181 70"
    fill="none" stroke="#fff" stroke-width="5" opacity=".85"/>

  <!-- Outer ceramic seat -->
  <path d="M23 105 Q18 88 42 83
    Q120 62 198 83 Q222 88 217 105
    L203 166 Q191 205 120 211
    Q49 205 37 166Z"
    fill="url(#ceramic)" stroke="#9eabb2" stroke-width="3"/>

  <!-- Seat inner opening -->
  <path d="M49 108 Q120 84 191 108
    Q198 112 190 144
    Q178 180 120 187
    Q62 180 50 144Z"
    fill="#080b0e" stroke="#c3cdd2" stroke-width="4"/>

  <!-- Inner bowl -->
  <path d="M57 112 Q120 91 183 112
    Q188 140 171 158
    Q149 179 120 181
    Q91 179 69 158
    Q52 140 57 112Z"
    fill="url(#inside)" stroke="#fff" stroke-width="2"/>

  <!-- Water surface -->
  <ellipse cx="120" cy="139" rx="58" ry="25"
    fill="url(#water)" opacity=".9"/>

  <path d="M66 133 Q91 119 120 131 T174 132"
    fill="none" stroke="#fff" stroke-width="3"
    stroke-linecap="round" opacity=".75"/>

  <!-- Ceramic highlights -->
  <path d="M34 111 Q31 155 69 179"
    fill="none" stroke="#fff" stroke-width="5"
    stroke-linecap="round" opacity=".7"/>

  <path d="M206 112 Q209 150 174 178"
    fill="none" stroke="#fff" stroke-width="4"
    opacity=".5"/>

  <!-- Base -->
  <path d="M53 177 Q120 201 187 177
    L177 224 Q120 240 63 224Z"
    fill="url(#ceramic)" stroke="#aeb9bf" stroke-width="3"/>

  <path d="M76 210 Q120 226 164 210"
    fill="none" stroke="#fff" stroke-width="4"
    opacity=".8"/>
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
