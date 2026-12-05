/* ==========================================================================
   SNAPMATIC · Classic Retro Online Photo Booth Engine
   - Zero cloud storage · 100% client-side + encrypted WebRTC P2P
   - Cross-browser deterministic film grading + interactive sticker/doodle studio
   ========================================================================== */

(() => {
  'use strict';

  /* ==================== CONSTANTS & CATALOGS ==================== */
  const GALLERY_STORAGE_KEY = 'snapmatic_local_gallery_v1';
  const IDB_NAME = 'snapmatic_local_db_v1';
  const IDB_STORE = 'strips';
  const MAX_GALLERY_ITEMS = 30;
  const PEER_PREFIX = 'snapmatic-v1-';
  const CHUNK_SIZE = 16000;

  const POSE_PROMPTS_SOLO = [
    'big smile',
    'peace sign',
    'candid laugh',
    'serious album cover',
    'look away',
    'chin rest',
    'hand heart',
    'act surprised',
    'cool stare',
    'wink'
  ];

  const POSE_PROMPTS_2P = [
    'peace signs',
    'look at each other',
    'act surprised',
    'serious album cover',
    'make a heart together',
    'funny face',
    'back to back',
    'big laugh',
    'wave to camera',
    'point at your friend'
  ];

  const ICE_SERVERS = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' }
  ];

  const LAYOUTS = {
    strip4: {
      id: 'strip4',
      name: '4-Strip',
      count: 4,
      width: 600,
      height: 1740,
      slots: [
        { x: 40, y: 40, w: 520, h: 360 },
        { x: 40, y: 424, w: 520, h: 360 },
        { x: 40, y: 808, w: 520, h: 360 },
        { x: 40, y: 1192, w: 520, h: 360 }
      ],
      captionArea: { y: 1552, h: 188 }
    },
    strip3: {
      id: 'strip3',
      name: '3-Strip',
      count: 3,
      width: 600,
      height: 1470,
      slots: [
        { x: 40, y: 40, w: 520, h: 390 },
        { x: 40, y: 456, w: 520, h: 390 },
        { x: 40, y: 872, w: 520, h: 390 }
      ],
      captionArea: { y: 1262, h: 208 }
    },
    grid2x2: {
      id: 'grid2x2',
      name: '2×2 Grid',
      count: 4,
      width: 1040,
      height: 1220,
      slots: [
        { x: 40, y: 40, w: 468, h: 468 },
        { x: 532, y: 40, w: 468, h: 468 },
        { x: 40, y: 532, w: 468, h: 468 },
        { x: 532, y: 532, w: 468, h: 468 }
      ],
      captionArea: { y: 1000, h: 220 }
    },
    polaroid: {
      id: 'polaroid',
      name: 'Polaroid',
      count: 1,
      width: 900,
      height: 1120,
      slots: [
        { x: 50, y: 50, w: 800, h: 800 }
      ],
      captionArea: { y: 850, h: 270 }
    }
  };

  const FILTERS = [
    {
      id: 'natural',
      name: 'Natural',
      dot: 'linear-gradient(135deg, #f3e8d8, #c49c6e)',
      css: 'none',
      grade: null
    },
    {
      id: 'bw',
      name: 'Classic B&W',
      dot: 'linear-gradient(135deg, #f0f0f0, #222222)',
      css: 'grayscale(1) contrast(1.16) brightness(1.03)',
      grade(r, g, b) {
        const y = 0.299 * r + 0.587 * g + 0.114 * b;
        const c = (y - 128) * 1.18 + 132;
        return [c, c, c];
      }
    },
    {
      id: 'kodak',
      name: 'Kodak Warm',
      dot: 'linear-gradient(135deg, #f4c17a, #b85d38)',
      css: 'contrast(1.08) saturate(1.18) sepia(0.18) brightness(1.04)',
      grade(r, g, b) {
        const nr = (r - 128) * 1.09 + 138;
        const ng = (g - 128) * 1.07 + 131;
        const nb = (b - 128) * 1.02 + 116;
        return [nr + 10, ng + 3, nb - 8];
      }
    },
    {
      id: 'fuji',
      name: 'Fuji Cool',
      dot: 'linear-gradient(135deg, #88c9be, #395c6b)',
      css: 'contrast(1.06) saturate(1.1) hue-rotate(-8deg) brightness(1.02)',
      grade(r, g, b) {
        const nr = (r - 128) * 1.05 + 123;
        const ng = (g - 128) * 1.08 + 133;
        const nb = (b - 128) * 1.1 + 136;
        return [nr - 5, ng + 5, nb + 7];
      }
    },
    {
      id: 'vintage70',
      name: '70s Vintage',
      dot: 'linear-gradient(135deg, #e2c693, #7a5c44)',
      css: 'sepia(0.34) contrast(0.92) brightness(1.06) saturate(0.88)',
      grade(r, g, b) {
        const sr = r * 0.82 + g * 0.22 + b * 0.06;
        const sg = r * 0.12 + g * 0.82 + b * 0.08;
        const sb = r * 0.08 + g * 0.14 + b * 0.68;
        return [sr * 0.88 + 26, sg * 0.88 + 22, sb * 0.85 + 20];
      }
    },
    {
      id: 'dreamy',
      name: 'Soft Dreamy',
      dot: 'linear-gradient(135deg, #f7d6e0, #c8b6e2)',
      css: 'brightness(1.09) contrast(0.9) saturate(1.08) sepia(0.08)',
      grade(r, g, b) {
        return [
          r * 0.88 + 30,
          g * 0.87 + 25,
          b * 0.90 + 28
        ];
      }
    },
    {
      id: 'y2k',
      name: 'Y2K Flash',
      dot: 'linear-gradient(135deg, #ffffff, #7ab4ff)',
      css: 'contrast(1.22) brightness(1.11) saturate(1.2)',
      grade(r, g, b) {
        const avg = (r + g + b) / 3;
        const sr = avg + (r - avg) * 1.18;
        const sg = avg + (g - avg) * 1.18;
        const sb = avg + (b - avg) * 1.22;
        return [
          (sr - 128) * 1.2 + 140,
          (sg - 128) * 1.2 + 141,
          (sb - 128) * 1.22 + 146
        ];
      }
    },
    {
      id: 'sepia',
      name: 'Sepia',
      dot: 'linear-gradient(135deg, #d8b589, #634427)',
      css: 'sepia(0.88) contrast(1.05) brightness(0.99)',
      grade(r, g, b) {
        const sr = r * 0.393 + g * 0.769 + b * 0.189;
        const sg = r * 0.349 + g * 0.686 + b * 0.168;
        const sb = r * 0.272 + g * 0.534 + b * 0.131;
        return [sr * 1.02, sg * 0.99, sb * 0.93];
      }
    },
    {
      id: 'noir',
      name: 'Noir Contrast',
      dot: 'linear-gradient(135deg, #c9c9c9, #090909)',
      css: 'grayscale(1) contrast(1.48) brightness(0.95)',
      grade(r, g, b) {
        const y = 0.299 * r + 0.587 * g + 0.114 * b;
        const c = (y - 128) * 1.52 + 120;
        return [c, c, c];
      }
    }
  ];

  const FRAME_COLORS = [
    { id: 'cream', name: 'Classic Paper', bg: '#FAF8F2', ink: '#112215', accent: '#E32920', alt: '#E8E3D5', polkaColor: '#E32920', isDark: false },
    { id: 'kyoto', name: 'Kyoto Green', bg: '#288A3C', ink: '#FFFFFF', accent: '#F6EA28', alt: '#1E6E2F', polkaColor: '#F6EA28', isDark: true },
    { id: 'black', name: 'Jet Black', bg: '#151816', ink: '#FAF8F2', accent: '#F6EA28', alt: '#272C28', isDark: true },
    { id: 'burgundy', name: 'Pop Red', bg: '#E32920', ink: '#FFFFFF', accent: '#F6EA28', alt: '#C01E16', isDark: true },
    { id: 'mustard', name: 'Marker Yellow', bg: '#F6EA28', ink: '#112215', accent: '#E32920', alt: '#E2D419', isDark: false },
    { id: 'sage', name: 'Matcha Sage', bg: '#90A38C', ink: '#182419', accent: '#FAF8F2', alt: '#7D9079', isDark: false },
    { id: 'blush', name: 'Sakura Blush', bg: '#F2C9C9', ink: '#3B1B1E', accent: '#E32920', alt: '#E4B1B1', isDark: false },
    { id: 'navy', name: 'Indigo Navy', bg: '#1B2D47', ink: '#FAF8F2', accent: '#F6EA28', alt: '#122036', isDark: true },
    { id: 'kraft', name: 'Kraft Paper', bg: '#C6A57D', ink: '#261B12', accent: '#112215', alt: '#B49168', isDark: false }
  ];

  const FRAME_PATTERNS = [
    { id: 'solid', name: 'Solid Paper' },
    { id: 'polka', name: 'Polka Dots' },
    { id: 'sprockets', name: '35mm Film' },
    { id: 'checker', name: 'Checker' },
    { id: 'stripes', name: 'Retro Stripes' },
    { id: 'curtain', name: 'Zine Trim' }
  ];

  const DOODLE_COLORS = [
    { name: 'Marker Yellow', hex: '#F6EA28' },
    { name: 'Paper White', hex: '#FFFFFF' },
    { name: 'Ink Black', hex: '#112215' },
    { name: 'Pop Red', hex: '#E32920' },
    { name: 'Kyoto Green', hex: '#288A3C' },
    { name: 'Tangerine', hex: '#FF7A29' },
    { name: 'Sky Blue', hex: '#54B6F0' },
    { name: 'Sakura Pink', hex: '#FF8FB1' },
    { name: 'Lavender', hex: '#B692F6' }
  ];

  const CAPTION_FONTS = {
    typewriter: { css: '700 28px "Space Mono", "Courier New", monospace', letterSpacing: 2 },
    serif: { css: 'italic 700 34px "Fraunces", Georgia, serif', letterSpacing: 1 },
    handwritten: { css: '700 44px "Caveat", cursive', letterSpacing: 0 },
    stamp: { css: '700 30px "DM Sans", sans-serif', letterSpacing: 4, uppercase: true }
  };

  /* ==================== VECTOR STICKER PACK ==================== */
  function drawStampBadge(ctx, text, borderColor, bgColor, textColor) {
    ctx.save();
    ctx.font = '700 24px "Space Mono", monospace';
    const w = Math.max(106, ctx.measureText(text).width + 32);
    const h = 46;
    ctx.fillStyle = bgColor;
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 4;
    roundRectPath(ctx, -w / 2, -h / 2, w, h, 8);
    ctx.fill();
    ctx.stroke();

    ctx.lineWidth = 1.5;
    roundRectPath(ctx, -w / 2 + 5, -h / 2 + 5, w - 10, h - 10, 5);
    ctx.stroke();

    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 1);
    ctx.restore();
  }

  const STICKER_PACK = [
    {
      id: 'star',
      label: 'Sparkle',
      preview: '✦',
      w: 100,
      h: 100,
      draw(ctx) {
        ctx.fillStyle = '#F2C14E';
        ctx.strokeStyle = '#3B2810';
        ctx.lineWidth = 4;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const r = i % 2 === 0 ? 44 : 15;
          const a = (i * Math.PI) / 4 - Math.PI / 2;
          const x = Math.cos(a) * r;
          const y = Math.sin(a) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#FFF8D9';
        ctx.beginPath();
        ctx.arc(0, 0, 7, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    {
      id: 'heart',
      label: 'Heart',
      preview: '♥',
      w: 100,
      h: 94,
      draw(ctx) {
        ctx.fillStyle = '#D63826';
        ctx.strokeStyle = '#FFF6EB';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(0, 36);
        ctx.bezierCurveTo(-50, 4, -48, -36, -22, -38);
        ctx.bezierCurveTo(-8, -39, 0, -24, 0, -18);
        ctx.bezierCurveTo(0, -24, 8, -39, 22, -38);
        ctx.bezierCurveTo(48, -36, 50, 4, 0, 36);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    },
    {
      id: 'shades',
      label: 'Shades',
      preview: '🕶',
      w: 136,
      h: 58,
      draw(ctx) {
        ctx.fillStyle = '#191412';
        ctx.strokeStyle = '#E8BE6E';
        ctx.lineWidth = 4;
        roundRectPath(ctx, -60, -20, 50, 38, 12);
        ctx.fill();
        ctx.stroke();
        roundRectPath(ctx, 10, -20, 50, 38, 12);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-10, -8);
        ctx.quadraticCurveTo(0, -16, 10, -8);
        ctx.stroke();
        // Glint lines
        ctx.strokeStyle = 'rgba(255,255,255,0.65)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-48, -8);
        ctx.lineTo(-34, 8);
        ctx.moveTo(22, -8);
        ctx.lineTo(36, 8);
        ctx.stroke();
      }
    },
    {
      id: 'camera',
      label: 'Camera',
      preview: '📷',
      w: 116,
      h: 90,
      draw(ctx) {
        ctx.fillStyle = '#2B211C';
        ctx.strokeStyle = '#F5EFE3';
        ctx.lineWidth = 4;
        roundRectPath(ctx, -50, -26, 100, 62, 12);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#D4A44E';
        roundRectPath(ctx, -20, -38, 40, 14, 5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#120E0C';
        ctx.beginPath();
        ctx.arc(0, 5, 22, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#5CA8C9';
        ctx.beginPath();
        ctx.arc(0, 5, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FF5247';
        ctx.beginPath();
        ctx.arc(33, -12, 5, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    {
      id: 'bolt',
      label: 'Bolt',
      preview: '⚡',
      w: 84,
      h: 112,
      draw(ctx) {
        ctx.fillStyle = '#F7C948';
        ctx.strokeStyle = '#261C17';
        ctx.lineWidth = 5;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(8, -48);
        ctx.lineTo(-30, 6);
        ctx.lineTo(-2, 6);
        ctx.lineTo(-14, 48);
        ctx.lineTo(30, -8);
        ctx.lineTo(2, -8);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    },
    {
      id: 'daisy',
      label: 'Daisy',
      preview: '✿',
      w: 102,
      h: 102,
      draw(ctx) {
        ctx.fillStyle = '#FFFDF7';
        ctx.strokeStyle = '#3B2C22';
        ctx.lineWidth = 3;
        for (let i = 0; i < 8; i++) {
          ctx.save();
          ctx.rotate((i * Math.PI) / 4);
          ctx.beginPath();
          ctx.ellipse(0, -24, 12, 20, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
        ctx.fillStyle = '#F2B538';
        ctx.beginPath();
        ctx.arc(0, 0, 15, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    },
    {
      id: 'tape',
      label: 'Tape',
      preview: '▬',
      w: 146,
      h: 48,
      draw(ctx) {
        ctx.fillStyle = 'rgba(235, 220, 184, 0.84)';
        ctx.strokeStyle = 'rgba(130, 108, 76, 0.55)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-66, -18);
        ctx.lineTo(66, -18);
        ctx.lineTo(60, -9);
        ctx.lineTo(67, 0);
        ctx.lineTo(61, 9);
        ctx.lineTo(66, 18);
        ctx.lineTo(-66, 18);
        ctx.lineTo(-60, 9);
        ctx.lineTo(-67, 0);
        ctx.lineTo(-61, -9);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    },
    {
      id: 'peace',
      label: 'Peace',
      preview: '☮',
      w: 98,
      h: 98,
      draw(ctx) {
        ctx.fillStyle = '#7AD1B8';
        ctx.strokeStyle = '#1F1814';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(0, 0, 40, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, -40);
        ctx.lineTo(0, 40);
        ctx.moveTo(0, 0);
        ctx.lineTo(-28, 28);
        ctx.moveTo(0, 0);
        ctx.lineTo(28, 28);
        ctx.stroke();
      }
    },
    {
      id: 'cassette',
      label: 'Tape 80s',
      preview: '📼',
      w: 126,
      h: 82,
      draw(ctx) {
        ctx.fillStyle = '#E87A48';
        ctx.strokeStyle = '#221915';
        ctx.lineWidth = 4;
        roundRectPath(ctx, -56, -34, 112, 68, 9);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#FAF3E6';
        roundRectPath(ctx, -46, -24, 92, 34, 4);
        ctx.fill();
        ctx.fillStyle = '#221915';
        ctx.beginPath();
        ctx.arc(-22, -7, 10, 0, Math.PI * 2);
        ctx.arc(22, -7, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FAF3E6';
        ctx.beginPath();
        ctx.arc(-22, -7, 4, 0, Math.PI * 2);
        ctx.arc(22, -7, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#221915';
        roundRectPath(ctx, -32, 16, 64, 12, 3);
        ctx.fill();
      }
    },
    {
      id: 'kiss',
      label: 'Kiss',
      preview: '💋',
      w: 112,
      h: 74,
      draw(ctx) {
        ctx.fillStyle = '#C92A37';
        ctx.strokeStyle = '#FFF5EE';
        ctx.lineWidth = 3;
        // Upper lip
        ctx.beginPath();
        ctx.moveTo(-44, 0);
        ctx.quadraticCurveTo(-20, -28, 0, -10);
        ctx.quadraticCurveTo(20, -28, 44, 0);
        ctx.quadraticCurveTo(0, -4, -44, 0);
        ctx.fill();
        ctx.stroke();
        // Lower lip
        ctx.beginPath();
        ctx.moveTo(-40, 3);
        ctx.quadraticCurveTo(0, 38, 40, 3);
        ctx.quadraticCurveTo(0, 9, -40, 3);
        ctx.fill();
        ctx.stroke();
      }
    },
    {
      id: 'stamp-smile',
      label: 'SMILE!',
      badge: 'SMILE!',
      w: 132,
      h: 54,
      draw(ctx) { drawStampBadge(ctx, 'SMILE!', '#D63826', '#FFF8EC', '#D63826'); }
    },
    {
      id: 'stamp-xoxo',
      label: 'XOXO',
      badge: 'XOXO',
      w: 116,
      h: 54,
      draw(ctx) { drawStampBadge(ctx, 'XOXO', '#F7EFE4', '#7A2029', '#F7EFE4'); }
    },
    {
      id: 'stamp-flash',
      label: 'FLASH!',
      badge: 'FLASH!',
      w: 132,
      h: 54,
      draw(ctx) { drawStampBadge(ctx, 'FLASH!', '#221915', '#F2C14E', '#221915'); }
    },
    {
      id: 'stamp-bff',
      label: 'BFF ♥',
      badge: 'BFF ♥',
      w: 124,
      h: 54,
      draw(ctx) { drawStampBadge(ctx, 'BFF ♥', '#F5EFE3', '#1C2A40', '#E8BE6E'); }
    },
    {
      id: 'stamp-live',
      label: 'GOOD VIBES',
      badge: 'GOOD VIBES',
      w: 168,
      h: 54,
      draw(ctx) { drawStampBadge(ctx, 'GOOD VIBES', '#F6EA28', '#288A3C', '#F6EA28'); }
    },
    {
      id: 'stamp-78',
      label: '☞ SNAP!',
      badge: '☞ SNAP!',
      w: 144,
      h: 54,
      draw(ctx) { drawStampBadge(ctx, '☞ SNAP!', '#112215', '#F6EA28', '#112215'); }
    }
  ];

  /* ==================== PROCEDURAL WEB AUDIO SFX ==================== */
  const SoundFX = {
    ctx: null,
    getContext() {
      if (!state.soundEnabled) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    },
    unlock() {
      this.getContext();
    },
    playBeep(isFinal = false) {
      const ctx = this.getContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isFinal ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(isFinal ? 880 : 587.33, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(isFinal ? 0.16 : 0.11, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + (isFinal ? 0.24 : 0.14));
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + (isFinal ? 0.26 : 0.16));
    },
    playShutter() {
      const ctx = this.getContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      // 1) Mechanical curtain noise snap
      const bufferLen = Math.floor(ctx.sampleRate * 0.075);
      const buffer = ctx.createBuffer(1, bufferLen, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferLen; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferLen * 0.28));
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1900, now);
      filter.Q.setValueAtTime(1.1, now);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.32, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(now);

      // 2) Mirror thump
      const osc = ctx.createOscillator();
      const oGain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(170, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.065);
      oGain.gain.setValueAtTime(0.24, now);
      oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.connect(oGain);
      oGain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.075);

      // 3) Secondary return click
      const click = ctx.createOscillator();
      const cGain = ctx.createGain();
      click.type = 'square';
      click.frequency.setValueAtTime(1150, now + 0.062);
      cGain.gain.setValueAtTime(0.05, now + 0.062);
      cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
      click.connect(cGain);
      cGain.connect(ctx.destination);
      click.start(now + 0.062);
      click.stop(now + 0.09);
    },
    playPrint() {
      const ctx = this.getContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const dur = 1.65;

      // Soft mechanical motor hum
      const motor = ctx.createOscillator();
      const mGain = ctx.createGain();
      motor.type = 'sawtooth';
      motor.frequency.setValueAtTime(86, now);
      const mFilter = ctx.createBiquadFilter();
      mFilter.type = 'lowpass';
      mFilter.frequency.setValueAtTime(240, now);
      mGain.gain.setValueAtTime(0.001, now);
      mGain.gain.linearRampToValueAtTime(0.045, now + 0.14);
      mGain.gain.setValueAtTime(0.045, now + dur - 0.25);
      mGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      motor.connect(mFilter);
      mFilter.connect(mGain);
      mGain.connect(ctx.destination);
      motor.start(now);
      motor.stop(now + dur + 0.02);

      // Paper glide filtered noise
      const bufferLen = Math.floor(ctx.sampleRate * dur);
      const buffer = ctx.createBuffer(1, bufferLen, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferLen; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const slide = ctx.createBufferSource();
      slide.buffer = buffer;
      const sFilter = ctx.createBiquadFilter();
      sFilter.type = 'bandpass';
      sFilter.frequency.setValueAtTime(950, now);
      const sGain = ctx.createGain();
      sGain.gain.setValueAtTime(0.001, now);
      sGain.gain.linearRampToValueAtTime(0.032, now + 0.15);
      sGain.gain.setValueAtTime(0.028, now + dur - 0.2);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      slide.connect(sFilter);
      sFilter.connect(sGain);
      sGain.connect(ctx.destination);
      slide.start(now);
    }
  };

  /* ==================== APPLICATION STATE ==================== */
  const state = {
    view: 'booth', // 'booth' | 'studio'
    mode: 'solo', // 'solo' | 'together'
    splitStyle: 'side', // 'side' | 'stack' | 'alternate'
    layout: 'strip4', // 'strip4' | 'strip3' | 'grid2x2' | 'polaroid'
    timerMode: 'auto3', // 'auto3' | 'auto5' | 'manual'
    filterId: 'kodak',
    filterStrength: 100,
    exposure: 0, // -35 to +45
    posePromptsEnabled: false,

    // Camera & Audio
    soundEnabled: true,
    mirror: true,
    facingMode: 'user',
    localStream: null,
    remoteStream: null,
    placeholderStream: null,
    cameraReady: false,
    micEnabled: false,
    micStream: null,

    // Capture State
    slots: [null, null, null, null], // { id, local: HTMLCanvasElement, remote: HTMLCanvasElement|null, mode }
    isCapturing: false,
    captureAbort: false,
    retakeSlotIndex: null,
    uploadTargetSlotIndex: null,
    selectedSlotBarIndex: null,
    userChoseSplit: false,

    // Studio Styling
    frameColorId: 'cream',
    framePatternId: 'solid',
    caption: "snapmatic '26",
    captionFont: 'typewriter',
    showDateStamp: true,
    showGrain: true,
    showVignette: true,
    showLightLeaks: false,

    // Stickers & Doodles
    stickers: [],
    selectedStickerId: null,
    doodleMode: false,
    doodleColor: '#F6EA28',
    brushSize: 8,
    doodles: [],
    activeStroke: null,

    // Canvas caches & interaction
    baseStripCanvas: null,
    baseDirty: true,
    grainTile: null,
    filteredCache: new Map(),
    dragOp: null,
    activePointers: new Map(),
    pinchOp: null,

    // Print reveal & flipbook modal
    printTimeoutId: null,
    flipbook: {
      open: false,
      frames: [],
      photoRect: null,
      speedMs: 500,
      rafId: null,
      startTime: 0,
      recording: false,
      videoBlob: null,
      videoExt: 'webm'
    },

    // Gallery (IndexedDB full-res PNGs)
    gallery: [],
    lightboxItemId: null,

    // P2P Together Engine State
    p2p: {
      connected: false,
      method: null, // 'peerjs' | 'manual'
      roomCode: null,
      isHost: false,
      partnerPeerId: null,
      lastRoomCode: null,
      lastWasHost: false,
      droppedRoom: false,
      peer: null,
      dataConn: null,
      mediaCall: null,
      voiceCall: null,
      manualPc: null,
      manualDc: null,
      manualSilentTrack: null,
      incomingFrames: new Map()
    }
  };

  /* ==================== DOM REFERENCES ==================== */
  const dom = {};
  const IDS = [
    'statusLamp', 'modeSoloBtn', 'modeTogetherBtn', 'privacyBadge', 'privacyBadgeText',
    'soundToggleBtn', 'soundIconOn', 'soundIconOff', 'galleryOpenBtn', 'galleryCount',
    'boothView', 'boothStatusLed', 'boothStatusText', 'shotCounterDisplay',
    'togetherRoomPill', 'togetherRoomPillText', 'viewfinderWrap', 'splitViewfinder',
    'localPane', 'localVideo', 'localPaneBadge', 'remotePane', 'remoteVideo', 'remotePaneBadge',
    'waitingFriendOverlay', 'waitingOpenInviteBtn', 'livePaperStrip', 'liveStripCaption',
    'mobileSlotActionBar', 'slotBarLabel', 'slotBarRetakeBtn', 'slotBarReplaceBtn', 'slotBarCloseBtn',
    'activeLayoutLabel', 'activeTimerLabel', 'activeFilterLabel', 'activeSplitLabel', 'dockTogetherQuickBtn',
    'cameraFallback', 'fallbackMessage', 'retryCameraBtn', 'fallbackUploadBtn',
    'countdownOverlay', 'countdownNumber', 'countdownSub', 'flashOverlay',
    'retakeBanner', 'retakeBannerText', 'cancelRetakeBtn', 'micToggleBtn', 'remoteVoiceAudio', 'flipCamBtn', 'mirrorToggleBtn',
    'filmSlotsContainer', 'clearRollBtn', 'developStripBtn', 'developBtnText',
    'shutterBtn', 'shutterLabel', 'shutterHint', 'uploadPhotosBtn', 'photoFileInput', 'slotFileInput',
    'togetherControls', 'splitStyleGroup', 'openTogetherModalBtn', 'togetherModalBtnLabel',
    'layoutSelector', 'timerSelector', 'posePromptToggle', 'posePromptState',
    'boothFilterList', 'boothExposureSlider', 'boothExposureValue',
    'studioView', 'backToBoothBtn', 'newSessionBtn', 'syncStyleBtn',
    'exportPopoverBtn', 'exportPopover', 'downloadPngBtn', 'exportFlipbookBtn', 'exportPrintSheetBtn',
    'shareStripBtn', 'shareStripLabel', 'saveGalleryBtn',
    'stripCanvas', 'canvasHint', 'studioLayoutSelector', 'studioTogetherSplitWrap', 'studioSplitSelector',
    'frameColorSwatches', 'framePatternList', 'captionInput', 'captionFontSelector',
    'dateStampToggle', 'grainToggle', 'vignetteToggle', 'lightLeakToggle',
    'studioFilterList', 'filterStrengthSlider', 'filterStrengthValue',
    'studioExposureSlider', 'studioExposureValue',
    'stickerGrid', 'customStampInput', 'addCustomStampBtn',
    'selectedStickerBar', 'stickerBringFrontBtn', 'stickerDuplicateBtn', 'stickerDeleteBtn', 'clearStickersBtn',
    'doodleActiveToggle', 'doodleColorSwatches', 'brushSizeSlider', 'brushSizeValue',
    'doodleUndoBtn', 'doodleClearBtn',
    'printRevealOverlay', 'printRevealImg',
    'togetherModal', 'closeTogetherModalBtn', 'peerConnectedView', 'connectedRoomLabel',
    'connectedMethodLabel', 'disconnectPeerBtn', 'reconnectBanner', 'reconnectBannerText', 'reconnectPeerBtn',
    'peerSetupView', 'peerJsUnavailableNotice',
    'createRoomBtn', 'hostRoomBox', 'roomQrWrap', 'roomQrCanvas', 'hostRoomCodeDisplay', 'copyRoomCodeBtn',
    'copyInviteLinkBtn', 'nativeShareLinkBtn', 'hostWaitingStatus',
    'joinCodeInput', 'joinRoomBtn', 'joinStatusMsg',
    'manualHostBtn', 'manualOfferSection', 'manualOfferOutput', 'copyManualOfferBtn',
    'manualAnswerInput', 'manualApplyAnswerBtn', 'manualGuestOfferInput',
    'manualCreateAnswerBtn', 'manualAnswerSection', 'manualAnswerOutput',
    'copyManualAnswerBtn', 'manualStatusMsg',
    'galleryBackdrop', 'galleryDrawer', 'closeGalleryBtn', 'clearGalleryBtn', 'galleryGrid', 'galleryEmpty',
    'galleryLightbox', 'lightboxCloseBtn', 'lightboxImg', 'lightboxMeta',
    'lightboxDownloadBtn', 'lightboxShareBtn', 'lightboxDeleteBtn',
    'flipbookModal', 'closeFlipbookModalBtn', 'flipbookPreviewCanvas', 'flipbookSpeedSelector',
    'flipbookSaveGifBtn', 'flipbookSaveVideoBtn', 'flipbookVideoReadyBtn', 'flipbookStatus',
    'toastContainer'
  ];

  /* ==================== UTILITY HELPERS ==================== */
  function clampByte(v) {
    return v < 0 ? 0 : v > 255 ? 255 : v;
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function uid() {
    return Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }

  function generateRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 6; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  }

  function formatRetroDate(d = new Date()) {
    const yy = String(d.getFullYear()).slice(-2);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `'${yy} ${mm} ${dd}`;
  }

  function showToast(msg, duration = 2600) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    dom.toastContainer.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s';
      setTimeout(() => el.remove(), 260);
    }, duration);
  }

  async function copyText(text, successMsg = 'Copied to clipboard!') {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        showToast(successMsg);
        return true;
      }
    } catch (_) {
      // Fall through to legacy textarea copy
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(successMsg);
      return true;
    } catch (_) {
      showToast('Could not copy automatically — please select and copy.');
      return false;
    } finally {
      ta.remove();
    }
  }

  function getLayoutConfig(layoutId = state.layout) {
    return LAYOUTS[layoutId] || LAYOUTS.strip4;
  }

  function getFilterConfig(filterId = state.filterId) {
    return FILTERS.find((f) => f.id === filterId) || FILTERS[0];
  }

  function getFrameColorConfig(colorId = state.frameColorId) {
    return FRAME_COLORS.find((c) => c.id === colorId) || FRAME_COLORS[0];
  }

  function drawImageCover(ctx, source, dx, dy, dw, dh) {
    const sw = source.videoWidth || source.naturalWidth || source.width;
    const sh = source.videoHeight || source.naturalHeight || source.height;
    if (!sw || !sh) return;

    const srcRatio = sw / sh;
    const dstRatio = dw / dh;
    let sx = 0;
    let sy = 0;
    let sWidth = sw;
    let sHeight = sh;

    if (srcRatio > dstRatio) {
      sWidth = sh * dstRatio;
      sx = (sw - sWidth) / 2;
    } else {
      sHeight = sw / dstRatio;
      sy = (sh - sHeight) / 2;
    }

    ctx.drawImage(source, sx, sy, sWidth, sHeight, dx, dy, dw, dh);
  }

  /* ==================== CAMERA & UPLOAD ENGINE ==================== */
  function stopCameraTracks() {
    if (state.localStream) {
      state.localStream.getTracks().forEach((t) => t.stop());
      state.localStream = null;
    }
  }

  async function startCamera(facing = state.facingMode) {
    stopCameraTracks();
    state.facingMode = facing;
    state.mirror = facing === 'user';
    updateMirrorUI();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showCameraFallback(
        window.isSecureContext
          ? 'Your browser does not support live camera capture. You can still upload photos!'
          : 'Live camera requires HTTPS (or localhost). Use Upload Photos now, or open over HTTPS on your phone.'
      );
      return false;
    }

    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 1280 },
            height: { ideal: 960 }
          },
          audio: false
        });
      } catch (err) {
        if (err && (err.name === 'OverconstrainedError' || err.name === 'ConstraintNotSatisfiedError')) {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } else {
          throw err;
        }
      }

      state.localStream = stream;
      state.cameraReady = true;
      dom.localVideo.srcObject = stream;
      await dom.localVideo.play().catch(() => {});
      dom.cameraFallback.classList.add('is-hidden');
      setBoothStatus(state.p2p.connected ? 'LINKED · P2P' : 'READY', state.p2p.connected ? 'ready' : 'ready');

      // Update live outgoing WebRTC video track if already in a Together session
      replaceOutgoingVideoTrack(stream);
      return true;
    } catch (err) {
      state.cameraReady = false;
      let msg = 'Allow camera permission to shoot live, or upload photos from your device.';
      if (err && err.name === 'NotAllowedError') {
        msg = 'Camera permission was blocked. Enable camera in browser settings or use Upload Photos.';
      } else if (err && err.name === 'NotFoundError') {
        msg = 'No camera detected on this device. You can still upload photos to build a strip!';
      } else if (!window.isSecureContext) {
        msg = 'Phones require HTTPS for camera access. Upload photos now or open via HTTPS.';
      }
      showCameraFallback(msg);
      return false;
    }
  }

  function showCameraFallback(message) {
    dom.fallbackMessage.textContent = message;
    dom.cameraFallback.classList.remove('is-hidden');
    setBoothStatus('UPLOAD MODE', 'amber');
  }

  function getOutgoingStream() {
    if (state.localStream) return state.localStream;
    if (!state.placeholderStream) {
      const c = document.createElement('canvas');
      c.width = 480;
      c.height = 360;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#1E6E2F';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.fillStyle = '#F6EA28';
      ctx.font = '700 22px "Space Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('SNAPMATIC PARTNER', c.width / 2, c.height / 2 - 12);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '500 16px sans-serif';
      ctx.fillText('Camera Off / Upload Mode', c.width / 2, c.height / 2 + 18);
      state.placeholderStream = c.captureStream ? c.captureStream(4) : null;
    }
    return state.placeholderStream;
  }

  function replaceOutgoingVideoTrack(newStream) {
    const newTrack = newStream && newStream.getVideoTracks()[0];
    if (!newTrack) return;

    // PeerJS MediaConnection
    if (state.p2p.mediaCall && state.p2p.mediaCall.peerConnection) {
      const senders = state.p2p.mediaCall.peerConnection.getSenders();
      const videoSender = senders.find((s) => s.track && s.track.kind === 'video');
      if (videoSender) videoSender.replaceTrack(newTrack).catch(() => {});
    }
    // Manual RTCPeerConnection
    if (state.p2p.manualPc) {
      const senders = state.p2p.manualPc.getSenders();
      const videoSender = senders.find((s) => s.track && s.track.kind === 'video');
      if (videoSender) videoSender.replaceTrack(newTrack).catch(() => {});
    }
  }

  function captureVideoFrameToCanvas(videoEl, mirrored = false) {
    const vw = videoEl.videoWidth;
    const vh = videoEl.videoHeight;
    if (!vw || !vh) return null;

    const maxSide = 1080;
    const scale = Math.min(1, maxSide / Math.max(vw, vh));
    const w = Math.round(vw * scale);
    const h = Math.round(vh * scale);

    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (mirrored) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(videoEl, 0, 0, w, h);
    return c;
  }

  function makeFallbackCanvas(label = 'NO CAMERA') {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 480;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#241B17';
    ctx.fillRect(0, 0, 640, 480);
    ctx.fillStyle = '#D4A44E';
    ctx.font = '700 28px "Space Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(label, 320, 248);
    return c;
  }

  function loadImageFileToCanvas(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const maxSide = 1280;
          const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
          const w = Math.max(1, Math.round(img.naturalWidth * scale));
          const h = Math.max(1, Math.round(img.naturalHeight * scale));
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          c.getContext('2d').drawImage(img, 0, 0, w, h);
          URL.revokeObjectURL(url);
          resolve(c);
        } catch (e) {
          URL.revokeObjectURL(url);
          reject(e);
        }
      };
      img.onerror = (err) => {
        URL.revokeObjectURL(url);
        reject(err);
      };
      img.src = url;
    });
  }

  function loadDataUrlToCanvas(dataUrl) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        c.getContext('2d').drawImage(img, 0, 0);
        resolve(c);
      };
      img.onerror = reject;
      img.src = dataUrl;
    });
  }

  async function handleFilesUploaded(fileList, specificSlot = null) {
    if (!fileList || !fileList.length) return;
    SoundFX.unlock();
    const layoutCfg = getLayoutConfig();
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (!files.length) {
      showToast('Please select valid image files.');
      return;
    }

    let cursor = specificSlot !== null ? specificSlot : state.slots.findIndex((s, i) => i < layoutCfg.count && !s);
    if (cursor === -1) cursor = 0;

    let added = 0;
    for (const file of files) {
      if (cursor >= layoutCfg.count) break;
      try {
        const localCanvas = await loadImageFileToCanvas(file);
        const existing = state.slots[cursor];
        const remoteCanvas =
          state.mode === 'together'
            ? (existing && existing.remote) || captureVideoFrameToCanvas(dom.remoteVideo, false)
            : null;
        state.slots[cursor] = {
          id: uid(),
          local: localCanvas,
          remote: remoteCanvas,
          mode: state.mode
        };
        // If connected in Together mode, share uploaded frame to partner too
        if (state.p2p.connected) {
          sendFrameToPartner(cursor, localCanvas);
        }
        added++;
        cursor++;
        if (specificSlot !== null) break;
      } catch (_) {
        showToast('Could not read one of the selected images.');
      }
    }

    if (added > 0) {
      SoundFX.playShutter();
      invalidateCanvasCache();
      renderFilmTray();
      showToast(added === 1 ? 'Photo added to film roll!' : `${added} photos added to film roll!`);
      if (state.retakeSlotIndex !== null) {
        clearRetakeMode();
      }
    }
  }

  /* ==================== CAPTURE & BURST LOOP ==================== */
  function triggerFlash() {
    dom.flashOverlay.classList.remove('is-flashing');
    void dom.flashOverlay.offsetWidth;
    dom.flashOverlay.classList.add('is-flashing');
  }

  function setBoothStatus(text, style = 'ready') {
    dom.boothStatusText.textContent = String(text).toLowerCase();
    dom.boothStatusLed.classList.remove('is-ready', 'is-busy', 'is-amber');
    if (style === 'busy') dom.boothStatusLed.classList.add('is-busy');
    else if (style === 'amber') dom.boothStatusLed.classList.add('is-amber');
    else dom.boothStatusLed.classList.add('is-ready');
  }

  function getFilledCount(layoutId = state.layout) {
    const count = getLayoutConfig(layoutId).count;
    let filled = 0;
    for (let i = 0; i < count; i++) {
      if (state.slots[i]) filled++;
    }
    return filled;
  }

  function updateShutterCopy() {
    const cfg = getLayoutConfig();
    const filled = getFilledCount();
    const remaining = Math.max(0, cfg.count - filled);

    if (state.isCapturing) {
      dom.shutterBtn.classList.add('is-capturing');
      dom.shutterLabel.textContent = 'stop';
      dom.shutterHint.textContent = 'tap to stop';
      return;
    }

    dom.shutterBtn.classList.remove('is-capturing');

    if (state.retakeSlotIndex !== null) {
      dom.shutterLabel.textContent = `retake #${state.retakeSlotIndex + 1}`;
      dom.shutterHint.textContent = '';
      return;
    }

    if (state.timerMode === 'manual') {
      dom.shutterLabel.textContent = filled >= cfg.count ? 'reshoot' : `snap #${filled + 1}`;
      dom.shutterHint.textContent = '';
    } else {
      dom.shutterLabel.textContent = filled > 0 && remaining > 0 ? 'finish roll' : filled >= cfg.count ? 'reshoot' : 'start burst';
      dom.shutterHint.textContent = '';
    }
  }

  function clearRetakeMode() {
    state.retakeSlotIndex = null;
    dom.retakeBanner.classList.add('is-hidden');
    renderFilmTray();
    updateShutterCopy();
  }

  function enterRetakeMode(slotIndex) {
    if (state.isCapturing) return;
    state.retakeSlotIndex = slotIndex;
    dom.retakeBannerText.textContent = `Retaking Frame #${slotIndex + 1}`;
    dom.retakeBanner.classList.remove('is-hidden');
    if (state.view === 'studio') {
      switchView('booth');
    }
    renderFilmTray();
    updateShutterCopy();
    showToast(`Ready to retake Frame #${slotIndex + 1}`);
  }

  function abortCapture() {
    state.captureAbort = true;
    state.isCapturing = false;
    dom.countdownOverlay.classList.add('is-hidden');
    setBoothStatus(state.p2p.connected ? 'LINKED · P2P' : 'READY', 'ready');
    updateShutterCopy();
  }

  async function runCountdown(seconds, frameLabel) {
    dom.countdownOverlay.classList.remove('is-hidden');
    dom.countdownSub.textContent = String(frameLabel).toLowerCase();

    for (let s = seconds; s >= 1; s--) {
      if (state.captureAbort) return false;
      dom.countdownNumber.textContent = String(s);
      // Retrigger pop animation
      dom.countdownNumber.style.animation = 'none';
      void dom.countdownNumber.offsetWidth;
      dom.countdownNumber.style.animation = '';
      SoundFX.playBeep(s === 1);
      await sleep(1000);
    }

    if (state.captureAbort) return false;
    dom.countdownOverlay.classList.add('is-hidden');
    return true;
  }

  function snapSlotNow(slotIndex) {
    triggerFlash();
    SoundFX.playShutter();

    const localCanvas = captureVideoFrameToCanvas(dom.localVideo, state.mirror) || makeFallbackCanvas('YOU');
    let remoteCanvas = null;

    if (state.mode === 'together') {
      remoteCanvas =
        captureVideoFrameToCanvas(dom.remoteVideo, false) ||
        (state.slots[slotIndex] && state.slots[slotIndex].remote) ||
        makeFallbackCanvas('PARTNER');
    }

    state.slots[slotIndex] = {
      id: uid(),
      local: localCanvas,
      remote: remoteCanvas,
      mode: state.mode
    };

    invalidateCanvasCache();
    renderFilmTray();

    // Send crisp full-res local snapshot to partner over P2P DataChannel
    if (state.mode === 'together' && state.p2p.connected) {
      sendFrameToPartner(slotIndex, localCanvas);
    }
  }

  function pickShuffledPoses(count) {
    const pool = (state.mode === 'together' ? POSE_PROMPTS_2P : POSE_PROMPTS_SOLO).slice();
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, count);
  }

  async function executeCaptureSequence({ fromRemote = false, timerMode = state.timerMode, retakeSlot = state.retakeSlotIndex, poses = null } = {}) {
    if (state.isCapturing) {
      if (!fromRemote) abortCapture();
      return;
    }

    SoundFX.unlock();

    if (!state.cameraReady && state.mode === 'solo') {
      showToast('enable your camera or tap upload to add photos');
      return;
    }

    const layoutCfg = getLayoutConfig();
    const activePoses = poses || (state.posePromptsEnabled ? pickShuffledPoses(layoutCfg.count) : null);

    // Broadcast trigger to partner if we initiated it
    if (!fromRemote && state.mode === 'together' && state.p2p.connected) {
      sendPeerMessage({
        type: 'capture_trigger',
        timerMode,
        layout: state.layout,
        splitStyle: state.splitStyle,
        retakeSlot,
        poses: activePoses
      });
    }

    // If all slots full and not retaking, start a fresh roll
    if (retakeSlot === null && getFilledCount() >= layoutCfg.count) {
      state.slots = [null, null, null, null];
      invalidateCanvasCache();
      renderFilmTray();
    }

    state.isCapturing = true;
    state.captureAbort = false;
    setBoothStatus('shooting', 'busy');
    updateShutterCopy();

    try {
      const countdownSecs = timerMode === 'auto5' ? 5 : timerMode === 'auto3' ? 3 : 0;

      // Case 1: Retake single slot
      if (retakeSlot !== null) {
        if (countdownSecs > 0) {
          const poseCue = activePoses && activePoses[0] ? ` · ${activePoses[0]}` : '';
          const ok = await runCountdown(countdownSecs, `retaking #${retakeSlot + 1}${poseCue}`);
          if (!ok) return;
        }
        snapSlotNow(retakeSlot);
        clearRetakeMode();
        return;
      }

      // Case 2: Manual mode (1 shot per press)
      if (timerMode === 'manual') {
        const nextIdx = state.slots.findIndex((s, i) => i < layoutCfg.count && !s);
        if (nextIdx !== -1) {
          snapSlotNow(nextIdx);
          if (getFilledCount() >= layoutCfg.count) {
            showToast('roll complete — tap edit & print');
          } else if (activePoses && activePoses[nextIdx + 1]) {
            showToast(`next pose: ${activePoses[nextIdx + 1]}`);
          }
        }
        return;
      }

      // Case 3: Auto-burst through remaining empty slots
      for (let i = 0; i < layoutCfg.count; i++) {
        if (state.captureAbort) return;
        if (state.slots[i]) continue;

        const poseCue = activePoses && activePoses[i] ? ` · ${activePoses[i]}` : '';
        const ok = await runCountdown(countdownSecs, `frame ${i + 1} of ${layoutCfg.count}${poseCue}`);
        if (!ok || state.captureAbort) return;

        snapSlotNow(i);

        if (i < layoutCfg.count - 1) {
          await sleep(650);
        }
      }

      if (!state.captureAbort && getFilledCount() >= layoutCfg.count) {
        await sleep(500);
        openPrintRevealAndStudio();
      }
    } finally {
      state.isCapturing = false;
      state.captureAbort = false;
      dom.countdownOverlay.classList.add('is-hidden');
      setBoothStatus(
        state.p2p.connected ? 'linked · p2p' : state.cameraReady ? 'ready' : 'upload mode',
        state.cameraReady || state.p2p.connected ? 'ready' : 'amber'
      );
      updateShutterCopy();
    }
  }

  /* ==================== FILM ROLL TRAY UI ==================== */
  function buildSlotThumbnailDataUrl(slot) {
    const thumb = document.createElement('canvas');
    thumb.width = 240;
    thumb.height = 180;
    const ctx = thumb.getContext('2d');
    drawRawSlotComposition(ctx, slot, 0, 0, thumb.width, thumb.height, 0);
    return thumb.toDataURL('image/jpeg', 0.72);
  }

  function openSlotActionBar(slotIndex) {
    if (!state.slots[slotIndex]) return;
    if (state.selectedSlotBarIndex === slotIndex) {
      closeSlotActionBar();
      return;
    }
    state.selectedSlotBarIndex = slotIndex;
    if (dom.slotBarLabel) dom.slotBarLabel.textContent = `frame #${slotIndex + 1}`;
    if (dom.mobileSlotActionBar) dom.mobileSlotActionBar.classList.remove('is-hidden');
    renderFilmTray();
  }

  function closeSlotActionBar() {
    if (state.selectedSlotBarIndex === null) return;
    state.selectedSlotBarIndex = null;
    if (dom.mobileSlotActionBar) dom.mobileSlotActionBar.classList.add('is-hidden');
    renderFilmTray();
  }

  function renderFilmTray() {
    const cfg = getLayoutConfig();
    const filled = getFilledCount();

    if (state.selectedSlotBarIndex !== null && !state.slots[state.selectedSlotBarIndex]) {
      state.selectedSlotBarIndex = null;
      if (dom.mobileSlotActionBar) dom.mobileSlotActionBar.classList.add('is-hidden');
    }

    dom.shotCounterDisplay.textContent = `${filled} / ${cfg.count}`;
    dom.filmSlotsContainer.setAttribute('data-count', String(cfg.count));
    if (dom.livePaperStrip) {
      dom.livePaperStrip.setAttribute('data-layout', state.layout);
    }
    dom.filmSlotsContainer.innerHTML = '';

    const activeCssFilter = getLiveCssFilter();

    for (let i = 0; i < cfg.count; i++) {
      const slot = state.slots[i];
      const cell = document.createElement('div');
      cell.className = 'film-slot';
      if (slot) cell.classList.add('is-filled');
      if (state.retakeSlotIndex === i) cell.classList.add('is-retaking');
      if (state.selectedSlotBarIndex === i) cell.classList.add('is-selected-slot');

      const num = document.createElement('span');
      num.className = 'film-slot-num';
      num.textContent = String(i + 1).padStart(2, '0');
      cell.appendChild(num);

      if (slot) {
        const img = document.createElement('img');
        img.src = buildSlotThumbnailDataUrl(slot);
        img.alt = `Captured frame ${i + 1}`;
        img.style.filter = activeCssFilter;
        cell.appendChild(img);

        // Tap filled slot body to toggle clean 1-line action bar (especially on phones)
        cell.style.cursor = 'pointer';
        cell.addEventListener('click', () => openSlotActionBar(i));

        const actions = document.createElement('div');
        actions.className = 'slot-overlay-actions';

        const retakeBtn = document.createElement('button');
        retakeBtn.type = 'button';
        retakeBtn.className = 'slot-act-btn';
        retakeBtn.textContent = 'retake';
        retakeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          closeSlotActionBar();
          enterRetakeMode(i);
        });

        const upBtn = document.createElement('button');
        upBtn.type = 'button';
        upBtn.className = 'slot-act-btn';
        upBtn.textContent = 'file';
        upBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          closeSlotActionBar();
          state.uploadTargetSlotIndex = i;
          dom.slotFileInput.click();
        });

        actions.append(retakeBtn, upBtn);
        cell.appendChild(actions);
      } else {
        const ph = document.createElement('span');
        ph.className = 'film-slot-placeholder';
        ph.textContent = '+';
        cell.appendChild(ph);
        cell.style.cursor = 'pointer';
        cell.title = 'Click to upload a photo into this frame';
        cell.addEventListener('click', () => {
          state.uploadTargetSlotIndex = i;
          dom.slotFileInput.click();
        });
      }

      dom.filmSlotsContainer.appendChild(cell);
    }

    const readyToDevelop = filled >= cfg.count;
    dom.developStripBtn.disabled = !readyToDevelop;
    dom.developBtnText.textContent = readyToDevelop ? '☞ edit & print' : `${filled} / ${cfg.count} shots`;
    updateShutterCopy();
  }

  /* ==================== NON-DESTRUCTIVE STRIP RENDERING ENGINE ==================== */
  function invalidateCanvasCache() {
    state.baseDirty = true;
    state.filteredCache.clear();
  }

  function getGrainTile() {
    if (state.grainTile) return state.grainTile;
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 160;
    const ctx = c.getContext('2d');
    const imgData = ctx.createImageData(c.width, c.height);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = Math.random() > 0.5 ? 255 : 0;
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
      d[i + 3] = Math.floor(Math.random() * 24);
    }
    ctx.putImageData(imgData, 0, 0);
    state.grainTile = c;
    return c;
  }

  function drawRawSlotComposition(ctx, slot, x, y, w, h, slotIndex) {
    if (!slot) {
      ctx.fillStyle = '#221915';
      ctx.fillRect(x, y, w, h);
      return;
    }

    const isTogetherFrame = Boolean(slot.remote) && (slot.mode === 'together' || state.mode === 'together');
    if (!isTogetherFrame) {
      drawImageCover(ctx, slot.local, x, y, w, h);
      return;
    }

    // In 1-shot Polaroid, alternating would hide one person — use side-by-side automatically
    const effectiveSplit = state.splitStyle === 'alternate' && getLayoutConfig().count === 1 ? 'side' : state.splitStyle;

    if (effectiveSplit === 'side') {
      const halfW = Math.floor(w / 2);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, halfW, h);
      ctx.clip();
      drawImageCover(ctx, slot.local, x, y, halfW, h);
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.rect(x + halfW, y, w - halfW, h);
      ctx.clip();
      drawImageCover(ctx, slot.remote, x + halfW, y, w - halfW, h);
      ctx.restore();

      // Subtle analog seam line
      ctx.fillStyle = 'rgba(20, 14, 11, 0.35)';
      ctx.fillRect(x + halfW - 1, y, 2, h);
    } else if (effectiveSplit === 'stack') {
      const halfH = Math.floor(h / 2);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, halfH);
      ctx.clip();
      drawImageCover(ctx, slot.local, x, y, w, halfH);
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y + halfH, w, h - halfH);
      ctx.clip();
      drawImageCover(ctx, slot.remote, x, y + halfH, w, h - halfH);
      ctx.restore();

      ctx.fillStyle = 'rgba(20, 14, 11, 0.35)';
      ctx.fillRect(x, y + halfH - 1, w, 2);
    } else {
      // Alternating frames
      const src = slotIndex % 2 === 0 ? slot.local : slot.remote;
      drawImageCover(ctx, src, x, y, w, h);
    }
  }

  function getLiveCssFilter() {
    const base = getFilterConfig().css;
    if (state.exposure === 0) return base;
    const bright = `brightness(${(1 + state.exposure / 100).toFixed(2)})`;
    return base === 'none' ? bright : `${base} ${bright}`;
  }

  function getFilteredSlotCanvas(slot, slotIndex, w, h) {
    const cacheKey = `${slot.id}_${slotIndex}_${state.splitStyle}_${state.filterId}_${state.filterStrength}_${state.exposure}_${w}x${h}`;
    if (state.filteredCache.has(cacheKey)) {
      return state.filteredCache.get(cacheKey);
    }

    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    drawRawSlotComposition(ctx, slot, 0, 0, w, h, slotIndex);

    const filterCfg = getFilterConfig();
    const strength = state.filterStrength / 100;
    const expMult = 1 + state.exposure / 100;
    const needsGrade = (filterCfg.grade && strength > 0) || state.exposure !== 0;

    if (needsGrade) {
      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;
      const gradeFn = filterCfg.grade;
      for (let i = 0; i < data.length; i += 4) {
        let r = data[i];
        let g = data[i + 1];
        let b = data[i + 2];

        if (state.exposure !== 0) {
          r = clampByte(r * expMult + (state.exposure > 0 ? state.exposure * 0.22 : 0));
          g = clampByte(g * expMult + (state.exposure > 0 ? state.exposure * 0.22 : 0));
          b = clampByte(b * expMult + (state.exposure > 0 ? state.exposure * 0.2 : 0));
        }

        if (gradeFn && strength > 0) {
          const [nr, ng, nb] = gradeFn(r, g, b);
          r = clampByte(r + (nr - r) * strength);
          g = clampByte(g + (ng - g) * strength);
          b = clampByte(b + (nb - b) * strength);
        }

        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
      }
      ctx.putImageData(imgData, 0, 0);
    }

    if (state.filteredCache.size > 18) {
      state.filteredCache.clear();
    }
    state.filteredCache.set(cacheKey, c);
    return c;
  }

  function drawLightLeakOnRect(ctx, x, y, w, h, seedIdx) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.globalCompositeOperation = 'screen';

    // Alternate organic edge flares per frame so it looks like real 35mm film
    const fromLeft = seedIdx % 2 === 0;
    const gx = fromLeft ? x + w * 0.06 : x + w * 0.94;
    const gy = y + h * (0.28 + ((seedIdx * 0.23) % 0.45));
    const rad = Math.max(w, h) * 0.72;

    const flare = ctx.createRadialGradient(gx, gy, 0, gx, gy, rad);
    flare.addColorStop(0, 'rgba(255, 112, 42, 0.52)');
    flare.addColorStop(0.32, 'rgba(246, 176, 48, 0.28)');
    flare.addColorStop(0.68, 'rgba(227, 41, 32, 0.1)');
    flare.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = flare;
    ctx.fillRect(x, y, w, h);

    // Secondary soft warm edge streak
    const edgeGrad = ctx.createLinearGradient(fromLeft ? x : x + w, y, fromLeft ? x + w * 0.36 : x + w * 0.64, y);
    edgeGrad.addColorStop(0, 'rgba(255, 92, 36, 0.34)');
    edgeGrad.addColorStop(1, 'rgba(255, 92, 36, 0)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }

  function drawFramePattern(ctx, cfg, colorCfg) {
    const W = cfg.width;
    const H = cfg.height;
    const p = state.framePatternId;

    ctx.fillStyle = colorCfg.bg;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    if (p === 'checker') {
      const tile = 26;
      ctx.fillStyle = colorCfg.alt;
      for (let y = 0; y < H; y += tile) {
        for (let x = 0; x < W; x += tile) {
          if (((x / tile) + (y / tile)) % 2 === 0) {
            ctx.fillRect(x, y, tile, tile);
          }
        }
      }
    } else if (p === 'polka') {
      ctx.fillStyle = colorCfg.polkaColor || colorCfg.alt;
      const step = 36;
      for (let y = 14; y < H; y += step) {
        const offset = (Math.floor(y / step) % 2) * (step / 2);
        for (let x = 14 + offset; x < W; x += step) {
          ctx.beginPath();
          ctx.arc(x, y, 7, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (p === 'stripes') {
      ctx.strokeStyle = colorCfg.alt;
      ctx.lineWidth = 14;
      for (let i = -H; i < W + H; i += 34) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + H, H);
        ctx.stroke();
      }
    } else if (p === 'sprockets') {
      // Classic 35mm film perforations along outer margins
      ctx.fillStyle = colorCfg.isDark ? 'rgba(245, 239, 227, 0.85)' : 'rgba(28, 20, 16, 0.85)';
      const holeW = 14;
      const holeH = 22;
      const stepY = 44;
      for (let y = 22; y < H - 30; y += stepY) {
        roundRectPath(ctx, 11, y, holeW, holeH, 4);
        ctx.fill();
        roundRectPath(ctx, W - 11 - holeW, y, holeW, holeH, 4);
        ctx.fill();
      }
      // Micro frame numbers on side
      ctx.fillStyle = colorCfg.accent;
      ctx.font = '700 11px "Space Mono", monospace';
      ctx.textAlign = 'center';
      cfg.slots.forEach((slot, idx) => {
        ctx.save();
        ctx.translate(W - 18, slot.y + slot.h / 2);
        ctx.rotate(Math.PI / 2);
        ctx.fillText(`35MM · 0${idx + 1}A`, 0, 0);
        ctx.restore();
      });
    } else if (p === 'curtain') {
      // Double vintage brass frame & corner ornaments
      ctx.strokeStyle = colorCfg.accent;
      ctx.lineWidth = 4;
      ctx.strokeRect(14, 14, W - 28, H - 28);
      ctx.lineWidth = 1.5;
      ctx.strokeRect(22, 22, W - 44, H - 44);
      ctx.fillStyle = colorCfg.accent;
      const corners = [
        [24, 24],
        [W - 24, 24],
        [24, H - 24],
        [W - 24, H - 24]
      ];
      corners.forEach(([cx, cy]) => {
        ctx.beginPath();
        ctx.arc(cx, cy, 5, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // Subtle tactile paper texture across the strip
    const pattern = ctx.createPattern(getGrainTile(), 'repeat');
    if (pattern) {
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  }

  function rebuildBaseStripCanvas() {
    const cfg = getLayoutConfig();
    const colorCfg = getFrameColorConfig();

    if (!state.baseStripCanvas) {
      state.baseStripCanvas = document.createElement('canvas');
    }
    const base = state.baseStripCanvas;
    base.width = cfg.width;
    base.height = cfg.height;
    const ctx = base.getContext('2d');

    // 1) Frame background & pattern
    drawFramePattern(ctx, cfg, colorCfg);

    // 2) Render each photo slot
    const grainPattern = state.showGrain ? ctx.createPattern(getGrainTile(), 'repeat') : null;
    const retroDate = formatRetroDate();

    cfg.slots.forEach((rect, idx) => {
      const slot = state.slots[idx];

      // Recessed inner frame mat
      ctx.save();
      ctx.fillStyle = colorCfg.isDark ? 'rgba(255,255,255,0.1)' : 'rgba(25,18,14,0.12)';
      ctx.fillRect(rect.x - 3, rect.y - 3, rect.w + 6, rect.h + 6);

      if (slot) {
        const filtered = getFilteredSlotCanvas(slot, idx, rect.w, rect.h);
        ctx.drawImage(filtered, rect.x, rect.y, rect.w, rect.h);
      } else {
        ctx.fillStyle = '#241B17';
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      }

      // Optional lens vignette
      if (state.showVignette) {
        const cx = rect.x + rect.w / 2;
        const cy = rect.y + rect.h / 2;
        const grad = ctx.createRadialGradient(cx, cy, Math.min(rect.w, rect.h) * 0.34, cx, cy, Math.max(rect.w, rect.h) * 0.78);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, 'rgba(12,6,4,0.44)');
        ctx.fillStyle = grad;
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      }

      // Optional 35mm film light leaks
      if (state.showLightLeaks) {
        drawLightLeakOnRect(ctx, rect.x, rect.y, rect.w, rect.h, idx);
      }

      // Optional 35mm film grain
      if (state.showGrain && grainPattern) {
        ctx.globalAlpha = 0.65;
        ctx.fillStyle = grainPattern;
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        ctx.globalAlpha = 1;
      }

      // Classic glowing amber LED date stamp on bottom-right of last photo
      if (state.showDateStamp && idx === cfg.slots.length - 1) {
        ctx.save();
        ctx.font = '700 22px "Space Mono", monospace';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.shadowColor = 'rgba(255, 118, 24, 0.85)';
        ctx.shadowBlur = 10;
        ctx.fillStyle = '#FF8B38';
        ctx.fillText(retroDate, rect.x + rect.w - 16, rect.y + rect.h - 14);
        ctx.restore();
      }

      ctx.restore();
    });

    // 3) Bottom Caption & Subtle Booth Hallmark
    const capY = cfg.captionArea.y;
    const capH = cfg.captionArea.h;
    const fontCfg = CAPTION_FONTS[state.captionFont] || CAPTION_FONTS.typewriter;
    const captionText = (state.caption || '').trim();

    ctx.save();
    ctx.fillStyle = colorCfg.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (captionText) {
      const displayStr = fontCfg.uppercase ? captionText.toUpperCase() : captionText;
      ctx.font = fontCfg.css;
      ctx.fillText(displayStr, cfg.width / 2, capY + capH * 0.44, cfg.width - 96);
    }

    // Subtle analog micro hallmark
    ctx.globalAlpha = 0.6;
    ctx.font = '700 13px "Space Mono", monospace';
    ctx.fillStyle = colorCfg.ink;
    const subTag = state.mode === 'together' ? `SNAPMATIC 2P · ${retroDate}` : `SNAPMATIC ANALOG · ${retroDate}`;
    ctx.fillText(subTag, cfg.width / 2, capY + capH * (captionText ? 0.74 : 0.52));
    ctx.restore();

    state.baseDirty = false;
  }

  function drawDoodlesOnCtx(ctx, strokes) {
    strokes.forEach((stroke) => {
      if (!stroke.points || stroke.points.length === 0) return;
      ctx.save();
      ctx.strokeStyle = stroke.color;
      ctx.fillStyle = stroke.color;
      ctx.lineWidth = stroke.size;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (stroke.points.length === 1) {
        ctx.beginPath();
        ctx.arc(stroke.points[0].x, stroke.points[0].y, stroke.size / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
        for (let i = 1; i < stroke.points.length - 1; i++) {
          const midX = (stroke.points[i].x + stroke.points[i + 1].x) / 2;
          const midY = (stroke.points[i].y + stroke.points[i + 1].y) / 2;
          ctx.quadraticCurveTo(stroke.points[i].x, stroke.points[i].y, midX, midY);
        }
        const last = stroke.points[stroke.points.length - 1];
        ctx.lineTo(last.x, last.y);
        ctx.stroke();
      }
      ctx.restore();
    });
  }

  function drawStickerObj(ctx, sticker) {
    ctx.save();
    ctx.translate(sticker.x, sticker.y);
    ctx.rotate(sticker.rotation);
    ctx.scale(sticker.scale, sticker.scale);

    if (sticker.customText) {
      drawStampBadge(ctx, sticker.customText, '#D63826', '#FFF8EC', '#221915');
    } else {
      const def = STICKER_PACK.find((s) => s.id === sticker.packId);
      if (def) def.draw(ctx);
    }
    ctx.restore();
  }

  function getStickerBounds(sticker) {
    const hw = (sticker.w * sticker.scale) / 2 + 12;
    const hh = (sticker.h * sticker.scale) / 2 + 12;
    return { hw, hh };
  }

  function getStickerHandleWorldPos(sticker, localX, localY) {
    const cos = Math.cos(sticker.rotation);
    const sin = Math.sin(sticker.rotation);
    return {
      x: sticker.x + localX * cos - localY * sin,
      y: sticker.y + localX * sin + localY * cos
    };
  }

  function drawSelectionGizmo(ctx, sticker) {
    const { hw, hh } = getStickerBounds(sticker);
    ctx.save();
    ctx.translate(sticker.x, sticker.y);
    ctx.rotate(sticker.rotation);

    ctx.strokeStyle = '#F6EA28';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(-hw, -hh, hw * 2, hh * 2);
    ctx.setLineDash([]);

    // Top-right Delete Handle (pop red circle with X)
    ctx.fillStyle = '#E32920';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(hw, -hh, 19, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(hw - 7, -hh - 7);
    ctx.lineTo(hw + 7, -hh + 7);
    ctx.moveTo(hw + 7, -hh - 7);
    ctx.lineTo(hw - 7, -hh + 7);
    ctx.stroke();

    // Bottom-right Scale & Rotate Handle (marker yellow circle)
    ctx.fillStyle = '#F6EA28';
    ctx.strokeStyle = '#122116';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(hw, hh, 19, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#122116';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(hw - 6, hh - 6);
    ctx.lineTo(hw + 6, hh + 6);
    ctx.moveTo(hw + 6, hh + 6);
    ctx.lineTo(hw + 1, hh + 6);
    ctx.moveTo(hw + 6, hh + 6);
    ctx.lineTo(hw + 6, hh + 1);
    ctx.stroke();

    ctx.restore();
  }

  function renderStripToCanvas(targetCanvas, forExport = false) {
    if (state.baseDirty || !state.baseStripCanvas) {
      rebuildBaseStripCanvas();
    }
    const base = state.baseStripCanvas;
    if (targetCanvas.width !== base.width || targetCanvas.height !== base.height) {
      targetCanvas.width = base.width;
      targetCanvas.height = base.height;
    }

    const ctx = targetCanvas.getContext('2d');
    ctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);
    ctx.drawImage(base, 0, 0);

    // Draw saved + active doodle strokes
    drawDoodlesOnCtx(ctx, state.doodles);
    if (state.activeStroke) {
      drawDoodlesOnCtx(ctx, [state.activeStroke]);
    }

    // Draw stickers
    state.stickers.forEach((st) => drawStickerObj(ctx, st));

    // Selection overlay (only in interactive editor, NEVER in exported image)
    if (!forExport && !state.doodleMode && state.selectedStickerId) {
      const sel = state.stickers.find((s) => s.id === state.selectedStickerId);
      if (sel) drawSelectionGizmo(ctx, sel);
    }
  }

  function renderStudioCanvas() {
    if (state.view !== 'studio') return;
    renderStripToCanvas(dom.stripCanvas, false);
    updateSelectedStickerBar();
  }

  /* ==================== INTERACTIVE CANVAS POINTER ENGINE ==================== */
  function getCanvasCoords(ev) {
    const rect = dom.stripCanvas.getBoundingClientRect();
    const scaleX = dom.stripCanvas.width / rect.width;
    const scaleY = dom.stripCanvas.height / rect.height;
    return {
      x: (ev.clientX - rect.left) * scaleX,
      y: (ev.clientY - rect.top) * scaleY
    };
  }

  function pointHitsSticker(pt, sticker) {
    const dx = pt.x - sticker.x;
    const dy = pt.y - sticker.y;
    const cos = Math.cos(-sticker.rotation);
    const sin = Math.sin(-sticker.rotation);
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;
    const { hw, hh } = getStickerBounds(sticker);
    return Math.abs(lx) <= hw && Math.abs(ly) <= hh;
  }

  function getTwoPointerMetrics() {
    const pts = Array.from(state.activePointers.values());
    if (pts.length < 2) return null;
    const [a, b] = pts;
    return {
      dist: Math.max(12, Math.hypot(b.x - a.x, b.y - a.y)),
      angle: Math.atan2(b.y - a.y, b.x - a.x),
      midX: (a.x + b.x) / 2,
      midY: (a.y + b.y) / 2
    };
  }

  function handleCanvasPointerDown(ev) {
    ev.preventDefault();
    try { dom.stripCanvas.setPointerCapture(ev.pointerId); } catch (_) {}
    const pt = getCanvasCoords(ev);
    state.activePointers.set(ev.pointerId, pt);

    // Two-finger pinch-to-zoom & rotate on phones for stickers!
    if (!state.doodleMode && state.activePointers.size === 2) {
      let target = state.stickers.find((s) => s.id === state.selectedStickerId);
      if (!target) {
        const pts = Array.from(state.activePointers.values());
        for (let i = state.stickers.length - 1; i >= 0; i--) {
          if (pointHitsSticker(pts[0], state.stickers[i]) || pointHitsSticker(pts[1], state.stickers[i])) {
            target = state.stickers[i];
            state.selectedStickerId = target.id;
            bringStickerToFront(target.id);
            break;
          }
        }
      }
      if (target) {
        const m = getTwoPointerMetrics();
        state.dragOp = null;
        state.pinchOp = {
          sticker: target,
          startDist: m.dist,
          startAngle: m.angle,
          startMidX: m.midX,
          startMidY: m.midY,
          origX: target.x,
          origY: target.y,
          origScale: target.scale,
          origRot: target.rotation
        };
        renderStudioCanvas();
      }
      return;
    }

    if (state.doodleMode) {
      if (state.activePointers.size > 1) return;
      state.selectedStickerId = null;
      state.activeStroke = {
        color: state.doodleColor,
        size: state.brushSize * 1.4,
        points: [pt]
      };
      renderStudioCanvas();
      return;
    }

    // 1) Check selected sticker handles first
    if (state.selectedStickerId) {
      const sel = state.stickers.find((s) => s.id === state.selectedStickerId);
      if (sel) {
        const { hw, hh } = getStickerBounds(sel);
        const delPos = getStickerHandleWorldPos(sel, hw, -hh);
        if (Math.hypot(pt.x - delPos.x, pt.y - delPos.y) <= 28) {
          deleteSticker(sel.id);
          return;
        }
        const transPos = getStickerHandleWorldPos(sel, hw, hh);
        if (Math.hypot(pt.x - transPos.x, pt.y - transPos.y) <= 30) {
          state.dragOp = {
            type: 'transform',
            sticker: sel,
            origScale: sel.scale,
            origRot: sel.rotation,
            startDist: Math.max(10, Math.hypot(pt.x - sel.x, pt.y - sel.y)),
            startAngle: Math.atan2(pt.y - sel.y, pt.x - sel.x)
          };
          return;
        }
      }
    }

    // 2) Hit-test stickers from top to bottom
    for (let i = state.stickers.length - 1; i >= 0; i--) {
      const st = state.stickers[i];
      if (pointHitsSticker(pt, st)) {
        state.selectedStickerId = st.id;
        bringStickerToFront(st.id);
        state.dragOp = {
          type: 'move',
          sticker: st,
          startX: pt.x,
          startY: pt.y,
          origX: st.x,
          origY: st.y
        };
        renderStudioCanvas();
        return;
      }
    }

    // 3) Clicked empty canvas -> deselect
    state.selectedStickerId = null;
    state.dragOp = null;
    renderStudioCanvas();
  }

  function handleCanvasPointerMove(ev) {
    if (!state.activePointers.has(ev.pointerId)) return;
    const pt = getCanvasCoords(ev);
    state.activePointers.set(ev.pointerId, pt);

    if (state.pinchOp && state.activePointers.size >= 2) {
      ev.preventDefault();
      const m = getTwoPointerMetrics();
      const { sticker } = state.pinchOp;
      const nextScale = state.pinchOp.origScale * (m.dist / state.pinchOp.startDist);
      sticker.scale = Math.max(0.35, Math.min(3.5, nextScale));
      sticker.rotation = state.pinchOp.origRot + (m.angle - state.pinchOp.startAngle);
      sticker.x = state.pinchOp.origX + (m.midX - state.pinchOp.startMidX);
      sticker.y = state.pinchOp.origY + (m.midY - state.pinchOp.startMidY);
      renderStudioCanvas();
      return;
    }

    if (!state.activeStroke && !state.dragOp) return;
    ev.preventDefault();

    if (state.activeStroke) {
      const pts = state.activeStroke.points;
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) > 2.2) {
        pts.push(pt);
        renderStudioCanvas();
      }
      return;
    }

    if (state.dragOp) {
      const { type, sticker } = state.dragOp;
      if (type === 'move') {
        sticker.x = state.dragOp.origX + (pt.x - state.dragOp.startX);
        sticker.y = state.dragOp.origY + (pt.y - state.dragOp.startY);
      } else if (type === 'transform') {
        const curDist = Math.max(10, Math.hypot(pt.x - sticker.x, pt.y - sticker.y));
        const curAngle = Math.atan2(pt.y - sticker.y, pt.x - sticker.x);
        const nextScale = state.dragOp.origScale * (curDist / state.dragOp.startDist);
        sticker.scale = Math.max(0.35, Math.min(3.5, nextScale));
        sticker.rotation = state.dragOp.origRot + (curAngle - state.dragOp.startAngle);
      }
      renderStudioCanvas();
    }
  }

  function handleCanvasPointerUp(ev) {
    state.activePointers.delete(ev.pointerId);
    if (dom.stripCanvas.hasPointerCapture && dom.stripCanvas.hasPointerCapture(ev.pointerId)) {
      try { dom.stripCanvas.releasePointerCapture(ev.pointerId); } catch (_) {}
    }
    if (state.activePointers.size < 2) {
      state.pinchOp = null;
    }
    if (state.activeStroke && state.activePointers.size === 0) {
      state.doodles.push(state.activeStroke);
      state.activeStroke = null;
      renderStudioCanvas();
    }
    if (state.activePointers.size === 0) {
      state.dragOp = null;
    }
  }

  function addStickerToStrip(packId, customText = null) {
    const cfg = getLayoutConfig();
    let w = 120;
    let h = 54;
    if (!customText) {
      const def = STICKER_PACK.find((s) => s.id === packId);
      if (!def) return;
      w = def.w;
      h = def.h;
    } else {
      w = Math.max(114, customText.length * 16 + 38);
      h = 54;
    }

    const jitterX = (Math.random() - 0.5) * 90;
    const jitterY = (Math.random() - 0.5) * 140;
    const st = {
      id: uid(),
      packId,
      customText,
      w,
      h,
      x: cfg.width / 2 + jitterX,
      y: cfg.height * 0.45 + jitterY,
      scale: 1.15,
      rotation: (Math.random() - 0.5) * 0.22
    };

    setDoodleMode(false);
    state.stickers.push(st);
    state.selectedStickerId = st.id;
    renderStudioCanvas();
  }

  function bringStickerToFront(id) {
    const idx = state.stickers.findIndex((s) => s.id === id);
    if (idx === -1 || idx === state.stickers.length - 1) return;
    const [item] = state.stickers.splice(idx, 1);
    state.stickers.push(item);
  }

  function deleteSticker(id) {
    state.stickers = state.stickers.filter((s) => s.id !== id);
    if (state.selectedStickerId === id) state.selectedStickerId = null;
    renderStudioCanvas();
  }

  function updateSelectedStickerBar() {
    if (state.selectedStickerId && !state.doodleMode) {
      dom.selectedStickerBar.classList.remove('is-hidden');
    } else {
      dom.selectedStickerBar.classList.add('is-hidden');
    }
  }

  function setDoodleMode(enabled) {
    state.doodleMode = Boolean(enabled);
    dom.doodleActiveToggle.checked = state.doodleMode;
    dom.stripCanvas.classList.toggle('is-drawing', state.doodleMode);
    if (state.doodleMode) {
      state.selectedStickerId = null;
      dom.canvasHint.textContent = 'Drawing mode active — sketch directly on the strip with mouse or finger.';
    } else {
      dom.canvasHint.textContent = 'Tap stickers to drag, scale, rotate, or delete. All edits stay local.';
    }
    renderStudioCanvas();
  }

  /* ==================== PRINT-OUT REVEAL & VIEW SWITCHING ==================== */
  function switchView(nextView) {
    state.view = nextView;
    dom.boothView.classList.toggle('is-hidden', nextView !== 'booth');
    dom.studioView.classList.toggle('is-hidden', nextView !== 'studio');

    if (nextView === 'studio') {
      syncStudioControlsUI();
      invalidateCanvasCache();
      renderStudioCanvas();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      renderFilmTray();
    }
  }

  function openPrintRevealAndStudio() {
    // Generate crisp preview image for dispenser chute
    const previewCanvas = document.createElement('canvas');
    invalidateCanvasCache();
    renderStripToCanvas(previewCanvas, true);
    dom.printRevealImg.src = previewCanvas.toDataURL('image/jpeg', 0.88);

    dom.printRevealOverlay.classList.remove('is-hidden');
    dom.printRevealImg.classList.remove('is-printing');
    void dom.printRevealImg.offsetWidth;
    dom.printRevealImg.classList.add('is-printing');

    SoundFX.playPrint();

    clearTimeout(state.printTimeoutId);
    state.printTimeoutId = setTimeout(() => {
      finishPrintReveal();
    }, 2350);
  }

  function finishPrintReveal() {
    clearTimeout(state.printTimeoutId);
    dom.printRevealOverlay.classList.add('is-hidden');
    dom.printRevealImg.classList.remove('is-printing');
    switchView('studio');
  }

  /* ==================== EXPORT, SHARE & LOCAL GALLERY ==================== */
  function createExportCanvas() {
    const out = document.createElement('canvas');
    renderStripToCanvas(out, true);
    return out;
  }

  function canvasToBlob(canvas, type = 'image/png', quality = 0.95) {
    return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  }

  function triggerDownloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function makeStripFilename() {
    const now = new Date();
    const stamp = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
      '-',
      String(now.getHours()).padStart(2, '0'),
      String(now.getMinutes()).padStart(2, '0'),
      String(now.getSeconds()).padStart(2, '0')
    ].join('');
    return `snapmatic-${stamp}.png`;
  }

  async function downloadCurrentStrip() {
    closeAllPopovers();
    const canvas = createExportCanvas();
    const blob = await canvasToBlob(canvas, 'image/png');
    if (!blob) return;
    triggerDownloadBlob(blob, makeStripFilename());
    await saveCanvasToLocalGallery(canvas, false);
    showToast('downloaded full-res png & saved locally');
  }

  async function shareCurrentStrip() {
    closeAllPopovers();
    const canvas = createExportCanvas();
    const blob = await canvasToBlob(canvas, 'image/png');
    if (!blob) return;
    const filename = makeStripFilename();
    const file = new File([blob], filename, { type: 'image/png' });

    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: 'snapmatic photo strip',
          text: state.caption || 'made in snapmatic'
        });
        await saveCanvasToLocalGallery(canvas, false);
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    if (navigator.clipboard && window.ClipboardItem) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        await saveCanvasToLocalGallery(canvas, false);
        showToast('strip copied to clipboard');
        return;
      } catch (_) {}
    }

    triggerDownloadBlob(blob, filename);
    await saveCanvasToLocalGallery(canvas, false);
    showToast('downloaded full-res png');
  }

  async function exportPrintSheet4x6() {
    closeAllPopovers();
    const stripCanvas = createExportCanvas();
    const isTall = state.layout === 'strip4' || state.layout === 'strip3';

    // Standard 300 DPI 4x6 inch sheet: portrait 1200x1800 for tall strips, landscape 1800x1200 for 2x2/polaroid
    const sheet = document.createElement('canvas');
    sheet.width = isTall ? 1200 : 1800;
    sheet.height = isTall ? 1800 : 1200;
    const ctx = sheet.getContext('2d');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, sheet.width, sheet.height);

    const halfW = sheet.width / 2;
    const padX = 24;
    const padY = 34;
    const availW = halfW - padX * 2;
    const availH = sheet.height - padY * 2;
    const scale = Math.min(availW / stripCanvas.width, availH / stripCanvas.height);
    const drawW = Math.round(stripCanvas.width * scale);
    const drawH = Math.round(stripCanvas.height * scale);
    const y = Math.round((sheet.height - drawH) / 2);

    const leftX = Math.round((halfW - drawW) / 2);
    const rightX = Math.round(halfW + (halfW - drawW) / 2);

    // Subtle hairline print border around light strips so paper cuts cleanly
    [leftX, rightX].forEach((xPos) => {
      ctx.drawImage(stripCanvas, xPos, y, drawW, drawH);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.14)';
      ctx.lineWidth = 1;
      ctx.strokeRect(xPos, y, drawW, drawH);
    });

    // Subtle center cut guide ticks at top & bottom for slicing into two real strips
    ctx.save();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(halfW, 8);
    ctx.lineTo(halfW, 32);
    ctx.moveTo(halfW, sheet.height - 32);
    ctx.lineTo(halfW, sheet.height - 8);
    ctx.stroke();
    ctx.restore();

    const blob = await canvasToBlob(sheet, 'image/png');
    if (!blob) return;
    triggerDownloadBlob(blob, makeStripFilename().replace('.png', '-4x6-print.png'));
    showToast('downloaded 4×6 dual-strip print sheet');
  }

  /* ==================== ANIMATED FLIPBOOK: LIVE PREVIEW, GIF89a & 30FPS VIDEO ==================== */
  const BAYER_4X4 = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5]
  ];

  function buildFlipbookFrames() {
    const cfg = getLayoutConfig();
    const activeSlots = [];
    for (let i = 0; i < cfg.count; i++) {
      if (state.slots[i]) activeSlots.push({ slot: state.slots[i], idx: i });
    }
    if (!activeSlots.length) return { frames: [], photoRect: null };

    const W = 450;
    const H = 800;
    const colorCfg = getFrameColorConfig();
    const cardX = 34;
    const cardY = 70;
    const cardW = W - 68;
    const cardH = H - 140;
    const photoPad = 24;
    const photoW = cardW - photoPad * 2;
    const photoH = Math.round(photoW * 1.18);
    const photoX = cardX + photoPad;
    const photoY = cardY + photoPad;

    // Contrast backdrop if user selected Kyoto green paper
    const backdropColor = colorCfg.id === 'kyoto' ? '#185A26' : '#288A3C';
    const retroDate = formatRetroDate();
    const fontCfg = CAPTION_FONTS[state.captionFont] || CAPTION_FONTS.typewriter;
    const cap = (state.caption || '').trim();

    // Scale doodles/stickers smoothly from strip coordinates onto the flipbook card
    const decoScale = Math.min(cardW / cfg.width, cardH / cfg.height);
    const decoOffX = cardX + (cardW - cfg.width * decoScale) / 2;
    const decoOffY = cardY + (cardH - cfg.height * decoScale) / 2;

    const frames = activeSlots.map(({ slot, idx }) => {
      const fc = getFilteredSlotCanvas(slot, idx, photoW, photoH);
      const frameBuf = document.createElement('canvas');
      frameBuf.width = W;
      frameBuf.height = H;
      const fctx = frameBuf.getContext('2d', { willReadFrequently: true });

      // Backdrop
      fctx.fillStyle = backdropColor;
      fctx.fillRect(0, 0, W, H);

      // Paper card with crisp shadow
      fctx.save();
      fctx.shadowColor = 'rgba(10, 42, 18, 0.36)';
      fctx.shadowBlur = 22;
      fctx.shadowOffsetY = 10;
      fctx.fillStyle = colorCfg.bg;
      fctx.fillRect(cardX, cardY, cardW, cardH);
      fctx.restore();

      // Card pattern (clipped to card)
      fctx.save();
      fctx.beginPath();
      fctx.rect(cardX, cardY, cardW, cardH);
      fctx.clip();
      if (state.framePatternId === 'polka') {
        fctx.fillStyle = colorCfg.polkaColor || colorCfg.alt;
        for (let py = cardY + 12; py < cardY + cardH; py += 26) {
          const off = (Math.floor((py - cardY) / 26) % 2) * 13;
          for (let px = cardX + 12 + off; px < cardX + cardW; px += 26) {
            fctx.beginPath();
            fctx.arc(px, py, 4.5, 0, Math.PI * 2);
            fctx.fill();
          }
        }
      } else if (state.framePatternId === 'checker') {
        const tile = 18;
        fctx.fillStyle = colorCfg.alt;
        for (let py = cardY; py < cardY + cardH; py += tile) {
          for (let px = cardX; px < cardX + cardW; px += tile) {
            if ((Math.floor((px - cardX) / tile) + Math.floor((py - cardY) / tile)) % 2 === 0) {
              fctx.fillRect(px, py, tile, tile);
            }
          }
        }
      } else if (state.framePatternId === 'stripes') {
        fctx.strokeStyle = colorCfg.alt;
        fctx.lineWidth = 9;
        for (let i = -cardH; i < cardW + cardH; i += 24) {
          fctx.beginPath();
          fctx.moveTo(cardX + i, cardY);
          fctx.lineTo(cardX + i + cardH, cardY + cardH);
          fctx.stroke();
        }
      } else if (state.framePatternId === 'sprockets') {
        fctx.fillStyle = colorCfg.isDark ? 'rgba(250,248,242,0.82)' : 'rgba(18,33,22,0.82)';
        for (let py = cardY + 14; py < cardY + cardH - 18; py += 30) {
          roundRectPath(fctx, cardX + 6, py, 9, 15, 3);
          fctx.fill();
          roundRectPath(fctx, cardX + cardW - 15, py, 9, 15, 3);
          fctx.fill();
        }
      } else if (state.framePatternId === 'curtain') {
        fctx.strokeStyle = colorCfg.accent;
        fctx.lineWidth = 2.5;
        fctx.strokeRect(cardX + 9, cardY + 9, cardW - 18, cardH - 18);
      }
      fctx.restore();

      // Photo frame
      fctx.drawImage(fc, photoX, photoY, photoW, photoH);

      if (state.showVignette) {
        const vg = fctx.createRadialGradient(
          photoX + photoW / 2, photoY + photoH / 2, photoW * 0.34,
          photoX + photoW / 2, photoY + photoH / 2, photoH * 0.78
        );
        vg.addColorStop(0, 'rgba(0,0,0,0)');
        vg.addColorStop(1, 'rgba(12,6,4,0.42)');
        fctx.fillStyle = vg;
        fctx.fillRect(photoX, photoY, photoW, photoH);
      }

      if (state.showLightLeaks) {
        drawLightLeakOnRect(fctx, photoX, photoY, photoW, photoH, idx);
      }

      if (state.showGrain) {
        const gp = fctx.createPattern(getGrainTile(), 'repeat');
        if (gp) {
          fctx.globalAlpha = 0.52;
          fctx.fillStyle = gp;
          fctx.fillRect(photoX, photoY, photoW, photoH);
          fctx.globalAlpha = 1;
        }
      }

      if (state.showDateStamp) {
        fctx.save();
        fctx.font = '700 16px "Space Mono", monospace';
        fctx.textAlign = 'right';
        fctx.textBaseline = 'bottom';
        fctx.shadowColor = 'rgba(255, 118, 24, 0.85)';
        fctx.shadowBlur = 8;
        fctx.fillStyle = '#FF8B38';
        fctx.fillText(retroDate, photoX + photoW - 11, photoY + photoH - 10);
        fctx.restore();
      }

      // Caption chin
      const chinY = photoY + photoH;
      const chinH = cardY + cardH - chinY;
      fctx.save();
      fctx.fillStyle = colorCfg.ink;
      fctx.textAlign = 'center';
      fctx.textBaseline = 'middle';
      if (cap) {
        fctx.font = fontCfg.css.replace(/\d+px/, (m) => `${Math.max(16, Math.round(parseInt(m, 10) * 0.68))}px`);
        fctx.fillText(fontCfg.uppercase ? cap.toUpperCase() : cap, W / 2, chinY + chinH * 0.42, cardW - 44);
      }
      fctx.globalAlpha = 0.62;
      fctx.font = '700 11px "Space Mono", monospace';
      fctx.fillText(`0${idx + 1} / 0${activeSlots.length} · SNAPMATIC`, W / 2, chinY + chinH * 0.74);
      fctx.restore();

      // Overlay any studio doodles & stickers scaled cleanly onto the card
      if (state.doodles.length || state.stickers.length) {
        fctx.save();
        fctx.beginPath();
        fctx.rect(cardX, cardY, cardW, cardH);
        fctx.clip();
        fctx.translate(decoOffX, decoOffY);
        fctx.scale(decoScale, decoScale);
        drawDoodlesOnCtx(fctx, state.doodles);
        state.stickers.forEach((st) => drawStickerObj(fctx, st));
        fctx.restore();
      }

      return frameBuf;
    });

    return { frames, photoRect: { x: photoX, y: photoY, w: photoW, h: photoH } };
  }

  function startFlipbookPreviewLoop() {
    stopFlipbookPreviewLoop();
    const fb = state.flipbook;
    if (!fb.frames.length || !dom.flipbookPreviewCanvas) return;

    const canvas = dom.flipbookPreviewCanvas;
    canvas.width = fb.frames[0].width;
    canvas.height = fb.frames[0].height;
    const ctx = canvas.getContext('2d');
    fb.startTime = performance.now();

    function tick(now) {
      if (!fb.open) return;
      const elapsed = now - fb.startTime;
      const step = fb.speedMs;
      const idx = Math.floor(elapsed / step) % fb.frames.length;
      const inFrame = elapsed % step;

      ctx.drawImage(fb.frames[idx], 0, 0);

      // Subtle tactile film-gate flash at the cut between frames
      if (fb.frames.length > 1 && inFrame > step - 45 && fb.photoRect) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.fillRect(fb.photoRect.x, fb.photoRect.y, fb.photoRect.w, fb.photoRect.h);
      }

      fb.rafId = requestAnimationFrame(tick);
    }

    fb.rafId = requestAnimationFrame(tick);
  }

  function stopFlipbookPreviewLoop() {
    if (state.flipbook.rafId !== null) {
      cancelAnimationFrame(state.flipbook.rafId);
      state.flipbook.rafId = null;
    }
  }

  function openFlipbookModal() {
    closeAllPopovers();
    const { frames, photoRect } = buildFlipbookFrames();
    if (!frames.length) {
      showToast('capture at least 1 photo first');
      return;
    }

    state.flipbook.open = true;
    state.flipbook.frames = frames;
    state.flipbook.photoRect = photoRect;
    state.flipbook.videoBlob = null;
    state.flipbook.recording = false;

    dom.flipbookVideoReadyBtn.classList.add('is-hidden');
    dom.flipbookSaveGifBtn.disabled = false;
    dom.flipbookSaveVideoBtn.disabled = false;
    dom.flipbookSaveVideoBtn.textContent = 'record video';
    dom.flipbookStatus.textContent = 'ready — gif works everywhere · video fits ig stories';

    dom.flipbookModal.classList.remove('is-hidden');
    startFlipbookPreviewLoop();
  }

  function closeFlipbookModal() {
    state.flipbook.open = false;
    stopFlipbookPreviewLoop();
    dom.flipbookModal.classList.add('is-hidden');
  }

  /* ---- Pure-JS Spec-Compliant GIF89a Encoder (Zero External Dependencies) ---- */
  function buildGifPalette(isMonochrome) {
    const pal = new Uint8Array(256 * 3);
    if (isMonochrome) {
      for (let i = 0; i < 256; i++) {
        pal[i * 3] = i;
        pal[i * 3 + 1] = i;
        pal[i * 3 + 2] = i;
      }
      return pal;
    }
    // 6 (R) x 7 (G) x 6 (B) = 252 perceptual cube + 4 neutral grays = 256
    let idx = 0;
    for (let r = 0; r < 6; r++) {
      for (let g = 0; g < 7; g++) {
        for (let b = 0; b < 6; b++) {
          pal[idx++] = Math.round((r * 255) / 5);
          pal[idx++] = Math.round((g * 255) / 6);
          pal[idx++] = Math.round((b * 255) / 5);
        }
      }
    }
    const extras = [36, 109, 182, 235];
    for (let i = 0; i < extras.length; i++) {
      pal[idx++] = extras[i];
      pal[idx++] = extras[i];
      pal[idx++] = extras[i];
    }
    return pal;
  }

  function quantizeFrameToIndices(frameCanvas, isMonochrome) {
    const w = frameCanvas.width;
    const h = frameCanvas.height;
    const rgba = frameCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    const out = new Uint8Array(w * h);

    if (isMonochrome) {
      for (let p = 0, i = 0; p < out.length; p++, i += 4) {
        out[p] = clampByte(Math.round(0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]));
      }
      return out;
    }

    for (let y = 0; y < h; y++) {
      const bRow = BAYER_4X4[y & 3];
      const rowOff = y * w;
      for (let x = 0; x < w; x++) {
        const p = rowOff + x;
        const i = p * 4;
        const dither = (bRow[x & 3] / 16 - 0.5) * 34;
        const r = clampByte(rgba[i] + dither);
        const g = clampByte(rgba[i + 1] + dither * 0.85);
        const b = clampByte(rgba[i + 2] + dither);

        const ri = Math.min(5, Math.floor((r * 5 + 127) / 255));
        const gi = Math.min(6, Math.floor((g * 6 + 127) / 255));
        const bi = Math.min(5, Math.floor((b * 5 + 127) / 255));
        out[p] = ri * 42 + gi * 6 + bi;
      }
    }
    return out;
  }

  function lzwEncodeGifFrame(indices) {
    const minCodeSize = 8;
    const clearCode = 256;
    const eoiCode = 257;
    const HASH_SIZE = 16384;
    const HASH_MASK = HASH_SIZE - 1;
    const keys = new Int32Array(HASH_SIZE);
    const vals = new Int16Array(HASH_SIZE);
    keys.fill(-1);

    const blocks = [];
    const subBlock = new Uint8Array(255);
    let subLen = 0;

    let bitBuf = 0;
    let bitCount = 0;

    function flushSubBlock() {
      if (subLen === 0) return;
      const chunk = new Uint8Array(subLen + 1);
      chunk[0] = subLen;
      chunk.set(subBlock.subarray(0, subLen), 1);
      blocks.push(chunk);
      subLen = 0;
    }

    function writeBits(code, size) {
      bitBuf |= code << bitCount;
      bitCount += size;
      while (bitCount >= 8) {
        subBlock[subLen++] = bitBuf & 0xff;
        bitBuf >>= 8;
        bitCount -= 8;
        if (subLen === 255) flushSubBlock();
      }
    }

    let codeSize = minCodeSize + 1; // 9
    let nextCode = eoiCode + 1;     // 258
    writeBits(clearCode, codeSize);

    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = (prefix << 8) | k;
      let h = ((key * 2654435761) >>> 18) & HASH_MASK;
      while (keys[h] !== -1 && keys[h] !== key) {
        h = (h + 1) & HASH_MASK;
      }

      if (keys[h] === key) {
        prefix = vals[h];
      } else {
        writeBits(prefix, codeSize);
        if (nextCode < 4096) {
          keys[h] = key;
          vals[h] = nextCode;
          nextCode++;
          if (nextCode > (1 << codeSize) && codeSize < 12) {
            codeSize++;
          }
        } else {
          writeBits(clearCode, codeSize);
          keys.fill(-1);
          codeSize = minCodeSize + 1;
          nextCode = eoiCode + 1;
        }
        prefix = k;
      }
    }

    writeBits(prefix, codeSize);
    writeBits(eoiCode, codeSize);
    if (bitCount > 0) {
      subBlock[subLen++] = bitBuf & 0xff;
    }
    flushSubBlock();

    // Combine minCodeSize + all sub-blocks + 0x00 terminator
    let total = 2;
    for (let i = 0; i < blocks.length; i++) total += blocks[i].length;
    const out = new Uint8Array(total);
    let pos = 0;
    out[pos++] = minCodeSize;
    for (let i = 0; i < blocks.length; i++) {
      out.set(blocks[i], pos);
      pos += blocks[i].length;
    }
    out[pos] = 0x00;
    return out;
  }

  function encodeAnimatedGifBlob(frameCanvases, delayMs) {
    const w = frameCanvases[0].width;
    const h = frameCanvases[0].height;
    const isMono = state.filterId === 'bw' || state.filterId === 'noir';
    const palette = buildGifPalette(isMono);
    const delayCs = Math.max(5, Math.round(delayMs / 10));

    const parts = [];
    // Header + Logical Screen Descriptor
    parts.push(new Uint8Array([
      0x47, 0x49, 0x46, 0x38, 0x39, 0x61, // GIF89a
      w & 0xff, (w >> 8) & 0xff,
      h & 0xff, (h >> 8) & 0xff,
      0xf7, 0x00, 0x00                    // Global Color Table (256 colors)
    ]));
    parts.push(palette);

    // NETSCAPE2.0 Application Extension (infinite loop)
    parts.push(new Uint8Array([
      0x21, 0xff, 0x0b,
      0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30,
      0x03, 0x01, 0x00, 0x00, 0x00
    ]));

    // Frames
    for (let i = 0; i < frameCanvases.length; i++) {
      // Graphic Control Extension
      parts.push(new Uint8Array([
        0x21, 0xf9, 0x04, 0x04,
        delayCs & 0xff, (delayCs >> 8) & 0xff,
        0x00, 0x00
      ]));
      // Image Descriptor
      parts.push(new Uint8Array([
        0x2c,
        0x00, 0x00, 0x00, 0x00,
        w & 0xff, (w >> 8) & 0xff,
        h & 0xff, (h >> 8) & 0xff,
        0x00
      ]));
      const indices = quantizeFrameToIndices(frameCanvases[i], isMono);
      parts.push(lzwEncodeGifFrame(indices));
    }

    // GIF Trailer
    parts.push(new Uint8Array([0x3b]));
    return new Blob(parts, { type: 'image/gif' });
  }

  async function saveFlipbookGif() {
    const fb = state.flipbook;
    if (!fb.frames.length) return;
    dom.flipbookSaveGifBtn.disabled = true;
    dom.flipbookStatus.textContent = 'encoding animated gif…';

    // Yield one frame so the status updates immediately before sync encode
    await sleep(30);
    try {
      const blob = encodeAnimatedGifBlob(fb.frames, fb.speedMs);
      const filename = makeStripFilename().replace('.png', '-flipbook.gif');
      const file = new File([blob], filename, { type: 'image/gif' });

      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'snapmatic flipbook' });
          dom.flipbookStatus.textContent = 'shared animated gif';
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') {
            dom.flipbookStatus.textContent = 'ready — choose gif or video';
            return;
          }
        }
      }

      triggerDownloadBlob(blob, filename);
      dom.flipbookStatus.textContent = `saved animated gif (${Math.round(blob.size / 1024)} kb)`;
      showToast('downloaded animated gif');
    } catch (_) {
      dom.flipbookStatus.textContent = 'could not encode gif';
    } finally {
      dom.flipbookSaveGifBtn.disabled = false;
    }
  }

  function pickSupportedVideoMime() {
    if (typeof MediaRecorder === 'undefined') return null;
    const candidates = [
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
      'video/mp4'
    ];
    for (const mime of candidates) {
      if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    }
    return '';
  }

  async function recordFlipbookVideo() {
    const fb = state.flipbook;
    if (fb.recording || !fb.frames.length) return;

    const mimeType = pickSupportedVideoMime();
    if (mimeType === null || !dom.flipbookPreviewCanvas.captureStream) {
      dom.flipbookStatus.textContent = 'video recording unsupported here — use save gif!';
      return;
    }

    fb.recording = true;
    fb.videoBlob = null;
    dom.flipbookVideoReadyBtn.classList.add('is-hidden');
    dom.flipbookSaveVideoBtn.disabled = true;
    dom.flipbookSaveVideoBtn.textContent = 'recording…';

    try {
      // Restart preview from frame 0 while recording the actively painted DOM canvas
      fb.startTime = performance.now();
      const stream = dom.flipbookPreviewCanvas.captureStream(30);
      const chunks = [];

      let recorder;
      try {
        recorder = mimeType
          ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 3500000 })
          : new MediaRecorder(stream);
      } catch (_) {
        recorder = new MediaRecorder(stream);
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const donePromise = new Promise((resolve) => {
        recorder.onstop = resolve;
      });

      // Timeslice 200ms ensures continuous flushing on Chrome, Android, and Safari
      recorder.start(200);

      const loops = fb.frames.length === 1 ? 4 : 3;
      const loopDur = fb.frames.length * fb.speedMs;

      for (let l = 1; l <= loops; l++) {
        if (!fb.open) break;
        dom.flipbookStatus.textContent = `recording video (loop ${l} / ${loops})…`;
        await sleep(loopDur);
      }

      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
      await donePromise;
      stream.getTracks().forEach((t) => t.stop());

      if (!fb.open) return;

      const outType = (chunks[0] && chunks[0].type) || recorder.mimeType || mimeType || 'video/webm';
      const blob = new Blob(chunks, { type: outType });
      if (!blob.size) {
        dom.flipbookStatus.textContent = 'browser returned empty video — use save gif instead!';
        return;
      }

      fb.videoBlob = blob;
      fb.videoExt = outType.includes('mp4') ? 'mp4' : 'webm';
      dom.flipbookVideoReadyBtn.textContent = navigator.share ? `☞ share / save .${fb.videoExt}` : `☞ download .${fb.videoExt}`;
      dom.flipbookVideoReadyBtn.classList.remove('is-hidden');
      dom.flipbookStatus.textContent = `video ready (${Math.round(blob.size / 1024)} kb) — tap button to save`;

      // Automatically trigger download on desktop where user gesture isn't restricted
      if (!navigator.share) {
        triggerDownloadBlob(blob, makeStripFilename().replace('.png', `-flipbook.${fb.videoExt}`));
      }
    } catch (_) {
      dom.flipbookStatus.textContent = 'video recording failed here — use save gif!';
    } finally {
      fb.recording = false;
      dom.flipbookSaveVideoBtn.disabled = false;
      dom.flipbookSaveVideoBtn.textContent = 'record again';
    }
  }

  async function downloadOrShareRecordedVideo() {
    const fb = state.flipbook;
    if (!fb.videoBlob) return;
    const filename = makeStripFilename().replace('.png', `-flipbook.${fb.videoExt}`);
    const file = new File([fb.videoBlob], filename, { type: fb.videoBlob.type || 'video/webm' });

    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: 'snapmatic flipbook video' });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    triggerDownloadBlob(fb.videoBlob, filename);
    showToast(`downloaded flipbook (.${fb.videoExt})`);
  }

  /* ==================== FULL-RES LOCAL GALLERY (IndexedDB, ZERO CLOUD) ==================== */
  const LocalGalleryDB = {
    dbPromise: null,
    open() {
      if (this.dbPromise) return this.dbPromise;
      this.dbPromise = new Promise((resolve, reject) => {
        if (!window.indexedDB) {
          reject(new Error('IndexedDB unavailable'));
          return;
        }
        const req = window.indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = (ev) => {
          const db = ev.target.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      return this.dbPromise;
    },
    async getAll() {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).getAll();
        req.onsuccess = () => {
          const items = (req.result || []).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
          resolve(items);
        };
        req.onerror = () => reject(req.error);
      });
    },
    async put(record) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    },
    async delete(id) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    },
    async clear() {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
  };

  function revokeGalleryUrls(items) {
    items.forEach((it) => {
      if (it.previewUrl && it.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(it.previewUrl);
      }
    });
  }

  async function loadLocalGallery() {
    try {
      // One-time seamless migration from legacy localStorage gallery if any
      const legacyRaw = localStorage.getItem(GALLERY_STORAGE_KEY);
      if (legacyRaw) {
        try {
          const legacyList = JSON.parse(legacyRaw);
          if (Array.isArray(legacyList)) {
            for (let i = 0; i < legacyList.length; i++) {
              const old = legacyList[i];
              if (old && old.dataUrl) {
                const res = await fetch(old.dataUrl);
                const blob = await res.blob();
                await LocalGalleryDB.put({
                  id: old.id || uid(),
                  blob,
                  caption: old.caption || 'snapmatic',
                  layout: old.layout || '4-Strip',
                  together: Boolean(old.together),
                  createdAt: old.createdAt || formatRetroDate(),
                  timestamp: Date.now() - i * 1000
                });
              }
            }
          }
          localStorage.removeItem(GALLERY_STORAGE_KEY);
        } catch (_) {}
      }

      const records = await LocalGalleryDB.getAll();
      revokeGalleryUrls(state.gallery);
      state.gallery = records.map((r) => ({
        ...r,
        previewUrl: r.blob ? URL.createObjectURL(r.blob) : r.dataUrl
      }));
    } catch (_) {
      state.gallery = [];
    }
    renderGalleryUI();
  }

  async function saveCanvasToLocalGallery(sourceCanvas, notify = true) {
    const blob = await canvasToBlob(sourceCanvas, 'image/png');
    if (!blob) return;

    const record = {
      id: uid(),
      blob,
      caption: (state.caption || 'snapmatic').trim(),
      layout: getLayoutConfig().name,
      together: state.mode === 'together',
      createdAt: formatRetroDate(),
      timestamp: Date.now()
    };

    const previewUrl = URL.createObjectURL(blob);
    state.gallery.unshift({ ...record, previewUrl });

    try {
      await LocalGalleryDB.put(record);
      // Cap at MAX_GALLERY_ITEMS full-res strips
      while (state.gallery.length > MAX_GALLERY_ITEMS) {
        const dropped = state.gallery.pop();
        if (dropped) {
          if (dropped.previewUrl && dropped.previewUrl.startsWith('blob:')) URL.revokeObjectURL(dropped.previewUrl);
          await LocalGalleryDB.delete(dropped.id).catch(() => {});
        }
      }
    } catch (_) {
      // Keep in-memory fallback if browser blocks IndexedDB
    }

    renderGalleryUI();
    if (notify) showToast('saved full-res png locally (zero cloud)');
  }

  function renderGalleryUI() {
    dom.galleryCount.textContent = String(state.gallery.length);
    dom.galleryEmpty.classList.toggle('is-hidden', state.gallery.length > 0);
    dom.galleryGrid.innerHTML = '';

    state.gallery.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gallery-item';

      const wrap = document.createElement('div');
      wrap.className = 'gallery-thumb-wrap';
      const img = document.createElement('img');
      img.src = item.previewUrl || item.dataUrl;
      img.alt = item.caption || 'Photo strip';
      wrap.appendChild(img);

      const meta = document.createElement('div');
      meta.className = 'gallery-item-meta';
      const title = document.createElement('span');
      title.className = 'gallery-item-title';
      title.textContent = item.caption || 'snapmatic';
      const date = document.createElement('span');
      date.className = 'gallery-item-date';
      date.textContent = `${item.layout}${item.together ? ' · 2p' : ''} · ${item.createdAt}`;
      meta.append(title, date);

      btn.append(wrap, meta);
      btn.addEventListener('click', () => openLightbox(item.id));
      dom.galleryGrid.appendChild(btn);
    });
  }

  function openGalleryDrawer() {
    dom.galleryBackdrop.classList.remove('is-hidden');
    dom.galleryDrawer.classList.remove('is-hidden');
  }

  function closeGalleryDrawer() {
    dom.galleryBackdrop.classList.add('is-hidden');
    dom.galleryDrawer.classList.add('is-hidden');
  }

  function openLightbox(itemId) {
    const item = state.gallery.find((g) => g.id === itemId);
    if (!item) return;
    state.lightboxItemId = itemId;
    dom.lightboxImg.src = item.previewUrl || item.dataUrl;
    dom.lightboxMeta.textContent = `${item.layout}${item.together ? ' · 2p' : ''} · ${item.createdAt}`;
    dom.galleryLightbox.classList.remove('is-hidden');
  }

  function closeLightbox() {
    state.lightboxItemId = null;
    dom.galleryLightbox.classList.add('is-hidden');
  }

  /* ==================== PRIVATE WEBRTC P2P TOGETHER ENGINE ==================== */
  function setMode(nextMode) {
    if (state.mode === nextMode) return;
    state.mode = nextMode;

    dom.modeSoloBtn.classList.toggle('is-active', nextMode === 'solo');
    dom.modeSoloBtn.setAttribute('aria-selected', String(nextMode === 'solo'));
    dom.modeTogetherBtn.classList.toggle('is-active', nextMode === 'together');
    dom.modeTogetherBtn.setAttribute('aria-selected', String(nextMode === 'together'));

    dom.splitViewfinder.setAttribute('data-mode', nextMode);
    dom.togetherControls.classList.toggle('is-hidden', nextMode !== 'together');
    if (dom.dockTogetherQuickBtn) {
      dom.dockTogetherQuickBtn.classList.toggle('is-hidden', nextMode === 'together');
    }
    dom.togetherRoomPill.classList.toggle('is-hidden', nextMode !== 'together');

    // On narrow phones, default Together 2P to Top/Bottom split so neither pane gets squished
    if (nextMode === 'together' && window.innerWidth <= 600 && !state.userChoseSplit && state.splitStyle === 'side') {
      setSplitStyle('stack', false);
    }

    updateViewfinderAspectForMobile();
    updateTogetherBadges();

    if (nextMode === 'together' && !state.p2p.connected) {
      openTogetherModal();
    } else if (nextMode === 'solo' && state.p2p.connected) {
      disconnectPeer(true);
    }

    invalidateCanvasCache();
    renderFilmTray();
    renderStudioCanvas();
  }

  function setSplitStyle(nextSplit, broadcast = true) {
    state.splitStyle = nextSplit;
    dom.splitViewfinder.setAttribute('data-split', nextSplit);

    dom.splitStyleGroup.querySelectorAll('[data-split]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.split === nextSplit);
    });
    dom.studioSplitSelector.querySelectorAll('[data-studio-split]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.studioSplit === nextSplit);
    });

    dom.localPaneBadge.textContent = nextSplit === 'alternate' ? 'you · 1,3' : 'you';
    dom.remotePaneBadge.textContent = nextSplit === 'alternate' ? 'friend · 2,4' : 'friend';
    if (dom.activeSplitLabel) {
      dom.activeSplitLabel.textContent = nextSplit === 'side' ? 'side' : nextSplit === 'stack' ? 'stack' : 'alt';
    }

    updateViewfinderAspectForMobile();

    if (broadcast && state.p2p.connected) {
      sendPeerMessage({ type: 'sync_booth', layout: state.layout, splitStyle: state.splitStyle });
    }

    invalidateCanvasCache();
    renderFilmTray();
    renderStudioCanvas();
  }

  function updateViewfinderAspectForMobile() {
    const isMobileStack = state.mode === 'together' && state.splitStyle === 'stack';
    dom.viewfinderWrap.classList.toggle('is-mobile-stack', isMobileStack);
  }

  function updateTogetherBadges() {
    const linked = state.p2p.connected;
    dom.statusLamp.classList.toggle('is-linked', linked);
    dom.privacyBadge.classList.toggle('is-p2p', linked);
    dom.privacyBadgeText.textContent = linked ? 'private p2p · zero cloud' : 'local only';
    dom.togetherRoomPill.classList.toggle('is-linked', linked);
    dom.togetherRoomPillText.textContent = linked
      ? `linked · ${state.p2p.roomCode || 'direct'}`
      : state.p2p.droppedRoom && state.p2p.lastRoomCode
        ? 'reconnect'
        : state.p2p.roomCode
          ? `room ${state.p2p.roomCode}`
          : 'invite friend';

    dom.togetherModalBtnLabel.textContent = linked ? '☞ room info' : '☞ invite / join';
    dom.waitingFriendOverlay.classList.toggle('is-hidden', linked);
    dom.syncStyleBtn.classList.toggle('is-hidden', !linked);
    dom.micToggleBtn.classList.toggle('is-hidden', !linked);
    dom.peerConnectedView.classList.toggle('is-hidden', !linked);
    dom.peerSetupView.classList.toggle('is-hidden', linked);

    const showReconnect = !linked && state.p2p.droppedRoom && Boolean(state.p2p.lastRoomCode);
    dom.reconnectBanner.classList.toggle('is-hidden', !showReconnect);
    if (showReconnect) {
      dom.reconnectBannerText.textContent = `disconnected · room ${state.p2p.lastRoomCode}`;
    }

    updateMicButtonUI();

    if (linked) {
      dom.connectedRoomLabel.textContent = state.p2p.roomCode ? `room: ${state.p2p.roomCode}` : 'direct zero-server session';
      dom.connectedMethodLabel.textContent =
        state.p2p.method === 'manual'
          ? 'zero-server manual webrtc · encrypted device-to-device'
          : 'encrypted peer-to-peer webrtc · zero cloud storage';
      setBoothStatus('linked · p2p', 'ready');
    }
  }

  function updateMicButtonUI() {
    if (!dom.micToggleBtn) return;
    dom.micToggleBtn.textContent = state.micEnabled ? 'mic live' : 'mic off';
    dom.micToggleBtn.classList.toggle('is-mic-live', state.micEnabled);
  }

  function stopVoiceMic() {
    if (state.micStream) {
      state.micStream.getTracks().forEach((t) => t.stop());
      state.micStream = null;
    }
    if (state.p2p.voiceCall) {
      try { state.p2p.voiceCall.close(); } catch (_) {}
      state.p2p.voiceCall = null;
    }
    if (dom.remoteVoiceAudio) {
      dom.remoteVoiceAudio.srcObject = null;
    }
    state.micEnabled = false;
    updateMicButtonUI();
  }

  function createSilentAudioTrack() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      const ctx = new AudioCtx();
      const dst = ctx.createMediaStreamDestination();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(gain);
      gain.connect(dst);
      osc.start();
      const track = dst.stream.getAudioTracks()[0];
      track.enabled = false;
      state.p2p.manualSilentTrack = track;
      return track;
    } catch (_) {
      return null;
    }
  }

  async function toggleVoiceMic() {
    if (!state.p2p.connected) return;
    SoundFX.unlock();

    // If mic already acquired, simply toggle track.enabled instantly
    if (state.micStream) {
      state.micEnabled = !state.micEnabled;
      state.micStream.getAudioTracks().forEach((t) => {
        t.enabled = state.micEnabled;
      });
      updateMicButtonUI();
      showToast(state.micEnabled ? 'mic live with partner' : 'mic muted');
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast('microphone unavailable in this browser');
      return;
    }

    try {
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false
      });
      state.micStream = micStream;
      state.micEnabled = true;
      updateMicButtonUI();

      if (state.p2p.method === 'peerjs' && state.p2p.peer && state.p2p.partnerPeerId) {
        const vCall = state.p2p.peer.call(state.p2p.partnerPeerId, micStream, { metadata: { kind: 'voice' } });
        if (vCall) {
          state.p2p.voiceCall = vCall;
          vCall.on('stream', (remoteAudio) => {
            dom.remoteVoiceAudio.srcObject = remoteAudio;
            dom.remoteVoiceAudio.play().catch(() => {});
          });
        }
      } else if (state.p2p.method === 'manual' && state.p2p.manualPc) {
        const audioTrack = micStream.getAudioTracks()[0];
        const sender = state.p2p.manualPc.getSenders().find((s) => s.track && s.track.kind === 'audio');
        if (sender && audioTrack) {
          await sender.replaceTrack(audioTrack);
        }
      }
      showToast('mic live with partner');
    } catch (_) {
      state.micEnabled = false;
      updateMicButtonUI();
      showToast('microphone permission denied');
    }
  }

  function renderRoomQrCode(text) {
    if (!dom.roomQrCanvas || !dom.roomQrWrap) return;
    if (typeof window.qrcode !== 'function' || !text) {
      dom.roomQrWrap.classList.add('is-hidden');
      return;
    }
    try {
      const qr = window.qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      const count = qr.getModuleCount();
      const canvas = dom.roomQrCanvas;
      const size = 224;
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#FAF8F2';
      ctx.fillRect(0, 0, size, size);

      const quiet = 2;
      const cell = size / (count + quiet * 2);
      ctx.fillStyle = '#122116';
      for (let r = 0; r < count; r++) {
        for (let c = 0; c < count; c++) {
          if (qr.isDark(r, c)) {
            ctx.fillRect(
              Math.floor((c + quiet) * cell),
              Math.floor((r + quiet) * cell),
              Math.ceil(cell),
              Math.ceil(cell)
            );
          }
        }
      }
      dom.roomQrWrap.classList.remove('is-hidden');
    } catch (_) {
      dom.roomQrWrap.classList.add('is-hidden');
    }
  }

  function openTogetherModal() {
    dom.peerJsUnavailableNotice.classList.toggle('is-hidden', typeof window.Peer !== 'undefined');
    updateTogetherBadges();
    dom.togetherModal.classList.remove('is-hidden');
  }

  function closeTogetherModal() {
    dom.togetherModal.classList.add('is-hidden');
  }

  function attachRemoteStream(stream) {
    state.remoteStream = stream;
    dom.remoteVideo.srcObject = stream;
    dom.remoteVideo.play().catch(() => {});
    dom.waitingFriendOverlay.classList.add('is-hidden');
  }

  function onPeerLinkEstablished(method, roomCode) {
    state.p2p.connected = true;
    state.p2p.method = method;
    state.p2p.roomCode = roomCode;
    state.p2p.droppedRoom = false;
    if (method === 'peerjs' && roomCode) {
      state.p2p.lastRoomCode = roomCode;
      state.p2p.lastWasHost = state.p2p.isHost;
    }
    updateTogetherBadges();
    closeTogetherModal();
    SoundFX.playBeep(true);
    showToast('friend joined via private p2p');

    sendPeerMessage({
      type: 'hello',
      layout: state.layout,
      splitStyle: state.splitStyle
    });
  }

  function sendPeerMessage(payload) {
    if (!state.p2p.connected) return;
    try {
      if (state.p2p.method === 'peerjs' && state.p2p.dataConn && state.p2p.dataConn.open) {
        state.p2p.dataConn.send(payload);
      } else if (state.p2p.method === 'manual' && state.p2p.manualDc && state.p2p.manualDc.readyState === 'open') {
        state.p2p.manualDc.send(JSON.stringify(payload));
      }
    } catch (_) {
      // Ignore transient send error
    }
  }

  function sendFrameToPartner(slotIndex, canvas) {
    if (!state.p2p.connected || !canvas) return;
    // Resize to max 960px & encode JPEG 0.84 for fast P2P transfer
    const maxSide = 960;
    const scale = Math.min(1, maxSide / Math.max(canvas.width, canvas.height));
    const tmp = document.createElement('canvas');
    tmp.width = Math.round(canvas.width * scale);
    tmp.height = Math.round(canvas.height * scale);
    tmp.getContext('2d').drawImage(canvas, 0, 0, tmp.width, tmp.height);

    const dataUrl = tmp.toDataURL('image/jpeg', 0.84);
    const transferId = uid();
    const totalChunks = Math.ceil(dataUrl.length / CHUNK_SIZE);

    sendPeerMessage({ type: 'frame_start', transferId, slotIndex, totalChunks });
    for (let i = 0; i < totalChunks; i++) {
      sendPeerMessage({
        type: 'frame_chunk',
        transferId,
        index: i,
        data: dataUrl.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE)
      });
    }
    sendPeerMessage({ type: 'frame_end', transferId });
  }

  async function handlePeerMessage(msg) {
    if (!msg || typeof msg !== 'object') return;

    switch (msg.type) {
      case 'hello':
        if (!state.p2p.isHost && msg.layout && LAYOUTS[msg.layout]) {
          setLayout(msg.layout, false);
        }
        if (!state.p2p.isHost && msg.splitStyle) {
          setSplitStyle(msg.splitStyle, false);
        }
        break;

      case 'sync_booth':
        if (msg.layout && LAYOUTS[msg.layout] && msg.layout !== state.layout) {
          setLayout(msg.layout, false);
        }
        if (msg.splitStyle && msg.splitStyle !== state.splitStyle) {
          setSplitStyle(msg.splitStyle, false);
        }
        break;

      case 'capture_trigger':
        if (msg.layout && LAYOUTS[msg.layout]) setLayout(msg.layout, false);
        if (msg.splitStyle) setSplitStyle(msg.splitStyle, false);
        if (state.view === 'studio') switchView('booth');
        executeCaptureSequence({
          fromRemote: true,
          timerMode: msg.timerMode || state.timerMode,
          retakeSlot: msg.retakeSlot !== undefined ? msg.retakeSlot : null,
          poses: Array.isArray(msg.poses) ? msg.poses : null
        });
        break;

      case 'clear_roll':
        if (state.isCapturing) abortCapture();
        state.slots = [null, null, null, null];
        clearRetakeMode();
        invalidateCanvasCache();
        renderFilmTray();
        if (state.view === 'studio') switchView('booth');
        showToast('partner cleared the film roll');
        break;

      case 'frame_start':
        state.p2p.incomingFrames.set(msg.transferId, {
          slotIndex: msg.slotIndex,
          totalChunks: msg.totalChunks,
          chunks: new Array(msg.totalChunks)
        });
        break;

      case 'frame_chunk': {
        const rec = state.p2p.incomingFrames.get(msg.transferId);
        if (rec) rec.chunks[msg.index] = msg.data;
        break;
      }

      case 'frame_end': {
        const rec = state.p2p.incomingFrames.get(msg.transferId);
        state.p2p.incomingFrames.delete(msg.transferId);
        if (!rec) break;
        const fullUrl = rec.chunks.join('');
        try {
          const crispRemote = await loadDataUrlToCanvas(fullUrl);
          const idx = rec.slotIndex;
          if (!state.slots[idx]) {
            state.slots[idx] = {
              id: uid(),
              local: captureVideoFrameToCanvas(dom.localVideo, state.mirror) || makeFallbackCanvas('YOU'),
              remote: crispRemote,
              mode: 'together'
            };
          } else {
            state.slots[idx] = {
              ...state.slots[idx],
              id: uid(),
              remote: crispRemote,
              mode: 'together'
            };
          }
          invalidateCanvasCache();
          renderFilmTray();
          renderStudioCanvas();
        } catch (_) {
          // Keep provisional live frame
        }
        break;
      }

      case 'sync_style': {
        if (msg.layout && LAYOUTS[msg.layout]) setLayout(msg.layout, false);
        if (msg.splitStyle) setSplitStyle(msg.splitStyle, false);
        if (msg.frameColorId) state.frameColorId = msg.frameColorId;
        if (msg.framePatternId) state.framePatternId = msg.framePatternId;
        if (typeof msg.caption === 'string') {
          state.caption = msg.caption;
          if (dom.liveStripCaption) dom.liveStripCaption.textContent = (state.caption || "snapmatic '26").toLowerCase();
        }
        if (msg.captionFont) state.captionFont = msg.captionFont;
        if (msg.filterId) setFilter(msg.filterId);
        if (typeof msg.filterStrength === 'number') state.filterStrength = msg.filterStrength;
        if (typeof msg.exposure === 'number') setExposure(msg.exposure);
        if (typeof msg.showDateStamp === 'boolean') state.showDateStamp = msg.showDateStamp;
        if (typeof msg.showGrain === 'boolean') state.showGrain = msg.showGrain;
        if (typeof msg.showVignette === 'boolean') state.showVignette = msg.showVignette;
        if (typeof msg.showLightLeaks === 'boolean') state.showLightLeaks = msg.showLightLeaks;

        const cfg = getLayoutConfig();
        if (Array.isArray(msg.stickers)) {
          state.stickers = msg.stickers.map((s) => ({
            id: uid(),
            packId: s.packId,
            customText: s.customText || null,
            w: s.w || 100,
            h: s.h || 100,
            x: (s.nx || 0.5) * cfg.width,
            y: (s.ny || 0.5) * cfg.height,
            scale: s.scale || 1,
            rotation: s.rotation || 0
          }));
          state.selectedStickerId = null;
        }
        if (Array.isArray(msg.doodles)) {
          state.doodles = msg.doodles.map((d) => ({
            color: d.color,
            size: d.size,
            points: (d.pts || []).map(([nx, ny]) => ({ x: nx * cfg.width, y: ny * cfg.height }))
          }));
        }

        invalidateCanvasCache();
        syncStudioControlsUI();
        renderStudioCanvas();
        showToast('synced frame, stickers & doodles from partner');
        break;
      }

      case 'bye':
        state.p2p.droppedRoom = false;
        state.p2p.lastRoomCode = null;
        disconnectPeer(false, false);
        showToast('partner left the booth');
        break;
    }
  }

  function cleanupP2PObjects() {
    stopVoiceMic();
    if (state.p2p.mediaCall) {
      try { state.p2p.mediaCall.close(); } catch (_) {}
    }
    if (state.p2p.dataConn) {
      try { state.p2p.dataConn.close(); } catch (_) {}
    }
    if (state.p2p.peer) {
      try { state.p2p.peer.destroy(); } catch (_) {}
    }
    if (state.p2p.manualDc) {
      try { state.p2p.manualDc.close(); } catch (_) {}
    }
    if (state.p2p.manualPc) {
      try { state.p2p.manualPc.close(); } catch (_) {}
    }
    if (state.p2p.manualSilentTrack) {
      try { state.p2p.manualSilentTrack.stop(); } catch (_) {}
    }

    state.p2p.connected = false;
    state.p2p.method = null;
    state.p2p.roomCode = null;
    state.p2p.isHost = false;
    state.p2p.partnerPeerId = null;
    state.p2p.peer = null;
    state.p2p.dataConn = null;
    state.p2p.mediaCall = null;
    state.p2p.voiceCall = null;
    state.p2p.manualPc = null;
    state.p2p.manualDc = null;
    state.p2p.manualSilentTrack = null;
    state.p2p.incomingFrames.clear();

    if (dom.remoteVideo) {
      dom.remoteVideo.srcObject = null;
    }
    state.remoteStream = null;
  }

  function disconnectPeer(notifyRemote = true, unexpectedDrop = false) {
    if (notifyRemote && state.p2p.connected) {
      sendPeerMessage({ type: 'bye' });
    }
    const hadRoom = state.p2p.lastRoomCode;
    cleanupP2PObjects();
    if (unexpectedDrop && hadRoom) {
      state.p2p.droppedRoom = true;
    } else if (notifyRemote) {
      state.p2p.droppedRoom = false;
      state.p2p.lastRoomCode = null;
    }
    dom.hostRoomBox.classList.add('is-hidden');
    dom.manualOfferSection.classList.add('is-hidden');
    dom.manualAnswerSection.classList.add('is-hidden');
    dom.joinStatusMsg.textContent = '';
    dom.manualStatusMsg.textContent = '';
    updateTogetherBadges();
    if (state.cameraReady) setBoothStatus('ready', 'ready');
  }

  function reconnectLastRoom() {
    const code = state.p2p.lastRoomCode;
    if (!code) return;
    state.p2p.droppedRoom = false;
    if (state.p2p.lastWasHost) {
      hostInstantRoom(code);
    } else {
      dom.joinCodeInput.value = code;
      joinInstantRoom(code);
    }
  }

  /* ---- P2P Method 1: Instant Room Code (PeerJS Ephemeral Signaling) ---- */
  function wirePeerJsDataConn(conn, roomCode) {
    state.p2p.dataConn = conn;
    state.p2p.partnerPeerId = conn.peer;
    conn.on('open', () => {
      onPeerLinkEstablished('peerjs', roomCode);
    });
    conn.on('data', (data) => {
      handlePeerMessage(data);
    });
    conn.on('close', () => {
      if (state.p2p.connected) {
        disconnectPeer(false, true);
        showToast('partner disconnected — tap reconnect');
      }
    });
    conn.on('error', () => {
      dom.joinStatusMsg.textContent = 'connection interrupted — try reconnect or manual mode';
    });
  }

  function wirePeerJsMediaCall(call) {
    state.p2p.mediaCall = call;
    call.on('stream', (remoteStream) => {
      attachRemoteStream(remoteStream);
    });
    call.on('close', () => {
      dom.remoteVideo.srcObject = null;
    });
  }

  function handleIncomingPeerJsCall(call) {
    if (call.metadata && call.metadata.kind === 'voice') {
      call.answer(state.micStream || undefined);
      state.p2p.voiceCall = call;
      call.on('stream', (remoteAudio) => {
        if (dom.remoteVoiceAudio) {
          dom.remoteVoiceAudio.srcObject = remoteAudio;
          dom.remoteVoiceAudio.play().catch(() => {});
        }
        showToast('partner voice mic is live');
      });
      return;
    }
    const stream = getOutgoingStream();
    if (stream) call.answer(stream);
    else call.answer();
    wirePeerJsMediaCall(call);
  }

  function hostInstantRoom(reuseCode = null) {
    if (typeof window.Peer === 'undefined') {
      dom.peerJsUnavailableNotice.classList.remove('is-hidden');
      showToast('instant room unavailable — switch to zero-server manual');
      return;
    }

    disconnectPeer(false, false);
    const code = reuseCode || generateRoomCode();
    state.p2p.isHost = true;
    state.p2p.roomCode = code;
    state.p2p.lastRoomCode = code;
    state.p2p.lastWasHost = true;
    state.p2p.droppedRoom = false;

    dom.hostRoomBox.classList.remove('is-hidden');
    dom.hostRoomCodeDisplay.textContent = code;
    dom.hostWaitingStatus.textContent = 'opening private room…';
    renderRoomQrCode(getInviteLinkUrl());

    const peer = new window.Peer(PEER_PREFIX + code, {
      config: { iceServers: ICE_SERVERS }
    });
    state.p2p.peer = peer;

    peer.on('open', () => {
      dom.hostWaitingStatus.textContent = 'ready — scan qr or share link with friend';
      renderRoomQrCode(getInviteLinkUrl());
      updateTogetherBadges();
    });

    peer.on('connection', (conn) => {
      wirePeerJsDataConn(conn, code);
    });

    peer.on('call', handleIncomingPeerJsCall);

    peer.on('error', (err) => {
      dom.hostWaitingStatus.textContent =
        err && err.type === 'unavailable-id'
          ? 'code busy — tap create room again'
          : 'could not reach broker — try zero-server manual';
    });
  }

  function joinInstantRoom(rawCode) {
    if (typeof window.Peer === 'undefined') {
      dom.peerJsUnavailableNotice.classList.remove('is-hidden');
      showToast('instant room unavailable — switch to zero-server manual');
      return;
    }

    const code = (rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 4) {
      dom.joinStatusMsg.textContent = 'enter a valid 6-char room code';
      return;
    }

    disconnectPeer(false, false);
    state.p2p.isHost = false;
    state.p2p.roomCode = code;
    state.p2p.lastRoomCode = code;
    state.p2p.lastWasHost = false;
    state.p2p.droppedRoom = false;
    dom.joinStatusMsg.textContent = `connecting to room ${code}…`;

    const peer = new window.Peer({
      config: { iceServers: ICE_SERVERS }
    });
    state.p2p.peer = peer;

    peer.on('open', () => {
      const hostId = PEER_PREFIX + code;
      state.p2p.partnerPeerId = hostId;
      const conn = peer.connect(hostId, { reliable: true });
      wirePeerJsDataConn(conn, code);

      const stream = getOutgoingStream();
      if (stream) {
        const call = peer.call(hostId, stream);
        if (call) wirePeerJsMediaCall(call);
      }
    });

    peer.on('call', handleIncomingPeerJsCall);

    peer.on('error', (err) => {
      dom.joinStatusMsg.textContent =
        err && err.type === 'peer-unavailable'
          ? `room ${code} not found — check code or ask host to stay open`
          : 'p2p connection failed — try zero-server manual';
    });
  }

  function getInviteLinkUrl() {
    const base = window.location.origin + window.location.pathname;
    if (window.location.protocol === 'file:') {
      return `Open SNAPMATIC on HTTPS and enter Room Code: ${state.p2p.roomCode}`;
    }
    return `${base}?room=${encodeURIComponent(state.p2p.roomCode)}`;
  }

  /* ---- P2P Method 2: Pure Zero-Server Manual WebRTC Handshake ---- */
  function waitForIceComplete(pc, timeoutMs = 2800) {
    return new Promise((resolve) => {
      if (pc.iceGatheringState === 'complete') {
        resolve();
        return;
      }
      const timer = setTimeout(() => {
        pc.removeEventListener('icegatheringstatechange', onChange);
        resolve();
      }, timeoutMs);
      function onChange() {
        if (pc.iceGatheringState === 'complete') {
          clearTimeout(timer);
          pc.removeEventListener('icegatheringstatechange', onChange);
          resolve();
        }
      }
      pc.addEventListener('icegatheringstatechange', onChange);
    });
  }

  function encodeSdp(desc) {
    const json = JSON.stringify({ t: desc.type, s: desc.sdp });
    return btoa(unescape(encodeURIComponent(json)));
  }

  function decodeSdp(encoded) {
    const json = decodeURIComponent(escape(atob(encoded.trim())));
    const obj = JSON.parse(json);
    if (!obj.t || !obj.s) throw new Error('Invalid code');
    return { type: obj.t, sdp: obj.s };
  }

  function createManualPeerConnection() {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const stream = getOutgoingStream();
    if (stream) {
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    }
    // Pre-negotiate a silent audio slot (zero mic prompt!) so 1-tap mic toggle works with zero renegotiation
    const silentTrack = createSilentAudioTrack();
    if (silentTrack) {
      pc.addTrack(silentTrack, new MediaStream([silentTrack]));
    }
    pc.ontrack = (ev) => {
      if (ev.track && ev.track.kind === 'audio' && dom.remoteVoiceAudio) {
        const audioStream = (ev.streams && ev.streams[0]) || new MediaStream([ev.track]);
        dom.remoteVoiceAudio.srcObject = audioStream;
        dom.remoteVoiceAudio.play().catch(() => {});
        return;
      }
      if (ev.streams && ev.streams[0]) {
        attachRemoteStream(ev.streams[0]);
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        if (state.p2p.connected) {
          disconnectPeer(false, false);
          showToast('manual p2p connection closed');
        }
      }
    };
    return pc;
  }

  function wireManualDataChannel(dc) {
    state.p2p.manualDc = dc;
    dc.onopen = () => {
      onPeerLinkEstablished('manual', 'DIRECT');
    };
    dc.onmessage = (ev) => {
      try {
        handlePeerMessage(JSON.parse(ev.data));
      } catch (_) {}
    };
    dc.onclose = () => {
      if (state.p2p.connected) {
        disconnectPeer(false);
        showToast('Partner disconnected.');
      }
    };
  }

  async function startManualHost() {
    disconnectPeer(false);
    state.p2p.isHost = true;
    dom.manualStatusMsg.textContent = 'Generating zero-server Invite Code…';

    try {
      const pc = createManualPeerConnection();
      state.p2p.manualPc = pc;
      const dc = pc.createDataChannel('snapmatic', { ordered: true });
      wireManualDataChannel(dc);

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitForIceComplete(pc);

      dom.manualOfferOutput.value = encodeSdp(pc.localDescription);
      dom.manualOfferSection.classList.remove('is-hidden');
      dom.manualStatusMsg.textContent = 'Invite Code ready! Send it to your friend, then paste their Reply Code below.';
    } catch (_) {
      dom.manualStatusMsg.textContent = 'Could not create manual invite code.';
    }
  }

  async function applyManualAnswer() {
    const raw = dom.manualAnswerInput.value.trim();
    if (!raw || !state.p2p.manualPc) {
      dom.manualStatusMsg.textContent = 'Generate an Invite Code first, then paste the Reply Code.';
      return;
    }
    try {
      const desc = decodeSdp(raw);
      await state.p2p.manualPc.setRemoteDescription(desc);
      dom.manualStatusMsg.textContent = 'Establishing direct encrypted P2P link…';
    } catch (_) {
      dom.manualStatusMsg.textContent = 'Invalid Reply Code — make sure the entire text was copied.';
    }
  }

  async function createManualAnswer() {
    const raw = dom.manualGuestOfferInput.value.trim();
    if (!raw) {
      dom.manualStatusMsg.textContent = 'Paste the Host Invite Code first.';
      return;
    }
    disconnectPeer(false);
    state.p2p.isHost = false;
    dom.manualStatusMsg.textContent = 'Creating zero-server Reply Code…';

    try {
      const pc = createManualPeerConnection();
      state.p2p.manualPc = pc;
      pc.ondatachannel = (ev) => wireManualDataChannel(ev.channel);

      const offerDesc = decodeSdp(raw);
      await pc.setRemoteDescription(offerDesc);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await waitForIceComplete(pc);

      dom.manualAnswerOutput.value = encodeSdp(pc.localDescription);
      dom.manualAnswerSection.classList.remove('is-hidden');
      dom.manualStatusMsg.textContent = 'Send this Reply Code back to the Host to finish connecting!';
    } catch (_) {
      dom.manualStatusMsg.textContent = 'Invalid Invite Code — make sure you copied the whole text.';
    }
  }

  /* ==================== DOCK POPOVERS & STATE SYNC ==================== */
  function closeAllPopovers() {
    document.querySelectorAll('.dock-popover').forEach((p) => p.classList.add('is-hidden'));
    document.querySelectorAll('[data-popover-trigger]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  }

  function togglePopover(popoverId, triggerBtn) {
    const target = document.getElementById(popoverId);
    if (!target) return;
    const wasOpen = !target.classList.contains('is-hidden');
    closeAllPopovers();
    if (!wasOpen) {
      target.classList.remove('is-hidden');
      if (triggerBtn) triggerBtn.setAttribute('aria-expanded', 'true');
    }
  }

  function setLayout(nextLayout, broadcast = true) {
    if (!LAYOUTS[nextLayout]) return;
    state.layout = nextLayout;

    dom.layoutSelector.querySelectorAll('[data-layout]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.layout === nextLayout);
    });
    dom.studioLayoutSelector.querySelectorAll('[data-studio-layout]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.studioLayout === nextLayout);
    });
    if (dom.activeLayoutLabel) {
      dom.activeLayoutLabel.textContent = LAYOUTS[nextLayout].name.toLowerCase();
    }

    if (broadcast && state.p2p.connected) {
      sendPeerMessage({ type: 'sync_booth', layout: state.layout, splitStyle: state.splitStyle });
    }

    invalidateCanvasCache();
    renderFilmTray();
    renderStudioCanvas();
  }

  function applyLiveVideoFilterCss() {
    const css = getLiveCssFilter();
    dom.localVideo.style.filter = css;
    dom.remoteVideo.style.filter = css;
    if (dom.filmSlotsContainer) {
      dom.filmSlotsContainer.querySelectorAll('.film-slot img').forEach((img) => {
        img.style.filter = css;
      });
    }
  }

  function setExposure(val) {
    state.exposure = Math.max(-35, Math.min(45, Number(val) || 0));
    const display = state.exposure > 0 ? `+${state.exposure}` : String(state.exposure);
    if (dom.boothExposureSlider) dom.boothExposureSlider.value = String(state.exposure);
    if (dom.boothExposureValue) dom.boothExposureValue.textContent = display;
    if (dom.studioExposureSlider) dom.studioExposureSlider.value = String(state.exposure);
    if (dom.studioExposureValue) dom.studioExposureValue.textContent = display;

    applyLiveVideoFilterCss();
    invalidateCanvasCache();
    renderStudioCanvas();
  }

  function setFilter(filterId) {
    state.filterId = filterId;
    const f = getFilterConfig(filterId);

    applyLiveVideoFilterCss();
    if (dom.activeFilterLabel) {
      dom.activeFilterLabel.textContent = f.name.toLowerCase();
    }

    document.querySelectorAll('[data-filter-id]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.filterId === filterId);
    });

    invalidateCanvasCache();
    renderStudioCanvas();
  }

  function updateMirrorUI() {
    dom.localVideo.classList.toggle('is-mirrored', state.mirror);
    dom.mirrorToggleBtn.classList.toggle('is-active', state.mirror);
  }

  function syncStudioControlsUI() {
    dom.studioLayoutSelector.querySelectorAll('[data-studio-layout]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.studioLayout === state.layout);
    });

    const hasRemoteFrames = state.slots.some((s) => s && s.remote);
    dom.studioTogetherSplitWrap.classList.toggle('is-hidden', !hasRemoteFrames);
    dom.studioSplitSelector.querySelectorAll('[data-studio-split]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.studioSplit === state.splitStyle);
    });

    dom.frameColorSwatches.querySelectorAll('[data-color-id]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.colorId === state.frameColorId);
    });
    dom.framePatternList.querySelectorAll('[data-pattern-id]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.patternId === state.framePatternId);
    });
    dom.captionInput.value = state.caption;
    dom.captionFontSelector.querySelectorAll('[data-font]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.font === state.captionFont);
    });
    dom.dateStampToggle.checked = state.showDateStamp;
    dom.grainToggle.checked = state.showGrain;
    dom.vignetteToggle.checked = state.showVignette;
    if (dom.lightLeakToggle) dom.lightLeakToggle.checked = state.showLightLeaks;

    dom.filterStrengthSlider.value = String(state.filterStrength);
    dom.filterStrengthValue.textContent = `${state.filterStrength}%`;
    const expStr = state.exposure > 0 ? `+${state.exposure}` : String(state.exposure);
    if (dom.studioExposureSlider) dom.studioExposureSlider.value = String(state.exposure);
    if (dom.studioExposureValue) dom.studioExposureValue.textContent = expStr;
    if (dom.boothExposureSlider) dom.boothExposureSlider.value = String(state.exposure);
    if (dom.boothExposureValue) dom.boothExposureValue.textContent = expStr;

    dom.shareStripLabel.textContent = navigator.share ? 'share' : 'copy';
    updateSelectedStickerBar();
  }

  function populateDynamicControls() {
    // 1) Filter pills (Booth & Studio)
    [dom.boothFilterList, dom.studioFilterList].forEach((container) => {
      container.innerHTML = '';
      FILTERS.forEach((f) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'filter-chip' + (f.id === state.filterId ? ' is-active' : '');
        btn.dataset.filterId = f.id;
        btn.innerHTML = `<span class="filter-dot" style="background:${f.dot}"></span><span>${f.name.toLowerCase()}</span>`;
        btn.addEventListener('click', () => {
          setFilter(f.id);
          closeAllPopovers();
        });
        container.appendChild(btn);
      });
    });

    // 2) Frame color swatches
    dom.frameColorSwatches.innerHTML = '';
    FRAME_COLORS.forEach((c) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'color-swatch' + (c.id === state.frameColorId ? ' is-active' : '');
      btn.dataset.colorId = c.id;
      btn.style.background = c.bg;
      btn.title = c.name;
      btn.setAttribute('aria-label', c.name);
      btn.addEventListener('click', () => {
        state.frameColorId = c.id;
        invalidateCanvasCache();
        syncStudioControlsUI();
        renderStudioCanvas();
      });
      dom.frameColorSwatches.appendChild(btn);
    });

    // 3) Frame patterns
    dom.framePatternList.innerHTML = '';
    FRAME_PATTERNS.forEach((p) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pattern-btn' + (p.id === state.framePatternId ? ' is-active' : '');
      btn.dataset.patternId = p.id;
      btn.textContent = p.name;
      btn.addEventListener('click', () => {
        state.framePatternId = p.id;
        invalidateCanvasCache();
        syncStudioControlsUI();
        renderStudioCanvas();
      });
      dom.framePatternList.appendChild(btn);
    });

    // 4) Stickers pack
    dom.stickerGrid.innerHTML = '';
    STICKER_PACK.forEach((s) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sticker-tile';
      if (s.badge) {
        btn.innerHTML = `<span class="sticker-tile-badge">${s.badge}</span>`;
      } else {
        btn.innerHTML = `<span class="sticker-tile-icon">${s.preview}</span><span>${s.label}</span>`;
      }
      btn.addEventListener('click', () => addStickerToStrip(s.id, null));
      dom.stickerGrid.appendChild(btn);
    });

    // 5) Doodle ink swatches
    dom.doodleColorSwatches.innerHTML = '';
    DOODLE_COLORS.forEach((c) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'color-swatch' + (c.hex === state.doodleColor ? ' is-active' : '');
      btn.style.background = c.hex;
      btn.title = c.name;
      btn.setAttribute('aria-label', c.name);
      btn.addEventListener('click', () => {
        state.doodleColor = c.hex;
        dom.doodleColorSwatches.querySelectorAll('.color-swatch').forEach((el) => el.classList.remove('is-active'));
        btn.classList.add('is-active');
        setDoodleMode(true);
      });
      dom.doodleColorSwatches.appendChild(btn);
    });
  }

  /* ==================== EVENT BINDINGS ==================== */
  function bindEvents() {
    // Mode Switcher & Dock Popovers
    dom.modeSoloBtn.addEventListener('click', () => setMode('solo'));
    dom.modeTogetherBtn.addEventListener('click', () => setMode('together'));
    if (dom.dockTogetherQuickBtn) {
      dom.dockTogetherQuickBtn.addEventListener('click', () => {
        closeAllPopovers();
        setMode('together');
      });
    }

    document.querySelectorAll('[data-popover-trigger]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        togglePopover(btn.dataset.popoverTrigger, btn);
      });
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.popover-anchor')) {
        closeAllPopovers();
      }
    });

    // Sound Toggle
    dom.soundToggleBtn.addEventListener('click', () => {
      state.soundEnabled = !state.soundEnabled;
      dom.soundIconOn.classList.toggle('is-hidden', !state.soundEnabled);
      dom.soundIconOff.classList.toggle('is-hidden', state.soundEnabled);
      if (state.soundEnabled) SoundFX.playBeep(false);
      showToast(state.soundEnabled ? 'Booth sounds ON' : 'Booth sounds muted');
    });

    // Camera Utilities & Optional Voice Mic
    if (dom.micToggleBtn) {
      dom.micToggleBtn.addEventListener('click', toggleVoiceMic);
    }
    dom.flipCamBtn.addEventListener('click', () => {
      const next = state.facingMode === 'user' ? 'environment' : 'user';
      startCamera(next);
    });

    dom.mirrorToggleBtn.addEventListener('click', () => {
      state.mirror = !state.mirror;
      updateMirrorUI();
    });

    dom.retryCameraBtn.addEventListener('click', () => startCamera(state.facingMode));
    dom.fallbackUploadBtn.addEventListener('click', () => {
      state.uploadTargetSlotIndex = null;
      dom.photoFileInput.click();
    });

    // Shutter & Uploads
    dom.shutterBtn.addEventListener('click', () => executeCaptureSequence());
    dom.uploadPhotosBtn.addEventListener('click', () => {
      state.uploadTargetSlotIndex = null;
      dom.photoFileInput.click();
    });
    dom.photoFileInput.addEventListener('change', (e) => {
      handleFilesUploaded(e.target.files, null);
      e.target.value = '';
    });
    dom.slotFileInput.addEventListener('change', (e) => {
      const target = state.uploadTargetSlotIndex;
      state.uploadTargetSlotIndex = null;
      handleFilesUploaded(e.target.files, target);
      e.target.value = '';
    });

    // Drag & drop photo upload directly onto viewfinder
    dom.viewfinderWrap.addEventListener('dragover', (e) => e.preventDefault());
    dom.viewfinderWrap.addEventListener('drop', (e) => {
      e.preventDefault();
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        handleFilesUploaded(e.dataTransfer.files, null);
      }
    });

    // Retake cancel, mobile slot bar & Film roll actions
    dom.cancelRetakeBtn.addEventListener('click', clearRetakeMode);
    if (dom.slotBarRetakeBtn) {
      dom.slotBarRetakeBtn.addEventListener('click', () => {
        const idx = state.selectedSlotBarIndex;
        closeSlotActionBar();
        if (idx !== null) enterRetakeMode(idx);
      });
    }
    if (dom.slotBarReplaceBtn) {
      dom.slotBarReplaceBtn.addEventListener('click', () => {
        const idx = state.selectedSlotBarIndex;
        closeSlotActionBar();
        if (idx !== null) {
          state.uploadTargetSlotIndex = idx;
          dom.slotFileInput.click();
        }
      });
    }
    if (dom.slotBarCloseBtn) {
      dom.slotBarCloseBtn.addEventListener('click', closeSlotActionBar);
    }
    dom.clearRollBtn.addEventListener('click', () => {
      if (state.isCapturing) abortCapture();
      state.slots = [null, null, null, null];
      closeSlotActionBar();
      clearRetakeMode();
      invalidateCanvasCache();
      renderFilmTray();
      if (state.mode === 'together' && state.p2p.connected) {
        sendPeerMessage({ type: 'clear_roll' });
      }
      showToast('film roll cleared');
    });
    dom.developStripBtn.addEventListener('click', () => openPrintRevealAndStudio());

    // Layout & Timer Selectors
    dom.layoutSelector.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-layout]');
      if (!btn || state.isCapturing) return;
      setLayout(btn.dataset.layout);
      closeAllPopovers();
    });

    dom.timerSelector.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-timer]');
      if (!btn || state.isCapturing) return;
      state.timerMode = btn.dataset.timer;
      dom.timerSelector.querySelectorAll('[data-timer]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.timer === state.timerMode);
      });
      if (dom.activeTimerLabel) {
        dom.activeTimerLabel.textContent =
          state.timerMode === 'auto3' ? '3s auto' : state.timerMode === 'auto5' ? '5s auto' : 'manual';
      }
      updateShutterCopy();
      closeAllPopovers();
    });

    if (dom.posePromptToggle) {
      dom.posePromptToggle.addEventListener('change', (e) => {
        state.posePromptsEnabled = e.target.checked;
        if (dom.posePromptState) dom.posePromptState.textContent = state.posePromptsEnabled ? 'on' : 'off';
        showToast(state.posePromptsEnabled ? 'pose prompts enabled' : 'pose prompts off');
      });
    }

    if (dom.boothExposureSlider) {
      dom.boothExposureSlider.addEventListener('input', (e) => setExposure(e.target.value));
    }
    if (dom.studioExposureSlider) {
      dom.studioExposureSlider.addEventListener('input', (e) => setExposure(e.target.value));
    }

    // Split style selectors (Booth & Studio)
    dom.splitStyleGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-split]');
      if (btn) {
        state.userChoseSplit = true;
        setSplitStyle(btn.dataset.split);
        closeAllPopovers();
      }
    });
    dom.studioSplitSelector.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-studio-split]');
      if (btn) {
        state.userChoseSplit = true;
        setSplitStyle(btn.dataset.studioSplit);
      }
    });

    // Studio Navigation & Export
    dom.backToBoothBtn.addEventListener('click', () => switchView('booth'));
    dom.newSessionBtn.addEventListener('click', () => {
      state.slots = [null, null, null, null];
      state.stickers = [];
      state.doodles = [];
      state.selectedStickerId = null;
      setDoodleMode(false);
      invalidateCanvasCache();
      switchView('booth');
      showToast('Fresh film roll loaded!');
    });

    dom.syncStyleBtn.addEventListener('click', () => {
      if (!state.p2p.connected) return;
      const cfg = getLayoutConfig();
      sendPeerMessage({
        type: 'sync_style',
        layout: state.layout,
        splitStyle: state.splitStyle,
        frameColorId: state.frameColorId,
        framePatternId: state.framePatternId,
        caption: state.caption,
        captionFont: state.captionFont,
        filterId: state.filterId,
        filterStrength: state.filterStrength,
        exposure: state.exposure,
        showDateStamp: state.showDateStamp,
        showGrain: state.showGrain,
        showVignette: state.showVignette,
        showLightLeaks: state.showLightLeaks,
        stickers: state.stickers.map((s) => ({
          packId: s.packId,
          customText: s.customText || null,
          w: s.w,
          h: s.h,
          nx: s.x / cfg.width,
          ny: s.y / cfg.height,
          scale: s.scale,
          rotation: s.rotation
        })),
        doodles: state.doodles.map((d) => ({
          color: d.color,
          size: d.size,
          pts: d.points.map((p) => [p.x / cfg.width, p.y / cfg.height])
        }))
      });
      showToast('synced style, stickers & doodles to partner');
    });

    dom.downloadPngBtn.addEventListener('click', downloadCurrentStrip);
    if (dom.exportFlipbookBtn) dom.exportFlipbookBtn.addEventListener('click', openFlipbookModal);
    if (dom.exportPrintSheetBtn) dom.exportPrintSheetBtn.addEventListener('click', exportPrintSheet4x6);
    dom.shareStripBtn.addEventListener('click', shareCurrentStrip);

    // Flipbook Preview Modal controls
    if (dom.closeFlipbookModalBtn) dom.closeFlipbookModalBtn.addEventListener('click', closeFlipbookModal);
    if (dom.flipbookModal) {
      dom.flipbookModal.addEventListener('click', (e) => {
        if (e.target === dom.flipbookModal) closeFlipbookModal();
      });
    }
    if (dom.flipbookSpeedSelector) {
      dom.flipbookSpeedSelector.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-speed]');
        if (!btn) return;
        state.flipbook.speedMs = Number(btn.dataset.speed) || 500;
        dom.flipbookSpeedSelector.querySelectorAll('[data-speed]').forEach((b) => {
          b.classList.toggle('is-active', b === btn);
        });
        state.flipbook.startTime = performance.now();
      });
    }
    if (dom.flipbookSaveGifBtn) dom.flipbookSaveGifBtn.addEventListener('click', saveFlipbookGif);
    if (dom.flipbookSaveVideoBtn) dom.flipbookSaveVideoBtn.addEventListener('click', recordFlipbookVideo);
    if (dom.flipbookVideoReadyBtn) dom.flipbookVideoReadyBtn.addEventListener('click', downloadOrShareRecordedVideo);
    dom.saveGalleryBtn.addEventListener('click', () => {
      saveCanvasToLocalGallery(createExportCanvas(), true);
    });

    // Studio Tabs
    document.querySelectorAll('[data-studio-tab]').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        const target = tabBtn.dataset.studioTab;
        document.querySelectorAll('[data-studio-tab]').forEach((b) => {
          const active = b.dataset.studioTab === target;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-selected', String(active));
        });
        document.querySelectorAll('.studio-tab-panel').forEach((panel) => {
          panel.classList.toggle('is-active', panel.id === `panel-${target}`);
        });

        // Auto-toggle doodle mode when switching to/from Doodle tab for effortless UX
        setDoodleMode(target === 'doodle');
      });
    });

    // Studio Frame & Caption Controls
    dom.studioLayoutSelector.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-studio-layout]');
      if (!btn) return;
      const targetLayout = btn.dataset.studioLayout;
      const needed = LAYOUTS[targetLayout].count;
      const filled = state.slots.filter(Boolean).length;
      if (filled < needed) {
        showToast(`Capture ${needed - filled} more shot${needed - filled > 1 ? 's' : ''} in Booth for ${LAYOUTS[targetLayout].name}.`);
      }
      setLayout(targetLayout, false);
    });

    dom.captionInput.addEventListener('input', (e) => {
      state.caption = e.target.value;
      if (dom.liveStripCaption) {
        dom.liveStripCaption.textContent = (state.caption || "snapmatic '26").toLowerCase();
      }
      invalidateCanvasCache();
      renderStudioCanvas();
    });

    dom.captionFontSelector.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-font]');
      if (!btn) return;
      state.captionFont = btn.dataset.font;
      invalidateCanvasCache();
      syncStudioControlsUI();
      renderStudioCanvas();
    });

    dom.dateStampToggle.addEventListener('change', (e) => {
      state.showDateStamp = e.target.checked;
      invalidateCanvasCache();
      renderStudioCanvas();
    });
    dom.grainToggle.addEventListener('change', (e) => {
      state.showGrain = e.target.checked;
      invalidateCanvasCache();
      renderStudioCanvas();
    });
    dom.vignetteToggle.addEventListener('change', (e) => {
      state.showVignette = e.target.checked;
      invalidateCanvasCache();
      renderStudioCanvas();
    });
    if (dom.lightLeakToggle) {
      dom.lightLeakToggle.addEventListener('change', (e) => {
        state.showLightLeaks = e.target.checked;
        invalidateCanvasCache();
        renderStudioCanvas();
      });
    }

    // Studio Filter Intensity
    dom.filterStrengthSlider.addEventListener('input', (e) => {
      state.filterStrength = Number(e.target.value);
      dom.filterStrengthValue.textContent = `${state.filterStrength}%`;
      invalidateCanvasCache();
      renderStudioCanvas();
    });

    // Studio Stickers
    dom.addCustomStampBtn.addEventListener('click', () => {
      const txt = dom.customStampInput.value.trim().toUpperCase();
      if (!txt) {
        showToast('Type a short word to stamp!');
        return;
      }
      addStickerToStrip('custom', txt);
      dom.customStampInput.value = '';
    });
    dom.customStampInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        dom.addCustomStampBtn.click();
      }
    });

    dom.stickerBringFrontBtn.addEventListener('click', () => {
      if (state.selectedStickerId) {
        bringStickerToFront(state.selectedStickerId);
        renderStudioCanvas();
      }
    });
    dom.stickerDuplicateBtn.addEventListener('click', () => {
      const orig = state.stickers.find((s) => s.id === state.selectedStickerId);
      if (!orig) return;
      const copy = { ...orig, id: uid(), x: orig.x + 28, y: orig.y + 28 };
      state.stickers.push(copy);
      state.selectedStickerId = copy.id;
      renderStudioCanvas();
    });
    dom.stickerDeleteBtn.addEventListener('click', () => {
      if (state.selectedStickerId) deleteSticker(state.selectedStickerId);
    });
    dom.clearStickersBtn.addEventListener('click', () => {
      state.stickers = [];
      state.selectedStickerId = null;
      renderStudioCanvas();
    });

    // Studio Doodle Controls
    dom.doodleActiveToggle.addEventListener('change', (e) => setDoodleMode(e.target.checked));
    dom.brushSizeSlider.addEventListener('input', (e) => {
      state.brushSize = Number(e.target.value);
      dom.brushSizeValue.textContent = `${state.brushSize}px`;
    });
    dom.doodleUndoBtn.addEventListener('click', () => {
      state.doodles.pop();
      renderStudioCanvas();
    });
    dom.doodleClearBtn.addEventListener('click', () => {
      state.doodles = [];
      renderStudioCanvas();
    });

    // Interactive Canvas Pointer Events
    dom.stripCanvas.addEventListener('pointerdown', handleCanvasPointerDown);
    dom.stripCanvas.addEventListener('pointermove', handleCanvasPointerMove);
    dom.stripCanvas.addEventListener('pointerup', handleCanvasPointerUp);
    dom.stripCanvas.addEventListener('pointercancel', handleCanvasPointerUp);

    // Keyboard shortcuts (Space to shoot in booth, Delete/Backspace to remove selected sticker)
    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.code === 'Space' && state.view === 'booth' && dom.togetherModal.classList.contains('is-hidden')) {
        e.preventDefault();
        executeCaptureSequence();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && state.view === 'studio' && state.selectedStickerId) {
        e.preventDefault();
        deleteSticker(state.selectedStickerId);
      } else if (e.key === 'Escape') {
        closeAllPopovers();
        closeSlotActionBar();
        closeFlipbookModal();
        closeTogetherModal();
        closeGalleryDrawer();
        closeLightbox();
      }
    });

    // Print Reveal skip on tap
    dom.printRevealOverlay.addEventListener('click', finishPrintReveal);

    // Together Modal
    dom.togetherRoomPill.addEventListener('click', openTogetherModal);
    dom.waitingOpenInviteBtn.addEventListener('click', openTogetherModal);
    dom.openTogetherModalBtn.addEventListener('click', () => {
      closeAllPopovers();
      openTogetherModal();
    });
    dom.closeTogetherModalBtn.addEventListener('click', closeTogetherModal);
    dom.togetherModal.addEventListener('click', (e) => {
      if (e.target === dom.togetherModal) closeTogetherModal();
    });

    document.querySelectorAll('[data-conn-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.connTab;
        document.querySelectorAll('[data-conn-tab]').forEach((b) => b.classList.toggle('is-active', b.dataset.connTab === target));
        document.querySelectorAll('.conn-panel').forEach((p) => p.classList.toggle('is-active', p.id === `connTab-${target}`));
      });
    });

    dom.createRoomBtn.addEventListener('click', () => hostInstantRoom(null));
    if (dom.reconnectPeerBtn) {
      dom.reconnectPeerBtn.addEventListener('click', reconnectLastRoom);
    }
    dom.copyRoomCodeBtn.addEventListener('click', () => {
      if (state.p2p.roomCode) copyText(state.p2p.roomCode, 'Room code copied!');
    });
    dom.copyInviteLinkBtn.addEventListener('click', () => {
      if (state.p2p.roomCode) copyText(getInviteLinkUrl(), 'Invite link copied!');
    });
    dom.nativeShareLinkBtn.addEventListener('click', async () => {
      if (!state.p2p.roomCode) return;
      const url = getInviteLinkUrl();
      if (navigator.share && window.location.protocol !== 'file:') {
        try {
          await navigator.share({
            title: 'Join my SNAPMATIC Photo Booth!',
            text: `Take retro photo strips together privately (Room ${state.p2p.roomCode})`,
            url
          });
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }
      copyText(url, 'Invite link copied!');
    });

    dom.joinRoomBtn.addEventListener('click', () => joinInstantRoom(dom.joinCodeInput.value));
    dom.joinCodeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') joinInstantRoom(dom.joinCodeInput.value);
    });
    dom.disconnectPeerBtn.addEventListener('click', () => {
      disconnectPeer(true);
      showToast('Left private P2P room.');
    });

    // Manual Zero-Server Handshake buttons
    dom.manualHostBtn.addEventListener('click', startManualHost);
    dom.copyManualOfferBtn.addEventListener('click', () => copyText(dom.manualOfferOutput.value, 'Invite Code copied!'));
    dom.manualApplyAnswerBtn.addEventListener('click', applyManualAnswer);
    dom.manualCreateAnswerBtn.addEventListener('click', createManualAnswer);
    dom.copyManualAnswerBtn.addEventListener('click', () => copyText(dom.manualAnswerOutput.value, 'Reply Code copied!'));

    // Local Gallery Drawer & Lightbox (IndexedDB full-res PNGs)
    dom.galleryOpenBtn.addEventListener('click', openGalleryDrawer);
    dom.closeGalleryBtn.addEventListener('click', closeGalleryDrawer);
    dom.galleryBackdrop.addEventListener('click', closeGalleryDrawer);
    dom.clearGalleryBtn.addEventListener('click', async () => {
      if (!state.gallery.length) return;
      revokeGalleryUrls(state.gallery);
      state.gallery = [];
      await LocalGalleryDB.clear().catch(() => {});
      renderGalleryUI();
      showToast('local gallery cleared');
    });

    dom.lightboxCloseBtn.addEventListener('click', closeLightbox);
    dom.galleryLightbox.addEventListener('click', (e) => {
      if (e.target === dom.galleryLightbox) closeLightbox();
    });
    dom.lightboxDeleteBtn.addEventListener('click', async () => {
      if (!state.lightboxItemId) return;
      const targetId = state.lightboxItemId;
      const victim = state.gallery.find((g) => g.id === targetId);
      if (victim && victim.previewUrl && victim.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(victim.previewUrl);
      }
      state.gallery = state.gallery.filter((g) => g.id !== targetId);
      await LocalGalleryDB.delete(targetId).catch(() => {});
      renderGalleryUI();
      closeLightbox();
      showToast('removed from local gallery');
    });
    dom.lightboxDownloadBtn.addEventListener('click', async () => {
      const item = state.gallery.find((g) => g.id === state.lightboxItemId);
      if (!item) return;
      const blob = item.blob || (await (await fetch(item.previewUrl || item.dataUrl)).blob());
      const ext = blob.type === 'image/jpeg' ? 'jpg' : 'png';
      triggerDownloadBlob(blob, `snapmatic-${item.id}.${ext}`);
    });
    dom.lightboxShareBtn.addEventListener('click', async () => {
      const item = state.gallery.find((g) => g.id === state.lightboxItemId);
      if (!item) return;
      const blob = item.blob || (await (await fetch(item.previewUrl || item.dataUrl)).blob());
      const ext = blob.type === 'image/jpeg' ? 'jpg' : 'png';
      const file = new File([blob], `snapmatic-${item.id}.${ext}`, { type: blob.type || 'image/png' });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'snapmatic strip' });
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }
      triggerDownloadBlob(blob, `snapmatic-${item.id}.${ext}`);
    });

    // Cleanly close P2P connection when user closes tab
    window.addEventListener('beforeunload', () => {
      if (state.p2p.connected) sendPeerMessage({ type: 'bye' });
    });
  }

  /* ==================== BOOTSTRAP ==================== */
  async function init() {
    IDS.forEach((id) => {
      dom[id] = document.getElementById(id);
    });

    populateDynamicControls();
    bindEvents();
    loadLocalGallery();

    // Apply initial filter & tray
    setFilter(state.filterId);
    renderFilmTray();
    updateTogetherBadges();

    // Redraw canvas cleanly once Google Fonts finish loading
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (state.view === 'studio') {
          invalidateCanvasCache();
          renderStudioCanvas();
        }
      });
    }

    // Start live camera
    await startCamera('user');

    // Auto-join if opened with ?room=XXXXXX invite link
    const params = new URLSearchParams(window.location.search);
    const inviteRoom = params.get('room');
    if (inviteRoom) {
      const cleanCode = inviteRoom.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (cleanCode.length >= 4) {
        setMode('together');
        dom.joinCodeInput.value = cleanCode;
        // Brief wait so PeerJS deferred script & stream are ready
        setTimeout(() => {
          joinInstantRoom(cleanCode);
        }, 350);
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
