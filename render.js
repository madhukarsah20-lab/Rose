(() => {
  'use strict';

  const W = 1080;
  const H = 1920;
  const FPS = 30;
  const DURATION = 15.0;
  const TOTAL_FRAMES = Math.round(DURATION * FPS); // 450

  const params = new URLSearchParams(window.location.search);
  const EXPORT_MODE = params.get('export') === '1';
  if (EXPORT_MODE) document.body.classList.add('export-mode');

  const canvas = document.getElementById('stage');
  const ctx = canvas.getContext('2d', { alpha: false });
  const statusEl = document.getElementById('status');

  // Seeded deterministic PRNG (Mulberry32) so every frame & re-render is 100% consistent
  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Smooth easing functions
  const clamp = (x, a = 0, b = 1) => x < a ? a : (x > b ? b : x);
  const lerp = (a, b, t) => a + (b - a) * t;
  const easeOutCubic = t => 1 - Math.pow(1 - clamp(t), 3);
  const easeInCubic = t => Math.pow(clamp(t), 3);
  const easeInOutCubic = t => {
    t = clamp(t);
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  };
  const easeOutQuint = t => 1 - Math.pow(1 - clamp(t), 5);
  const easeOutBack = (t, s = 1.15) => {
    t = clamp(t) - 1;
    return 1 + t * t * ((s + 1) * t + s);
  };
  const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0));
    return t * t * (3 - 2 * t);
  };

  // Image & asset loader
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Failed to load ' + src));
      img.src = src;
    });
  }

  // Draw a crisp sculpted glowing 3D heart centered at (x, y)
  function traceHeartPath(c, size) {
    const s = size;
    c.beginPath();
    c.moveTo(0, s * 0.34);
    c.bezierCurveTo(s * 0.08, s * 0.24, s * 0.54, -s * 0.04, s * 0.54, -s * 0.32);
    c.bezierCurveTo(s * 0.54, -s * 0.58, s * 0.20, -s * 0.64, 0, -s * 0.32);
    c.bezierCurveTo(-s * 0.20, -s * 0.64, -s * 0.54, -s * 0.58, -s * 0.54, -s * 0.32);
    c.bezierCurveTo(-s * 0.54, -s * 0.04, -s * 0.08, s * 0.24, 0, s * 0.34);
    c.closePath();
  }

  function drawGlowingHeart(c, x, y, size, alpha, opts = {}) {
    if (alpha <= 0.005 || size <= 0.5) return;
    const rot = opts.rot || 0;
    const glow = opts.glow === undefined ? 1.0 : opts.glow;
    const depth = opts.depth === undefined ? 1.0 : opts.depth; // 0.3 = bokeh far, 1 = crisp
    const coreColor = opts.core || '#ff2048';
    const edgeColor = opts.edge || '#780016';

    c.save();
    c.translate(x, y);
    if (rot) c.rotate(rot);

    // Soft additive crimson aura behind heart
    if (glow > 0) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      const rAura = size * (1.25 + 0.55 * (1 - depth));
      const ag = c.createRadialGradient(0, -size * 0.08, size * 0.06, 0, -size * 0.08, rAura);
      ag.addColorStop(0.0, `rgba(255, 55, 90, ${0.42 * alpha * glow})`);
      ag.addColorStop(0.45, `rgba(210, 12, 42, ${0.18 * alpha * glow})`);
      ag.addColorStop(1.0, 'rgba(180, 0, 25, 0)');
      c.fillStyle = ag;
      c.beginPath();
      c.arc(0, -size * 0.08, rAura, 0, Math.PI * 2);
      c.fill();
      c.restore();
    }

    // 3D glossy ruby heart fill
    c.globalAlpha = clamp(alpha);
    traceHeartPath(c, size);
    const hg = c.createRadialGradient(-size * 0.16, -size * 0.30, size * 0.04, 0, -size * 0.06, size * 0.72);
    hg.addColorStop(0.0, depth > 0.65 ? '#ff99ae' : '#ff6b86');
    hg.addColorStop(0.28, coreColor);
    hg.addColorStop(0.78, edgeColor);
    hg.addColorStop(1.0, '#42000b');
    c.fillStyle = hg;
    c.fill();

    // Subtle specular glass highlight on upper-left lobe
    if (depth > 0.5) {
      c.fillStyle = `rgba(255, 225, 235, ${0.48 * depth})`;
      c.beginPath();
      c.ellipse(-size * 0.21, -size * 0.31, size * 0.10, size * 0.058, -0.55, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = `rgba(255, 255, 255, ${0.55 * depth})`;
      c.beginPath();
      c.arc(-size * 0.24, -size * 0.335, size * 0.025, 0, Math.PI * 2);
      c.fill();
    }

    // Soft bright inner rim edge for crispness on black
    c.strokeStyle = `rgba(255, 110, 140, ${0.38 * depth})`;
    c.lineWidth = Math.max(0.8, size * 0.025);
    traceHeartPath(c, size);
    c.stroke();

    c.restore();
  }

  // Draw a crisp 4-point cinematic star sparkle
  function drawSparkle(c, x, y, radius, alpha, tint = 'rgba(255,235,240,', rot = 0) {
    if (alpha <= 0.01 || radius <= 0.4) return;
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.translate(x, y);
    if (rot) c.rotate(rot);

    // Soft halo core
    const g = c.createRadialGradient(0, 0, 0, 0, 0, radius * 1.1);
    g.addColorStop(0.0, tint + (0.95 * alpha).toFixed(3) + ')');
    g.addColorStop(0.28, tint + (0.40 * alpha).toFixed(3) + ')');
    g.addColorStop(1.0, tint + '0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, radius * 1.1, 0, Math.PI * 2);
    c.fill();

    // Sharp delicate 4-point rays
    const rayLen = radius * 1.55;
    const w = Math.max(0.8, radius * 0.13);
    c.fillStyle = tint + (0.92 * alpha).toFixed(3) + ')';
    for (let k = 0; k < 2; k++) {
      c.beginPath();
      c.moveTo(0, -rayLen);
      c.quadraticCurveTo(w * 0.55, -w * 0.55, w, 0);
      c.quadraticCurveTo(w * 0.55, w * 0.55, 0, rayLen);
      c.quadraticCurveTo(-w * 0.55, w * 0.55, -w, 0);
      c.quadraticCurveTo(-w * 0.55, -w * 0.55, 0, -rayLen);
      c.closePath();
      c.fill();
      c.rotate(Math.PI / 2);
    }
    c.restore();
  }

  // Draw glowing romantic cursive text + optional heart onto a canvas
  function drawRomanticTypography(c, text, x, y, fontSize, alpha, opts = {}) {
    if (alpha <= 0.005) return;
    const glowScale = opts.glowScale === undefined ? 1.0 : opts.glowScale;
    const strokeThick = opts.strokeThick === undefined ? 1.9 : opts.strokeThick;
    c.save();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `${fontSize}px "EdwardianLove", cursive`;

    // Multi-layered additive neon crimson bloom for luxury glow without harsh clipping
    c.save();
    c.globalCompositeOperation = 'lighter';

    const passes = [
      { blur: 48 * glowScale, color: `rgba(215, 0, 38, ${0.42 * alpha})`, lw: strokeThick + 5 },
      { blur: 24 * glowScale, color: `rgba(255, 22, 62, ${0.55 * alpha})`, lw: strokeThick + 2 },
      { blur: 10 * glowScale, color: `rgba(255, 70, 105, ${0.50 * alpha})`, lw: strokeThick }
    ];
    for (const p of passes) {
      c.shadowColor = p.color;
      c.shadowBlur = p.blur;
      c.strokeStyle = p.color;
      c.lineWidth = p.lw;
      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.strokeText(text, x, y);
    }
    c.restore();

    // Rich crisp body fill gradient (warm rose-gold top highlight -> vivid ruby -> deep crimson)
    const grad = c.createLinearGradient(x, y - fontSize * 0.45, x, y + fontSize * 0.45);
    grad.addColorStop(0.0, `rgba(255, 205, 218, ${alpha})`);
    grad.addColorStop(0.28, `rgba(255, 72, 100, ${alpha})`);
    grad.addColorStop(0.68, `rgba(235, 16, 48, ${alpha})`);
    grad.addColorStop(1.0, `rgba(175, 0, 30, ${alpha})`);

    c.fillStyle = grad;
    c.strokeStyle = `rgba(255, 45, 78, ${0.85 * alpha})`;
    c.lineWidth = strokeThick;
    c.lineJoin = 'round';
    c.strokeText(text, x, y);
    c.fillText(text, x, y);

    // Whisper-thin luminous inner shimmer pass
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = `rgba(255, 195, 210, ${0.24 * alpha})`;
    c.fillText(text, x, y - 0.8);
    c.restore();

    c.restore();
  }

  // Sample particles tightly on the exact cursive glyph silhouette of Scene 1 ("I Love You" + heart)
  function buildTextParticles() {
    const off = document.createElement('canvas');
    off.width = W; off.height = H;
    const oc = off.getContext('2d');
    oc.clearRect(0, 0, W, H);
    oc.fillStyle = '#fff';
    oc.strokeStyle = '#fff';
    oc.lineJoin = 'round';
    oc.textAlign = 'center';
    oc.textBaseline = 'middle';
    oc.font = '186px "EdwardianLove", cursive';
    oc.lineWidth = 4.2;
    oc.strokeText('I Love You', W / 2, 875);
    oc.fillText('I Love You', W / 2, 875);

    // Include sculpted glowing heart silhouette below the cursive text in Scene 1
    oc.save();
    oc.translate(W / 2, 1068);
    traceHeartPath(oc, 118);
    oc.fill();
    oc.restore();

    const data = oc.getImageData(0, 0, W, H).data;
    const candidates = [];
    for (let y = 740; y < 1140; y += 3) {
      for (let x = 70; x < W - 70; x += 3) {
        const a = data[(y * W + x) * 4 + 3];
        if (a > 120) candidates.push([x, y]);
      }
    }

    const rng = mulberry32(20261228);
    // Shuffle candidates deterministically
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = candidates[i]; candidates[i] = candidates[j]; candidates[j] = tmp;
    }

    const count = Math.min(3600, candidates.length);
    const particles = [];
    const palettes = [
      [255, 42, 76],
      [255, 86, 118],
      [230, 12, 42],
      [255, 165, 185],
      [255, 224, 232],
      [255, 200, 145] // rare warm champagne glint
    ];

    for (let i = 0; i < count; i++) {
      const [tx, ty] = candidates[i];
      const ang = rng() * Math.PI * 2;
      const dist = 140 + rng() * 540;
      const sx = W / 2 + Math.cos(ang) * dist;
      const sy = 945 + Math.sin(ang) * dist * 1.15;
      const pIdx = rng() < 0.06 ? 5 : (rng() < 0.16 ? 4 : Math.floor(rng() * 4));
      const normX = clamp((tx - 110) / (W - 220));
      particles.push({
        tx, ty, sx, sy,
        color: palettes[pIdx],
        size: 1.4 + rng() * 2.4,
        arriveStart: 0.05 + normX * 0.65 + rng() * 0.25,
        arriveDur: 0.85 + rng() * 0.45,
        swirl: (rng() < 0.5 ? -1 : 1) * (40 + rng() * 140),
        twinkleFreq: 4 + rng() * 8,
        twinklePhase: rng() * Math.PI * 2,
        dissolveVx: (rng() - 0.5) * 260 + Math.cos(ang) * 70,
        dissolveVy: -80 - rng() * 260,
        dissolveDelay: rng() * 0.32
      });
    }

    // Dedicated accent sparkles along the text strokes
    const sparkles = [];
    for (let i = 0; i < 24; i++) {
      const [tx, ty] = candidates[Math.floor(rng() * candidates.length)];
      sparkles.push({
        x: tx, y: ty,
        size: 10 + rng() * 16,
        phase: rng() * Math.PI * 2,
        freq: 2.8 + rng() * 3.2,
        tint: rng() < 0.25 ? 'rgba(255,235,205,' : 'rgba(255,220,230,'
      });
    }
    return { particles, sparkles };
  }

  // Build ambient floating hearts for Scene 4 (carefully avoiding the center rose face & text)
  function buildFloatingHearts() {
    const rng = mulberry32(991177);
    const hearts = [];
    const total = 28;
    for (let i = 0; i < total; i++) {
      // Spread left flank, right flank, upper sky, and delicate edges
      const lane = i % 5;
      let baseX;
      if (lane === 0) baseX = 75 + rng() * 195;       // left flank
      else if (lane === 1) baseX = 810 + rng() * 195; // right flank
      else if (lane === 2) baseX = 120 + rng() * 840; // upper halo (high y)
      else if (lane === 3) baseX = 50 + rng() * 150;  // far left accent
      else baseX = 880 + rng() * 150;                 // far right accent

      const depth = 0.35 + rng() * 0.65;
      const size = (lane === 2 ? 18 : 22) + depth * 34 + rng() * 16;
      const startY = lane === 2
        ? (80 + rng() * 360)
        : (280 + rng() * 1120);

      hearts.push({
        baseX,
        startY,
        size,
        depth,
        speed: 48 + rng() * 68,
        swayAmp: 12 + rng() * 26,
        swayFreq: 0.9 + rng() * 1.1,
        phase: rng() * Math.PI * 2,
        rotBase: (rng() - 0.5) * 0.38,
        rotAmp: 0.08 + rng() * 0.14,
        delay: rng() * 0.95,
        lane
      });
    }
    return hearts;
  }

  // Build ambient tiny glowing particles for Scenes 2, 3, and 4
  function buildAmbientDust() {
    const rng = mulberry32(773355);
    const dust = [];
    for (let i = 0; i < 120; i++) {
      const ang = rng() * Math.PI * 2;
      dust.push({
        x: 40 + rng() * (W - 80),
        y: 80 + rng() * (H - 180),
        r: 1.2 + rng() * 3.0,
        vy: 18 + rng() * 44,
        vxAmp: 10 + rng() * 28,
        freq: 0.7 + rng() * 1.4,
        phase: ang,
        gold: rng() < 0.28,
        twinkle: 2.2 + rng() * 4.5,
        baseAlpha: 0.35 + rng() * 0.65
      });
    }
    return dust;
  }

  // Build pollen sparkles rising from the opening rose heart in Scene 3
  function buildBloomSparks() {
    const rng = mulberry32(551234);
    const list = [];
    for (let i = 0; i < 55; i++) {
      list.push({
        angle: -Math.PI * 0.85 + rng() * Math.PI * 0.70,
        dist: 40 + rng() * 360,
        driftX: (rng() - 0.5) * 90,
        size: 1.6 + rng() * 3.2,
        start: 7.0 + rng() * 4.2,
        life: 1.4 + rng() * 1.6,
        gold: rng() < 0.35
      });
    }
    return list;
  }

  async function init() {
    statusEl.textContent = 'loading assets...';
    const [
      meta,
      s1, s2, s3, s4, s5,
      stemImg, leftLeafImg, rightLeafImg, budHeadImg
    ] = await Promise.all([
      fetch('assets/rose_meta.json').then(r => r.json()),
      loadImage('assets/aligned_s1.png'),
      loadImage('assets/aligned_s2.png'),
      loadImage('assets/aligned_s3.png'),
      loadImage('assets/aligned_s4.png'),
      loadImage('assets/aligned_s5.png'),
      loadImage('assets/stem_only.png'),
      loadImage('assets/left_leaf.png'),
      loadImage('assets/right_leaf.png'),
      loadImage('assets/bud_head_only.png'),
      document.fonts.load('186px "EdwardianLove"'),
      document.fonts.ready
    ]);

    const stages = [s1, s2, s3, s4, s5];
    const textFX = buildTextParticles();
    const floatingHearts = buildFloatingHearts();
    const ambientDust = buildAmbientDust();
    const bloomSparks = buildBloomSparks();

    // Offscreen scratch canvas for radial petal-unfolding cross-morphs & bottom text wipe
    const offGlow = document.createElement('canvas');
    offGlow.width = W; offGlow.height = H;
    const og = offGlow.getContext('2d');

    const offHead = document.createElement('canvas');
    offHead.width = 1024; offHead.height = 1024;
    const oh = offHead.getContext('2d');

    // Rose placement transform (1024x1024 asset space -> 1080x1920 vertical frame)
    // Flower sits majestically centered in upper-middle frame, leaving serene black room below for Scene 4 text!
    const ROSE_SIZE = 1030;
    const ROSE_X = (W - ROSE_SIZE) / 2; // 25
    const BASE_ROSE_Y = 295; // Stem base y=1022 -> screen ~1323; leaves ~860..1180; bloom ~320..810

    const rToScreen = (rx, ry, roseY) => ({
      x: ROSE_X + (rx / 1024) * ROSE_SIZE,
      y: roseY + (ry / 1024) * ROSE_SIZE
    });

    // Helper: draw one rose image inside the swaying rose coordinate transform
    function drawRoseImage(img, alpha = 1, extraScale = 1, pivotX = 512, pivotY = 470) {
      if (alpha <= 0.002) return;
      ctx.save();
      ctx.globalAlpha = clamp(alpha);
      if (Math.abs(extraScale - 1) > 0.001) {
        const px = ROSE_X + (pivotX / 1024) * ROSE_SIZE;
        const py = BASE_ROSE_Y + (pivotY / 1024) * ROSE_SIZE;
        ctx.translate(px, py);
        ctx.scale(extraScale, extraScale);
        ctx.translate(-px, -py);
      }
      ctx.drawImage(img, ROSE_X, BASE_ROSE_Y, ROSE_SIZE, ROSE_SIZE);
      ctx.restore();
    }

    // Helper: smooth radial flower-head bloom transition between stage A and stage B
    // Keeps the stem/leaves (y >= 612) 100% locked with ZERO seam while ONLY the flower head blooms outward!
    const offMask = document.createElement('canvas');
    offMask.width = 1024; offMask.height = 1024;
    const om = offMask.getContext('2d');

    function drawBloomMorph(imgA, imgB, uRaw, flowerCenterX = 512, flowerCenterY = 340) {
      const u = easeInOutCubic(uRaw);

      // 1. Draw stage A cleanly at exact 1:1 alignment (zero horizontal clipping line across leaves!)
      drawRoseImage(imgA, 1 - easeInCubic(u) * 0.90, 1.0, flowerCenterX, 535);

      // 2. Smoothly reveal stage B with a pure circular/elliptical radial mask centered on the bloom!
      // Below the bloom, smoothly blend at global opacity u (zero hard horizontal line anywhere!).
      om.clearRect(0, 0, 1024, 1024);
      const rad = 110 + easeOutCubic(u) * 620;
      const g = om.createRadialGradient(flowerCenterX, flowerCenterY, rad * 0.38, flowerCenterX, flowerCenterY, rad);
      g.addColorStop(0.0, 'rgba(255,255,255,1)');
      g.addColorStop(0.62, `rgba(255,255,255,${Math.max(u, smoothstep(0.0, 0.55, u))})`);
      g.addColorStop(1.0, `rgba(255,255,255,${u})`);
      om.fillStyle = g;
      om.fillRect(0, 0, 1024, 1024);

      oh.clearRect(0, 0, 1024, 1024);
      oh.globalCompositeOperation = 'source-over';
      oh.drawImage(imgB, 0, 0);
      oh.globalCompositeOperation = 'destination-in';
      oh.drawImage(offMask, 0, 0);
      oh.globalCompositeOperation = 'source-over';

      ctx.save();
      ctx.globalAlpha = smoothstep(0.0, 0.95, u);
      ctx.drawImage(offHead, ROSE_X, BASE_ROSE_Y, ROSE_SIZE, ROSE_SIZE);
      ctx.restore();
    }

    // Helper: draw real detected water droplet glints shimmering across petals & leaves
    function drawDropletGlints(t, petalAlpha, leafAlpha) {
      for (let i = 0; i < meta.glints.length; i++) {
        const g = meta.glints[i];
        const isPetal = g.kind === 'petal';
        const baseA = isPetal ? petalAlpha : leafAlpha;
        if (baseA <= 0.02) continue;
        // Staggered organic twinkling wave across droplets
        const wave = Math.sin(t * (2.6 + (i % 5) * 0.55) + i * 1.93);
        const pulse = Math.pow(Math.max(0, wave), 5);
        if (pulse < 0.05) continue;
        const sx = ROSE_X + (g.x / 1024) * ROSE_SIZE;
        const sy = BASE_ROSE_Y + (g.y / 1024) * ROSE_SIZE;
        const rad = (isPetal ? 11 : 10) * (0.65 + pulse * 0.95);
        const tint = isPetal ? 'rgba(255,235,242,' : 'rgba(232,255,220,';
        drawSparkle(ctx, sx, sy, rad, pulse * baseA * 0.92, tint, (t * 0.35 + i) * 0.25);
      }
    }

    // MAIN DETERMINISTIC FRAME RENDERER: renders exact state at time t in [0, 15.0]
    function renderFrame(t) {
      t = clamp(t, 0, DURATION);

      // 1. PURE BLACK BACKGROUND (zero wash, zero banding)
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, W, H);

      // ================================================================
      // SCENE 1 (0.0 – 3.25s): Glowing Red Particles Form "I Love You ❤️"
      // ================================================================
      if (t < 3.45) {
        const fadeOut = smoothstep(2.42, 3.30, t);
        const solidIn = smoothstep(1.15, 1.95, t);
        const solidAlpha = solidIn * (1 - fadeOut);

        // Soft dramatic crimson center glow awakening behind the words
        const bgPulse = 0.88 + 0.12 * Math.sin(t * 3.8);
        const bgGlowA = smoothstep(0.05, 1.35, t) * (1 - fadeOut) * 0.40 * bgPulse;
        if (bgGlowA > 0.005) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const bg = ctx.createRadialGradient(W / 2, 920, 30, W / 2, 920, 520);
          bg.addColorStop(0.0, `rgba(220, 12, 48, ${bgGlowA})`);
          bg.addColorStop(0.55, `rgba(120, 0, 22, ${bgGlowA * 0.45})`);
          bg.addColorStop(1.0, 'rgba(0,0,0,0)');
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, W, H);
          ctx.restore();
        }

        // Crisp glowing cursive text + sculpted beating heart
        if (solidAlpha > 0.005) {
          const beat = 1 + 0.055 * Math.pow(Math.max(0, Math.sin((t - 1.3) * 5.2)), 6);
          const breathe = 0.94 + 0.06 * Math.sin(t * 3.4);
          drawRomanticTypography(ctx, 'I Love You', W / 2, 875, 186, solidAlpha * breathe, {
            glowScale: 1.05 + 0.12 * Math.sin(t * 3.4),
            strokeThick: 2.2
          });
        }

        // 3,600 glowing particles swirling into the exact letterforms & dissolving upward
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < textFX.particles.length; i++) {
          const p = textFX.particles[i];
          const uArr = clamp((t - p.arriveStart) / p.arriveDur);
          if (uArr <= 0) continue;

          const e = easeOutQuint(uArr);
          let x = lerp(p.sx, p.tx, e);
          let y = lerp(p.sy, p.ty, e);
          // Graceful curved spiral arc during coalescence
          const arc = Math.sin(e * Math.PI);
          x += -Math.sin(e * 2.1 + p.twinklePhase) * p.swirl * (1 - e);
          y += Math.cos(e * 1.9 + p.twinklePhase) * p.swirl * 0.45 * arc * (1 - e);

          let pa = smoothstep(0.0, 0.25, uArr);

          // Once text solidifies, soften particle intensity over the heart so glossy ruby glass heart shines richly!
          const isHeart = p.ty > 975;
          if (t >= 1.55 && t < 2.42) {
            const tw = 0.55 + 0.45 * Math.sin(t * p.twinkleFreq + p.twinklePhase);
            pa *= (0.48 + 0.52 * tw) * (isHeart ? 0.24 : 0.72);
          }

          // Dissolve into rising glowing red embers handing off cleanly to Scene 2
          if (t >= 2.38) {
            const td = Math.max(0, t - 2.38 - p.dissolveDelay);
            const ed = easeInCubic(clamp(td / 0.88));
            x += p.dissolveVx * ed;
            y += p.dissolveVy * ed;
            pa *= (1 - smoothstep(0.15, 0.98, td / 0.95));
          }

          if (pa <= 0.02) continue;
          const [r, g, b] = p.color;
          const sz = p.size * (1 + (1 - e) * 0.85);
          ctx.fillStyle = `rgba(${r},${g},${b},${(pa * 0.92).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(x, y, sz, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // Draw the sculpted glossy ruby heart ON TOP of softened particles so it stays deep crimson & 3D!
        if (solidAlpha > 0.005) {
          const beat = 1 + 0.055 * Math.pow(Math.max(0, Math.sin((t - 1.3) * 5.2)), 6);
          drawGlowingHeart(ctx, W / 2, 1068, 120 * beat, solidAlpha, { glow: 1.15, depth: 1.0 });
        }

        // Soft twinkling romantic star sparkles dancing on the completed text
        if (t > 1.35 && t < 3.05) {
          const spEnv = smoothstep(1.35, 1.85, t) * (1 - smoothstep(2.35, 2.95, t));
          for (const s of textFX.sparkles) {
            const pulse = Math.pow(Math.max(0, Math.sin(t * s.freq + s.phase)), 4);
            if (pulse < 0.08) continue;
            drawSparkle(ctx, s.x, s.y, s.size * (0.65 + pulse * 0.7), spEnv * pulse, s.tint, t * 0.6);
          }
        }
      }

      // ================================================================
      // SCENES 2, 3, 4 (3.0 – 15.0s): Growing, Blooming & Swaying Rose
      // ================================================================
      if (t >= 2.95) {
        // Gentle upward cinematic camera drift in Scene 4 so bottom message has generous breathing space
        const liftY = -58 * easeInOutCubic(clamp((t - 11.4) / 1.5));

        // Living pendulum breeze sway around the stem root (subtle in Scene 2-3, romantic gentle sway in Scene 4!)
        const swayStrength = smoothstep(11.6, 13.0, t) * 0.028 + smoothstep(6.0, 9.0, t) * 0.006;
        const swayAngle = Math.sin((t - 11.2) * 1.48) * swayStrength;

        const rootScreen = rToScreen(meta.stemBottom.x, meta.stemBottom.y, BASE_ROSE_Y + liftY);

        // --- Soft volumetric crimson rim glow behind the rose (pure black outer frame!) ---
        const bloomGlow = smoothstep(5.8, 7.6, t) * 0.24
          + smoothstep(7.2, 11.8, t) * 0.24
          + (t > 12 ? 0.04 * Math.sin(t * 2.2) : 0);
        if (bloomGlow > 0.005) {
          const fc = rToScreen(512, 315, BASE_ROSE_Y + liftY);
          const haloRad = 320 + smoothstep(7.0, 12.0, t) * 200;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const hg = ctx.createRadialGradient(fc.x, fc.y, 40, fc.x, fc.y, haloRad);
          hg.addColorStop(0.0, `rgba(210, 12, 42, ${bloomGlow})`);
          hg.addColorStop(0.45, `rgba(120, 4, 24, ${bloomGlow * 0.42})`);
          hg.addColorStop(1.0, 'rgba(0,0,0,0)');
          ctx.fillStyle = hg;
          ctx.beginPath();
          ctx.arc(fc.x, fc.y, haloRad, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // --- Far-plane floating bokeh hearts (behind the rose!) in Scene 4 ---
        if (t >= 11.6) {
          for (let i = 0; i < floatingHearts.length; i++) {
            const h = floatingHearts[i];
            if (h.depth >= 0.62) continue;
            const localT = t - 11.7 - h.delay;
            if (localT < 0) continue;
            const hy = h.startY - localT * h.speed * 0.72;
            const hx = h.baseX + Math.sin(localT * h.swayFreq + h.phase) * h.swayAmp;
            const ha = smoothstep(0.0, 0.55, localT) * (1 - smoothstep(100, -100, hy)) * 0.52;
            const hrot = h.rotBase + Math.sin(localT * 1.1 + h.phase) * h.rotAmp;
            drawGlowingHeart(ctx, hx, hy, h.size, ha, { glow: 0.9, depth: h.depth, rot: hrot });
          }
        }

        // --- Tiny rising life-spark from bottom center into stem base (3.0–3.65s) ---
        if (t >= 2.95 && t < 3.85) {
          const us = easeOutCubic(clamp((t - 2.95) / 0.58));
          const fadeS = 1 - smoothstep(3.45, 3.85, t);
          const spY = lerp(H + 10, rootScreen.y, us);
          const spX = lerp(W / 2, rootScreen.x, us);

          // Delicate glowing emerald-to-crimson trail
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const trail = ctx.createLinearGradient(spX, spY, W / 2, Math.min(H, spY + 260));
          trail.addColorStop(0.0, `rgba(145, 255, 110, ${0.85 * fadeS})`);
          trail.addColorStop(0.45, `rgba(70, 210, 65, ${0.38 * fadeS})`);
          trail.addColorStop(1.0, 'rgba(0,0,0,0)');
          ctx.strokeStyle = trail;
          ctx.lineWidth = 4.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(W / 2, Math.min(H, spY + 260));
          ctx.quadraticCurveTo(lerp(W / 2, rootScreen.x, 0.45), spY + 95, spX, spY);
          ctx.stroke();
          ctx.restore();

          drawSparkle(ctx, spX, spY, 22 * fadeS, fadeS, 'rgba(195,255,175,', t * 2);
        }

        // --- MAIN ROSE TRANSFORM GROUP (lift + gentle pendulum breeze sway) ---
        ctx.save();
        ctx.translate(0, liftY);
        ctx.translate(rootScreen.x, rootScreen.y - liftY);
        ctx.rotate(swayAngle);
        ctx.translate(-rootScreen.x, -(rootScreen.y - liftY));

        if (t < 7.0) {
          // ======================================================
          // SCENE 2 (3.3 – 7.0s): Stem rises, Leaves unfurl, Bud appears!
          // ======================================================
          const stemProg = easeOutCubic(clamp((t - 3.30) / 1.95));
          if (stemProg > 0.005) {
            // Soft feathered upward wipe on stem_only.png (y: 1024 -> 515) so the tip grows organically!
            const revealTopY = lerp(1024, 515, stemProg);
            const screenTopY = BASE_ROSE_Y + (revealTopY / 1024) * ROSE_SIZE;
            oh.clearRect(0, 0, 1024, 1024);
            oh.globalCompositeOperation = 'source-over';
            oh.drawImage(stemImg, 0, 0);
            oh.globalCompositeOperation = 'destination-in';
            const sg = oh.createLinearGradient(0, revealTopY, 0, revealTopY + 38);
            sg.addColorStop(0.0, 'rgba(255,255,255,0)');
            sg.addColorStop(1.0, 'rgba(255,255,255,1)');
            oh.fillStyle = sg;
            oh.fillRect(0, 0, 1024, 1024);
            oh.globalCompositeOperation = 'source-over';
            ctx.drawImage(offHead, ROSE_X, BASE_ROSE_Y, ROSE_SIZE, ROSE_SIZE);

            // Soft glowing botanical growing tip sparkle while stem is rising
            if (stemProg < 0.96) {
              const tipFade = Math.sin(clamp(stemProg) * Math.PI);
              const tipX = ROSE_X + (lerp(446, 512, stemProg) / 1024) * ROSE_SIZE;
              drawSparkle(ctx, tipX, screenTopY + 26, 20 * tipFade, tipFade * 0.95, 'rgba(185,255,155,', t * 1.4);
            }
          }

          // Left dewdrop leaf unfurls organically from its exact stem junction pivot!
          const lProg = clamp((t - 4.28) / 1.28);
          if (lProg > 0.005) {
            const ls = easeOutBack(lProg, 0.85);
            const lr = lerp(-0.58, 0, easeOutCubic(lProg));
            const lp = rToScreen(meta.leftLeafPivot.x, meta.leftLeafPivot.y, BASE_ROSE_Y);
            ctx.save();
            ctx.globalAlpha = smoothstep(0.0, 0.25, lProg);
            ctx.translate(lp.x, lp.y);
            ctx.rotate(lr);
            ctx.scale(ls, ls);
            ctx.translate(-lp.x, -lp.y);
            ctx.drawImage(leftLeafImg, ROSE_X, BASE_ROSE_Y, ROSE_SIZE, ROSE_SIZE);
            ctx.restore();
          }

          // Right dewdrop leaf unfurls organically from its exact stem junction pivot!
          const rProg = clamp((t - 4.70) / 1.28);
          if (rProg > 0.005) {
            const rs = easeOutBack(rProg, 0.85);
            const rr = lerp(0.52, 0, easeOutCubic(rProg));
            const rp = rToScreen(meta.rightLeafPivot.x, meta.rightLeafPivot.y, BASE_ROSE_Y);
            ctx.save();
            ctx.globalAlpha = smoothstep(0.0, 0.25, rProg);
            ctx.translate(rp.x, rp.y);
            ctx.rotate(rr);
            ctx.scale(rs, rs);
            ctx.translate(-rp.x, -rp.y);
            ctx.drawImage(rightLeafImg, ROSE_X, BASE_ROSE_Y, ROSE_SIZE, ROSE_SIZE);
            ctx.restore();
          }

          // Tightly closed red rosebud swells organically at the stem top!
          const bProg = clamp((t - 5.18) / 1.62);
          if (bProg > 0.005) {
            const bs = lerp(0.16, 1.0, easeOutBack(bProg, 0.65));
            const br = lerp(-0.14, 0, easeOutCubic(bProg));
            const bp = rToScreen(meta.budPivot.x, meta.budPivot.y, BASE_ROSE_Y);
            ctx.save();
            ctx.globalAlpha = smoothstep(0.0, 0.28, bProg);
            ctx.translate(bp.x, bp.y);
            ctx.rotate(br);
            ctx.scale(bs, bs);
            ctx.translate(-bp.x, -bp.y);
            ctx.drawImage(budHeadImg, ROSE_X, BASE_ROSE_Y, ROSE_SIZE, ROSE_SIZE);
            ctx.restore();

            // Delicate crimson aura flash as bud first pops into existence
            if (bProg < 0.7) {
              const bf = Math.sin((bProg / 0.7) * Math.PI) * 0.55;
              drawSparkle(ctx, bp.x, bp.y - 40, 34 * bf, bf, 'rgba(255,140,165,', t * 0.9);
            }
          }

          // Droplet sparkles begin gently twinkling on leaves as soon as they finish unfurling
          drawDropletGlints(t, smoothstep(6.2, 7.0, t) * 0.45, smoothstep(5.4, 6.4, t) * 0.8);

        } else {
          // ======================================================
          // SCENES 3 & 4 (7.0 – 15.0s): Smooth 5-Stage Realistic Rose Bloom!
          // ======================================================
          if (t < 8.45) {
            drawBloomMorph(stages[0], stages[1], (t - 7.0) / 1.45, 512, 355);
          } else if (t < 9.85) {
            drawBloomMorph(stages[1], stages[2], (t - 8.45) / 1.40, 512, 325);
          } else if (t < 11.00) {
            drawBloomMorph(stages[2], stages[3], (t - 9.85) / 1.15, 512, 305);
          } else if (t < 12.00) {
            drawBloomMorph(stages[3], stages[4], (t - 11.00) / 1.00, 512, 295);
          } else {
            // Fully bloomed user's EXACT uploaded rose with subtle living breath scale!
            const breathe = 1 + 0.008 * Math.sin((t - 12.0) * 1.9);
            drawRoseImage(stages[4], 1.0, breathe, 512, 310);
          }

          // Animated shimmering star glints right on the 30 REAL water droplets!
          const petalGlintA = smoothstep(8.2, 11.6, t) * 0.98;
          drawDropletGlints(t, petalGlintA, 0.92);
        }

        ctx.restore(); // end main rose transform group

        // --- Rising pollen / magic sparkle motes during Blooming (Scene 3) ---
        if (t >= 7.0 && t < 13.8) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          const fc = rToScreen(512, 315, BASE_ROSE_Y + liftY);
          for (const sp of bloomSparks) {
            const lt = t - sp.start;
            if (lt < 0 || lt > sp.life) continue;
            const u = lt / sp.life;
            const dist = lerp(28, sp.dist, easeOutCubic(u));
            const sx = fc.x + Math.cos(sp.angle) * dist + sp.driftX * u;
            const sy = fc.y + Math.sin(sp.angle) * dist * 0.92 - u * 110;
            const sa = Math.sin(u * Math.PI) * 0.85;
            ctx.fillStyle = sp.gold
              ? `rgba(255, 224, 170, ${sa.toFixed(3)})`
              : `rgba(255, 78, 115, ${sa.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(sx, sy, sp.size * (0.6 + 0.5 * (1 - u)), 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }

        // --- Ambient tiny shimmering dust particles drifting upward (Scenes 2–4) ---
        const dustEnv = smoothstep(3.6, 5.2, t);
        if (dustEnv > 0.01) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          for (let i = 0; i < ambientDust.length; i++) {
            const d = ambientDust[i];
            const dy = ((d.y - (t - 3.0) * d.vy) % H + H) % H;
            const dx = d.x + Math.sin(t * d.freq + d.phase) * d.vxAmp;
            const tw = 0.4 + 0.6 * Math.sin(t * d.twinkle + d.phase);
            const a = dustEnv * d.baseAlpha * tw * (t >= 11.5 ? 0.92 : 0.45);
            if (a < 0.04) continue;
            ctx.fillStyle = d.gold
              ? `rgba(255, 226, 175, ${a.toFixed(3)})`
              : `rgba(255, 65, 102, ${a.toFixed(3)})`;
            ctx.beginPath();
            ctx.arc(dx, dy, d.r, 0, Math.PI * 2);
            ctx.fill();
            if (a > 0.65 && d.r > 2.3) {
              drawSparkle(ctx, dx, dy, d.r * 3.8, a * 0.72,
                d.gold ? 'rgba(255,235,195,' : 'rgba(255,140,165,', t * 0.5 + i);
            }
          }
          ctx.restore();
        }

        // --- Mid/Foreground glowing red hearts floating gracefully around the rose (Scene 4!) ---
        if (t >= 11.75) {
          for (let i = 0; i < floatingHearts.length; i++) {
            const h = floatingHearts[i];
            if (h.depth < 0.62) continue;
            const localT = t - 11.8 - h.delay * 0.85;
            if (localT < 0) continue;
            const hy = h.startY - localT * h.speed;
            const hx = h.baseX + Math.sin(localT * h.swayFreq + h.phase) * h.swayAmp;
            const ha = smoothstep(0.0, 0.48, localT) * (1 - smoothstep(140, -60, hy)) * 0.92;
            const hrot = h.rotBase + Math.sin(localT * 1.2 + h.phase) * h.rotAmp;
            drawGlowingHeart(ctx, hx, hy, h.size, ha, { glow: 1.15, depth: h.depth, rot: hrot });
          }
        }
      }

      // ================================================================
      // SCENE 4 (12.0 – 15.0s): Glowing Cursive "I Love You ❤️" Below Rose
      // ================================================================
      if (t >= 11.85) {
        const reveal = clamp((t - 12.0) / 1.45);
        const revealEase = easeInOutCubic(reveal);
        const alpha = smoothstep(11.95, 12.55, t);
        const textY = 1525;
        const textX = W / 2 - 42; // leave sleek balanced space on right for glowing red heart!

        // Soft ambient crimson glow underneath the rose for the text bed (full-circle fade -> exact #000000!)
        const bedA = alpha * 0.26 * (0.9 + 0.1 * Math.sin(t * 3.1));
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const tg = ctx.createRadialGradient(W / 2, textY, 20, W / 2, textY, 390);
        tg.addColorStop(0.0, `rgba(220, 14, 48, ${bedA})`);
        tg.addColorStop(0.50, `rgba(110, 0, 22, ${bedA * 0.38})`);
        tg.addColorStop(1.0, 'rgba(0,0,0,0)');
        ctx.fillStyle = tg;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();

        // Smooth left-to-right luminous cursive write-on reveal
        og.clearRect(0, 0, W, H);
        drawRomanticTypography(og, 'I Love You', textX, textY, 168, 1.0, {
          glowScale: 1.05 + 0.12 * Math.sin(t * 3.2),
          strokeThick: 2.1
        });

        const sweepX = lerp(90, W - 90, revealEase);
        ctx.save();
        ctx.globalAlpha = 1;
        ctx.beginPath();
        ctx.rect(0, textY - 200, sweepX, 400);
        ctx.clip();
        ctx.drawImage(offGlow, 0, 0);
        ctx.restore();

        // Sparkling leading light wand while writing the words!
        if (reveal > 0.02 && reveal < 0.99) {
          const wandFade = Math.sin(reveal * Math.PI);
          const wy = textY + Math.sin(reveal * Math.PI * 5) * 18;
          drawSparkle(ctx, sweepX - 18, wy, 36 * wandFade, wandFade, 'rgba(255,220,232,', t * 1.6);
        }

        // Sculpted glowing pulsing heart right beside "I Love You"
        const hProg = clamp((t - 12.95) / 0.65);
        if (hProg > 0.01) {
          const beat = 1 + 0.075 * Math.pow(Math.max(0, Math.sin((t - 13.0) * 5.2)), 6);
          const hScale = easeOutBack(hProg, 1.4) * beat;
          drawGlowingHeart(ctx, W / 2 + 378, textY + 4, 86 * hScale, smoothstep(0.0, 0.35, hProg), {
            glow: 1.35, depth: 1.0, rot: 0.08
          });
        }

        // Gentle twinkling sparkles resting around the final glowing message
        if (t > 12.9) {
          const sEnv = smoothstep(12.9, 13.5, t);
          const spots = [
            [175, textY - 58, 16, 0.4], [320, textY + 52, 13, 1.6],
            [525, textY - 62, 15, 2.7], [715, textY + 48, 14, 0.9],
            [895, textY - 54, 18, 2.1], [945, textY + 45, 13, 3.8]
          ];
          for (const [sx, sy, sz, ph] of spots) {
            const p = Math.pow(Math.max(0, Math.sin(t * 3.8 + ph)), 4);
            if (p > 0.08) drawSparkle(ctx, sx, sy, sz * (0.7 + p * 0.7), sEnv * p, 'rgba(255,232,240,', t * 0.5 + ph);
          }
        }
      }
    }

    // Export mode: deterministically render all 450 frames & POST each lossless PNG to local capture server
    if (EXPORT_MODE) {
      statusEl.textContent = `exporting 0/${TOTAL_FRAMES}...`;
      for (let i = 0; i < TOTAL_FRAMES; i++) {
        const t = i / FPS;
        renderFrame(t);
        const blob = await new Promise(res => canvas.toBlob(res, 'image/png'));
        let uploaded = false;
        for (let attempt = 0; attempt < 3 && !uploaded; attempt++) {
          try {
            const resp = await fetch(`/frame?idx=${String(i).padStart(4, '0')}`, {
              method: 'POST',
              headers: { 'Content-Type': 'image/png' },
              body: blob
            });
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            uploaded = true;
          } catch (e) {
            if (attempt === 2) throw e;
            await new Promise(r => setTimeout(r, 150));
          }
        }
        if (i % 15 === 0 || i === TOTAL_FRAMES - 1) {
          statusEl.textContent = `exporting ${i + 1}/${TOTAL_FRAMES}...`;
        }
      }
      await fetch('/done', { method: 'POST' });
      statusEl.textContent = 'DONE!';
      return;
    }

    // Interactive preview mode
    const playBtn = document.getElementById('playBtn');
    const restartBtn = document.getElementById('restartBtn');
    const scrub = document.getElementById('scrub');
    const timeLbl = document.getElementById('timeLbl');
    let playing = true;
    let curT = 0;
    let lastTs = performance.now();

    function tick(now) {
      const dt = (now - lastTs) / 1000;
      lastTs = now;
      if (playing) {
        curT += Math.min(dt, 0.1);
        if (curT >= DURATION) curT = 0;
      }
      renderFrame(curT);
      scrub.value = curT.toFixed(2);
      timeLbl.textContent = `${curT.toFixed(1)}s / ${DURATION.toFixed(1)}s`;
      requestAnimationFrame(tick);
    }

    playBtn.onclick = () => {
      playing = !playing;
      playBtn.textContent = playing ? 'Pause' : 'Play';
    };
    restartBtn.onclick = () => { curT = 0; playing = true; playBtn.textContent = 'Pause'; };
    scrub.oninput = () => { curT = parseFloat(scrub.value); renderFrame(curT); };

    window.renderAt = (t) => { playing = false; curT = t; renderFrame(t); };
    requestAnimationFrame(tick);
  }

  init().catch(err => {
    statusEl.textContent = 'ERROR: ' + err.message;
    console.error(err);
    if (EXPORT_MODE) {
      fetch('/error', { method: 'POST', body: err.stack || err.message }).catch(() => {});
    }
  });
})();
