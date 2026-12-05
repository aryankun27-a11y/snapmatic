/* ==========================================================================
   SNAPMATIC · Classic Retro Online Photo Booth Engine
   - Zero cloud storage · 100% client-side + encrypted WebRTC P2P
   - Cross-browser deterministic film grading + interactive sticker/doodle studio
   ========================================================================== */

(() => {
  'use strict';

  /* ==================== CONSTANTS & CATALOGS ==================== */
  const GALLERY_STORAGE_KEY = 'snapmatic_local_gallery_v1';
  const MAX_GALLERY_ITEMS = 12;
  const PEER_PREFIX = 'snapmatic-v1-';
  const CHUNK_SIZE = 16000;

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

    // Camera & Audio
    soundEnabled: true,
    mirror: true,
    facingMode: 'user',
    localStream: null,
    remoteStream: null,
    placeholderStream: null,
    cameraReady: false,

    // Capture State
    slots: [null, null, null, null], // { id, local: HTMLCanvasElement, remote: HTMLCanvasElement|null, mode }
    isCapturing: false,
    captureAbort: false,
    retakeSlotIndex: null,
    uploadTargetSlotIndex: null,

    // Studio Styling
    frameColorId: 'cream',
    framePatternId: 'solid',
    caption: "snapmatic '26",
    captionFont: 'typewriter',
    showDateStamp: true,
    showGrain: true,
    showVignette: true,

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
    dragOp: null, // { type: 'move' | 'transform', sticker, startX, startY, origX, origY, origScale, origRot, startDist, startAngle }

    // Print reveal timer
    printTimeoutId: null,

    // Gallery
    gallery: [],
    lightboxItemId: null,

    // P2P Together Engine State
    p2p: {
      connected: false,
      method: null, // 'peerjs' | 'manual'
      roomCode: null,
      isHost: false,
      peer: null,
      dataConn: null,
      mediaCall: null,
      manualPc: null,
      manualDc: null,
      incomingFrames: new Map() // transferId -> { slotIndex, total, chunks: [] }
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
    'activeLayoutLabel', 'activeTimerLabel', 'activeFilterLabel', 'activeSplitLabel', 'dockTogetherQuickBtn',
    'cameraFallback', 'fallbackMessage', 'retryCameraBtn', 'fallbackUploadBtn',
    'countdownOverlay', 'countdownNumber', 'countdownSub', 'flashOverlay',
    'retakeBanner', 'retakeBannerText', 'cancelRetakeBtn', 'flipCamBtn', 'mirrorToggleBtn',
    'filmSlotsContainer', 'clearRollBtn', 'developStripBtn', 'developBtnText',
    'shutterBtn', 'shutterLabel', 'shutterHint', 'uploadPhotosBtn', 'photoFileInput', 'slotFileInput',
    'togetherControls', 'splitStyleGroup', 'openTogetherModalBtn', 'togetherModalBtnLabel',
    'layoutSelector', 'timerSelector', 'boothFilterList',
    'studioView', 'backToBoothBtn', 'newSessionBtn', 'syncStyleBtn',
    'downloadPngBtn', 'shareStripBtn', 'shareStripLabel', 'saveGalleryBtn',
    'stripCanvas', 'canvasHint', 'studioLayoutSelector', 'studioTogetherSplitWrap', 'studioSplitSelector',
    'frameColorSwatches', 'framePatternList', 'captionInput', 'captionFontSelector',
    'dateStampToggle', 'grainToggle', 'vignetteToggle',
    'studioFilterList', 'filterStrengthSlider', 'filterStrengthValue',
    'stickerGrid', 'customStampInput', 'addCustomStampBtn',
    'selectedStickerBar', 'stickerBringFrontBtn', 'stickerDuplicateBtn', 'stickerDeleteBtn', 'clearStickersBtn',
    'doodleActiveToggle', 'doodleColorSwatches', 'brushSizeSlider', 'brushSizeValue',
    'doodleUndoBtn', 'doodleClearBtn',
    'printRevealOverlay', 'printRevealImg',
    'togetherModal', 'closeTogetherModalBtn', 'peerConnectedView', 'connectedRoomLabel',
    'connectedMethodLabel', 'disconnectPeerBtn', 'peerSetupView', 'peerJsUnavailableNotice',
    'createRoomBtn', 'hostRoomBox', 'hostRoomCodeDisplay', 'copyRoomCodeBtn',
    'copyInviteLinkBtn', 'nativeShareLinkBtn', 'hostWaitingStatus',
    'joinCodeInput', 'joinRoomBtn', 'joinStatusMsg',
    'manualHostBtn', 'manualOfferSection', 'manualOfferOutput', 'copyManualOfferBtn',
    'manualAnswerInput', 'manualApplyAnswerBtn', 'manualGuestOfferInput',
    'manualCreateAnswerBtn', 'manualAnswerSection', 'manualAnswerOutput',
    'copyManualAnswerBtn', 'manualStatusMsg',
    'galleryBackdrop', 'galleryDrawer', 'closeGalleryBtn', 'clearGalleryBtn', 'galleryGrid', 'galleryEmpty',
    'galleryLightbox', 'lightboxCloseBtn', 'lightboxImg', 'lightboxMeta',
    'lightboxDownloadBtn', 'lightboxShareBtn', 'lightboxDeleteBtn',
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

  async function executeCaptureSequence({ fromRemote = false, timerMode = state.timerMode, retakeSlot = state.retakeSlotIndex } = {}) {
    if (state.isCapturing) {
      if (!fromRemote) abortCapture();
      return;
    }

    SoundFX.unlock();

    if (!state.cameraReady && state.mode === 'solo') {
      showToast('Enable your camera or tap Upload to add photos!');
      return;
    }

    const layoutCfg = getLayoutConfig();

    // Broadcast trigger to partner if we initiated it
    if (!fromRemote && state.mode === 'together' && state.p2p.connected) {
      sendPeerMessage({
        type: 'capture_trigger',
        timerMode,
        layout: state.layout,
        splitStyle: state.splitStyle,
        retakeSlot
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
    setBoothStatus('SHOOTING', 'busy');
    updateShutterCopy();

    try {
      const countdownSecs = timerMode === 'auto5' ? 5 : timerMode === 'auto3' ? 3 : 0;

      // Case 1: Retake single slot
      if (retakeSlot !== null) {
        if (countdownSecs > 0) {
          const ok = await runCountdown(countdownSecs, `RETAKING FRAME ${retakeSlot + 1}`);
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
            showToast('Roll complete! Tap "Develop Strip" to customize.');
          }
        }
        return;
      }

      // Case 3: Auto-burst through remaining empty slots
      for (let i = 0; i < layoutCfg.count; i++) {
        if (state.captureAbort) return;
        if (state.slots[i]) continue;

        const ok = await runCountdown(countdownSecs, `FRAME ${i + 1} OF ${layoutCfg.count}`);
        if (!ok || state.captureAbort) return;

        snapSlotNow(i);

        // Brief breathing pause between shots so you see the flash settle
        if (i < layoutCfg.count - 1) {
          await sleep(650);
        }
      }

      // Auto-develop after completing an auto-burst!
      if (!state.captureAbort && getFilledCount() >= layoutCfg.count) {
        await sleep(500);
        openPrintRevealAndStudio();
      }
    } finally {
      state.isCapturing = false;
      state.captureAbort = false;
      dom.countdownOverlay.classList.add('is-hidden');
      setBoothStatus(
        state.p2p.connected ? 'LINKED · P2P' : state.cameraReady ? 'READY' : 'UPLOAD MODE',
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

  function renderFilmTray() {
    const cfg = getLayoutConfig();
    const filled = getFilledCount();

    dom.shotCounterDisplay.textContent = `${filled} / ${cfg.count}`;
    dom.filmSlotsContainer.setAttribute('data-count', String(cfg.count));
    if (dom.livePaperStrip) {
      dom.livePaperStrip.setAttribute('data-layout', state.layout);
    }
    dom.filmSlotsContainer.innerHTML = '';

    const activeCssFilter = getFilterConfig().css;

    for (let i = 0; i < cfg.count; i++) {
      const slot = state.slots[i];
      const cell = document.createElement('div');
      cell.className = 'film-slot';
      if (slot) cell.classList.add('is-filled');
      if (state.retakeSlotIndex === i) cell.classList.add('is-retaking');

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

        const actions = document.createElement('div');
        actions.className = 'slot-overlay-actions';

        const retakeBtn = document.createElement('button');
        retakeBtn.type = 'button';
        retakeBtn.className = 'slot-act-btn';
        retakeBtn.textContent = 'retake';
        retakeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          enterRetakeMode(i);
        });

        const upBtn = document.createElement('button');
        upBtn.type = 'button';
        upBtn.className = 'slot-act-btn';
        upBtn.textContent = 'file';
        upBtn.addEventListener('click', (e) => {
          e.stopPropagation();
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

  function getFilteredSlotCanvas(slot, slotIndex, w, h) {
    const cacheKey = `${slot.id}_${slotIndex}_${state.splitStyle}_${state.filterId}_${state.filterStrength}_${w}x${h}`;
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

    if (filterCfg.grade && strength > 0) {
      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;
      const gradeFn = filterCfg.grade;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const [nr, ng, nb] = gradeFn(r, g, b);
        data[i] = clampByte(r + (nr - r) * strength);
        data[i + 1] = clampByte(g + (ng - g) * strength);
        data[i + 2] = clampByte(b + (nb - b) * strength);
      }
      ctx.putImageData(imgData, 0, 0);
    }

    if (state.filteredCache.size > 18) {
      state.filteredCache.clear();
    }
    state.filteredCache.set(cacheKey, c);
    return c;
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

    ctx.strokeStyle = '#E8BE6E';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(-hw, -hh, hw * 2, hh * 2);
    ctx.setLineDash([]);

    // Top-right Delete Handle (red circle with X)
    ctx.fillStyle = '#D63826';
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

    // Bottom-right Scale & Rotate Handle (brass circle)
    ctx.fillStyle = '#E8BE6E';
    ctx.strokeStyle = '#1E1612';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(hw, hh, 19, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#1E1612';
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

  function handleCanvasPointerDown(ev) {
    ev.preventDefault();
    dom.stripCanvas.setPointerCapture(ev.pointerId);
    const pt = getCanvasCoords(ev);

    if (state.doodleMode) {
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
    if (!state.activeStroke && !state.dragOp) return;
    ev.preventDefault();
    const pt = getCanvasCoords(ev);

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
        sticker.scale = Math.max(0.35, Math.min(3.2, nextScale));
        sticker.rotation = state.dragOp.origRot + (curAngle - state.dragOp.startAngle);
      }
      renderStudioCanvas();
    }
  }

  function handleCanvasPointerUp(ev) {
    if (dom.stripCanvas.hasPointerCapture && dom.stripCanvas.hasPointerCapture(ev.pointerId)) {
      dom.stripCanvas.releasePointerCapture(ev.pointerId);
    }
    if (state.activeStroke) {
      state.doodles.push(state.activeStroke);
      state.activeStroke = null;
      renderStudioCanvas();
    }
    state.dragOp = null;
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
    const canvas = createExportCanvas();
    const blob = await canvasToBlob(canvas, 'image/png');
    if (!blob) return;
    triggerDownloadBlob(blob, makeStripFilename());
    saveCanvasToLocalGallery(canvas, false);
    showToast('Downloaded high-res PNG & saved locally!');
  }

  async function shareCurrentStrip() {
    const canvas = createExportCanvas();
    const blob = await canvasToBlob(canvas, 'image/png');
    if (!blob) return;
    const filename = makeStripFilename();
    const file = new File([blob], filename, { type: 'image/png' });

    // Mobile native share sheet (saves straight to Camera Roll / WhatsApp / IG)
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: 'SNAPMATIC Photo Strip',
          text: state.caption || 'Made in SNAPMATIC Retro Booth'
        });
        saveCanvasToLocalGallery(canvas, false);
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    // Desktop clipboard copy fallback
    if (navigator.clipboard && window.ClipboardItem) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        saveCanvasToLocalGallery(canvas, false);
        showToast('Strip image copied to clipboard!');
        return;
      } catch (_) {
        // Fall through to download
      }
    }

    triggerDownloadBlob(blob, filename);
    saveCanvasToLocalGallery(canvas, false);
    showToast('Downloaded PNG (browser does not support direct share).');
  }

  function loadLocalGallery() {
    try {
      const raw = localStorage.getItem(GALLERY_STORAGE_KEY);
      state.gallery = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(state.gallery)) state.gallery = [];
    } catch (_) {
      state.gallery = [];
    }
    renderGalleryUI();
  }

  function persistLocalGallery() {
    while (state.gallery.length > MAX_GALLERY_ITEMS) {
      state.gallery.pop();
    }
    let saved = false;
    while (!saved && state.gallery.length >= 0) {
      try {
        localStorage.setItem(GALLERY_STORAGE_KEY, JSON.stringify(state.gallery));
        saved = true;
      } catch (_) {
        // Quota exceeded: drop oldest item and retry
        if (state.gallery.length > 1) {
          state.gallery.pop();
        } else {
          break;
        }
      }
    }
    renderGalleryUI();
  }

  function saveCanvasToLocalGallery(sourceCanvas, notify = true) {
    // Store efficient local preview copy (max 960px tall JPEG) to keep localStorage lightweight
    const maxH = 960;
    const scale = Math.min(1, maxH / sourceCanvas.height);
    const small = document.createElement('canvas');
    small.width = Math.round(sourceCanvas.width * scale);
    small.height = Math.round(sourceCanvas.height * scale);
    small.getContext('2d').drawImage(sourceCanvas, 0, 0, small.width, small.height);

    const dataUrl = small.toDataURL('image/jpeg', 0.8);
    const entry = {
      id: uid(),
      dataUrl,
      caption: (state.caption || 'SNAPMATIC').trim(),
      layout: getLayoutConfig().name,
      together: state.mode === 'together',
      createdAt: formatRetroDate()
    };

    state.gallery.unshift(entry);
    persistLocalGallery();
    if (notify) showToast('Saved to local browser gallery (zero cloud).');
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
      img.src = item.dataUrl;
      img.alt = item.caption || 'Photo strip';
      wrap.appendChild(img);

      const meta = document.createElement('div');
      meta.className = 'gallery-item-meta';
      const title = document.createElement('span');
      title.className = 'gallery-item-title';
      title.textContent = item.caption || 'SNAPMATIC';
      const date = document.createElement('span');
      date.className = 'gallery-item-date';
      date.textContent = `${item.layout}${item.together ? ' · 2P' : ''} · ${item.createdAt}`;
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
    dom.lightboxImg.src = item.dataUrl;
    dom.lightboxMeta.textContent = `${item.layout}${item.together ? ' · Together' : ''} · ${item.createdAt}`;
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
      : state.p2p.roomCode
        ? `room ${state.p2p.roomCode}`
        : 'invite friend';

    dom.togetherModalBtnLabel.textContent = linked ? '☞ room info' : '☞ invite / join';
    dom.waitingFriendOverlay.classList.toggle('is-hidden', linked);
    dom.syncStyleBtn.classList.toggle('is-hidden', !linked);
    dom.peerConnectedView.classList.toggle('is-hidden', !linked);
    dom.peerSetupView.classList.toggle('is-hidden', linked);

    if (linked) {
      dom.connectedRoomLabel.textContent = state.p2p.roomCode ? `Room Code: ${state.p2p.roomCode}` : 'Direct Zero-Server Session';
      dom.connectedMethodLabel.textContent =
        state.p2p.method === 'manual'
          ? 'Zero-Server Manual WebRTC · Encrypted device-to-device'
          : 'Encrypted Peer-to-Peer WebRTC · Nothing stored in any cloud';
      setBoothStatus('LINKED · P2P', 'ready');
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
    updateTogetherBadges();
    closeTogetherModal();
    SoundFX.playBeep(true);
    showToast('Friend joined via private P2P! Ready to shoot together.');

    // Share current booth layout & split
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
          retakeSlot: msg.retakeSlot !== undefined ? msg.retakeSlot : null
        });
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

      case 'sync_style':
        if (msg.frameColorId) state.frameColorId = msg.frameColorId;
        if (msg.framePatternId) state.framePatternId = msg.framePatternId;
        if (typeof msg.caption === 'string') state.caption = msg.caption;
        if (msg.captionFont) state.captionFont = msg.captionFont;
        if (msg.filterId) setFilter(msg.filterId);
        if (typeof msg.filterStrength === 'number') state.filterStrength = msg.filterStrength;
        if (typeof msg.showDateStamp === 'boolean') state.showDateStamp = msg.showDateStamp;
        if (typeof msg.showGrain === 'boolean') state.showGrain = msg.showGrain;
        if (typeof msg.showVignette === 'boolean') state.showVignette = msg.showVignette;
        invalidateCanvasCache();
        syncStudioControlsUI();
        renderStudioCanvas();
        showToast('Synced strip style from your partner!');
        break;

      case 'bye':
        disconnectPeer(false);
        showToast('Your partner left the photo booth.');
        break;
    }
  }

  function cleanupP2PObjects() {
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

    state.p2p.connected = false;
    state.p2p.method = null;
    state.p2p.roomCode = null;
    state.p2p.isHost = false;
    state.p2p.peer = null;
    state.p2p.dataConn = null;
    state.p2p.mediaCall = null;
    state.p2p.manualPc = null;
    state.p2p.manualDc = null;
    state.p2p.incomingFrames.clear();

    if (dom.remoteVideo) {
      dom.remoteVideo.srcObject = null;
    }
    state.remoteStream = null;
  }

  function disconnectPeer(notifyRemote = true) {
    if (notifyRemote && state.p2p.connected) {
      sendPeerMessage({ type: 'bye' });
    }
    cleanupP2PObjects();
    dom.hostRoomBox.classList.add('is-hidden');
    dom.manualOfferSection.classList.add('is-hidden');
    dom.manualAnswerSection.classList.add('is-hidden');
    dom.joinStatusMsg.textContent = '';
    dom.manualStatusMsg.textContent = '';
    updateTogetherBadges();
    if (state.cameraReady) setBoothStatus('READY', 'ready');
  }

  /* ---- P2P Method 1: Instant Room Code (PeerJS Ephemeral Signaling) ---- */
  function wirePeerJsDataConn(conn, roomCode) {
    state.p2p.dataConn = conn;
    conn.on('open', () => {
      onPeerLinkEstablished('peerjs', roomCode);
    });
    conn.on('data', (data) => {
      handlePeerMessage(data);
    });
    conn.on('close', () => {
      if (state.p2p.connected) {
        disconnectPeer(false);
        showToast('Partner disconnected.');
      }
    });
    conn.on('error', () => {
      dom.joinStatusMsg.textContent = 'Connection interrupted. Try rejoining or use Zero-Server Manual mode.';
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

  function hostInstantRoom() {
    if (typeof window.Peer === 'undefined') {
      dom.peerJsUnavailableNotice.classList.remove('is-hidden');
      showToast('Instant Room unavailable — switch to Zero-Server Manual.');
      return;
    }

    disconnectPeer(false);
    const code = generateRoomCode();
    state.p2p.isHost = true;
    state.p2p.roomCode = code;

    dom.hostRoomBox.classList.remove('is-hidden');
    dom.hostRoomCodeDisplay.textContent = code;
    dom.hostWaitingStatus.textContent = 'Opening private room…';

    const peer = new window.Peer(PEER_PREFIX + code, {
      config: { iceServers: ICE_SERVERS }
    });
    state.p2p.peer = peer;

    peer.on('open', () => {
      dom.hostWaitingStatus.textContent = 'Room ready! Share the code or link with your friend.';
      updateTogetherBadges();
    });

    peer.on('connection', (conn) => {
      wirePeerJsDataConn(conn, code);
    });

    peer.on('call', (call) => {
      const stream = getOutgoingStream();
      if (stream) {
        call.answer(stream);
      } else {
        call.answer();
      }
      wirePeerJsMediaCall(call);
    });

    peer.on('error', (err) => {
      dom.hostWaitingStatus.textContent =
        err && err.type === 'unavailable-id'
          ? 'Code taken — tap Create Private Room again.'
          : 'Could not reach instant signaling broker. Try Zero-Server Manual tab!';
    });
  }

  function joinInstantRoom(rawCode) {
    if (typeof window.Peer === 'undefined') {
      dom.peerJsUnavailableNotice.classList.remove('is-hidden');
      showToast('Instant Room unavailable — switch to Zero-Server Manual.');
      return;
    }

    const code = (rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 4) {
      dom.joinStatusMsg.textContent = 'Please enter a valid 6-character room code.';
      return;
    }

    disconnectPeer(false);
    state.p2p.isHost = false;
    state.p2p.roomCode = code;
    dom.joinStatusMsg.textContent = `Connecting directly to room ${code}…`;

    const peer = new window.Peer({
      config: { iceServers: ICE_SERVERS }
    });
    state.p2p.peer = peer;

    peer.on('open', () => {
      const hostId = PEER_PREFIX + code;
      const conn = peer.connect(hostId, { reliable: true });
      wirePeerJsDataConn(conn, code);

      const stream = getOutgoingStream();
      if (stream) {
        const call = peer.call(hostId, stream);
        if (call) wirePeerJsMediaCall(call);
      }
    });

    peer.on('error', (err) => {
      dom.joinStatusMsg.textContent =
        err && err.type === 'peer-unavailable'
          ? `Room ${code} not found. Double-check the code or ask host to stay on the page.`
          : 'Direct P2P connection failed (network firewall or broker unreachable). Try Manual mode.';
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
    pc.ontrack = (ev) => {
      if (ev.streams && ev.streams[0]) {
        attachRemoteStream(ev.streams[0]);
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        if (state.p2p.connected) {
          disconnectPeer(false);
          showToast('Manual P2P connection closed.');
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

  function setFilter(filterId) {
    state.filterId = filterId;
    const f = getFilterConfig(filterId);

    // Live CSS preview on cameras + live paper strip preview thumbnails
    dom.localVideo.style.filter = f.css;
    dom.remoteVideo.style.filter = f.css;
    if (dom.filmSlotsContainer) {
      dom.filmSlotsContainer.querySelectorAll('.film-slot img').forEach((img) => {
        img.style.filter = f.css;
      });
    }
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

    dom.filterStrengthSlider.value = String(state.filterStrength);
    dom.filterStrengthValue.textContent = `${state.filterStrength}%`;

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

    // Camera Utilities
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

    // Retake cancel & Film roll actions
    dom.cancelRetakeBtn.addEventListener('click', clearRetakeMode);
    dom.clearRollBtn.addEventListener('click', () => {
      if (state.isCapturing) abortCapture();
      state.slots = [null, null, null, null];
      clearRetakeMode();
      invalidateCanvasCache();
      renderFilmTray();
      showToast('Film roll cleared.');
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

    // Split style selectors (Booth & Studio)
    dom.splitStyleGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-split]');
      if (btn) {
        setSplitStyle(btn.dataset.split);
        closeAllPopovers();
      }
    });
    dom.studioSplitSelector.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-studio-split]');
      if (btn) setSplitStyle(btn.dataset.studioSplit);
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
      sendPeerMessage({
        type: 'sync_style',
        frameColorId: state.frameColorId,
        framePatternId: state.framePatternId,
        caption: state.caption,
        captionFont: state.captionFont,
        filterId: state.filterId,
        filterStrength: state.filterStrength,
        showDateStamp: state.showDateStamp,
        showGrain: state.showGrain,
        showVignette: state.showVignette
      });
      showToast('Sent strip style to your partner!');
    });

    dom.downloadPngBtn.addEventListener('click', downloadCurrentStrip);
    dom.shareStripBtn.addEventListener('click', shareCurrentStrip);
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

    dom.createRoomBtn.addEventListener('click', hostInstantRoom);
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

    // Local Gallery Drawer & Lightbox
    dom.galleryOpenBtn.addEventListener('click', openGalleryDrawer);
    dom.closeGalleryBtn.addEventListener('click', closeGalleryDrawer);
    dom.galleryBackdrop.addEventListener('click', closeGalleryDrawer);
    dom.clearGalleryBtn.addEventListener('click', () => {
      if (!state.gallery.length) return;
      state.gallery = [];
      persistLocalGallery();
      showToast('Local gallery cleared.');
    });

    dom.lightboxCloseBtn.addEventListener('click', closeLightbox);
    dom.galleryLightbox.addEventListener('click', (e) => {
      if (e.target === dom.galleryLightbox) closeLightbox();
    });
    dom.lightboxDeleteBtn.addEventListener('click', () => {
      if (!state.lightboxItemId) return;
      state.gallery = state.gallery.filter((g) => g.id !== state.lightboxItemId);
      persistLocalGallery();
      closeLightbox();
      showToast('Removed from local gallery.');
    });
    dom.lightboxDownloadBtn.addEventListener('click', async () => {
      const item = state.gallery.find((g) => g.id === state.lightboxItemId);
      if (!item) return;
      const res = await fetch(item.dataUrl);
      const blob = await res.blob();
      triggerDownloadBlob(blob, `snapmatic-saved-${item.id}.jpg`);
    });
    dom.lightboxShareBtn.addEventListener('click', async () => {
      const item = state.gallery.find((g) => g.id === state.lightboxItemId);
      if (!item) return;
      const res = await fetch(item.dataUrl);
      const blob = await res.blob();
      const file = new File([blob], `snapmatic-${item.id}.jpg`, { type: 'image/jpeg' });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'SNAPMATIC Strip' });
          return;
        } catch (err) {
          if (err && err.name === 'AbortError') return;
        }
      }
      triggerDownloadBlob(blob, `snapmatic-saved-${item.id}.jpg`);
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
