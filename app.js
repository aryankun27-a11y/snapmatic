/* ==========================================================================
   SNAPMATIC · Classic Retro Online Photo Booth Engine
   - Zero cloud storage · 100% client-side + encrypted WebRTC P2P
   - 2x HD strip rendering · canonical 2P photo parity · interactive studio
   ========================================================================== */

(() => {
  'use strict';

  /* ==================== CONSTANTS & CATALOGS ==================== */
  const GALLERY_STORAGE_KEY = 'snapmatic_local_gallery_v1';
  const PREFS_STORAGE_KEY = 'snapmatic_prefs_v1';
  const CUSTOM_ICE_STORAGE_KEY = 'snapmatic_custom_ice_v1';
  const IDB_NAME = 'snapmatic_local_db_v1';
  const IDB_VERSION = 3;
  const IDB_STORE = 'strips';
  const IDB_SESSION_STORE = 'session';
  const IDB_BLOB_STORE = 'slot_blobs';
  const MAX_GALLERY_ITEMS = 30;
  const PEER_PREFIX = 'snapmatic-v1-';
  const CHUNK_SIZE = 16000;
  const DESIGN_SCALE = 2; // 2x HD coordinate scale relative to original 600px strip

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

  const DEFAULT_ICE_SERVERS = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' }
  ];

  function getActiveIceServers() {
    try {
      const raw = localStorage.getItem(CUSTOM_ICE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) {
          return [...DEFAULT_ICE_SERVERS, ...parsed];
        }
      }
    } catch (_) {}
    return DEFAULT_ICE_SERVERS;
  }

  // 2x HD native print-grade dimensions
  const LAYOUTS = {
    strip4: {
      id: 'strip4',
      name: '4-Strip',
      count: 4,
      width: 1200,
      height: 3480,
      slots: [
        { x: 80, y: 80, w: 1040, h: 720 },
        { x: 80, y: 848, w: 1040, h: 720 },
        { x: 80, y: 1616, w: 1040, h: 720 },
        { x: 80, y: 2384, w: 1040, h: 720 }
      ],
      captionArea: { y: 3104, h: 376 }
    },
    strip3: {
      id: 'strip3',
      name: '3-Strip',
      count: 3,
      width: 1200,
      height: 2940,
      slots: [
        { x: 80, y: 80, w: 1040, h: 780 },
        { x: 80, y: 912, w: 1040, h: 780 },
        { x: 80, y: 1744, w: 1040, h: 780 }
      ],
      captionArea: { y: 2524, h: 416 }
    },
    grid2x2: {
      id: 'grid2x2',
      name: '2×2 Grid',
      count: 4,
      width: 2080,
      height: 2440,
      slots: [
        { x: 80, y: 80, w: 936, h: 936 },
        { x: 1064, y: 80, w: 936, h: 936 },
        { x: 80, y: 1064, w: 936, h: 936 },
        { x: 1064, y: 1064, w: 936, h: 936 }
      ],
      captionArea: { y: 2000, h: 440 }
    },
    polaroid: {
      id: 'polaroid',
      name: 'Polaroid',
      count: 1,
      width: 1800,
      height: 2240,
      slots: [
        { x: 100, y: 100, w: 1600, h: 1600 }
      ],
      captionArea: { y: 1700, h: 540 }
    }
  };

  // Soft S-curve helper preserving black/white endpoints without clipping
  function softSCurve(v, amount) {
    const u = v / 255;
    const s = u - (amount * Math.sin(u * Math.PI * 2)) / (Math.PI * 2);
    return s * 255;
  }

  // Calibrated film stocks matching live preview closely with clean highlight roll-off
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
      css: 'grayscale(1) contrast(1.12) brightness(1.02)',
      grade(r, g, b) {
        const y = 0.299 * r + 0.587 * g + 0.114 * b;
        const c = softSCurve(y, 0.22);
        return [c, c, c];
      }
    },
    {
      id: 'kodak',
      name: 'Kodak Warm',
      dot: 'linear-gradient(135deg, #f4c17a, #b85d38)',
      css: 'contrast(1.05) saturate(1.12) sepia(0.14) brightness(1.02)',
      grade(r, g, b) {
        const rr = softSCurve(r, 0.12);
        const gg = softSCurve(g, 0.10);
        const bb = softSCurve(b, 0.08);
        const luma = (rr + gg + bb) / 3;
        const midWeight = 1 - Math.abs(luma / 127.5 - 1);
        return [
          rr + midWeight * 12,
          gg + midWeight * 4,
          bb - midWeight * 9
        ];
      }
    },
    {
      id: 'fuji',
      name: 'Fuji Cool',
      dot: 'linear-gradient(135deg, #88c9be, #395c6b)',
      css: 'contrast(1.05) saturate(1.08) hue-rotate(-6deg) brightness(1.01)',
      grade(r, g, b) {
        const rr = softSCurve(r, 0.10);
        const gg = softSCurve(g, 0.12);
        const bb = softSCurve(b, 0.12);
        const luma = (rr + gg + bb) / 3;
        const midWeight = 1 - Math.abs(luma / 127.5 - 1);
        return [
          rr - midWeight * 7,
          gg + midWeight * 6,
          bb + midWeight * 8
        ];
      }
    },
    {
      id: 'vintage70',
      name: '70s Vintage',
      dot: 'linear-gradient(135deg, #e2c693, #7a5c44)',
      css: 'sepia(0.28) contrast(0.95) brightness(1.03) saturate(0.9)',
      grade(r, g, b) {
        const sr = r * 0.86 + g * 0.16 + b * 0.04;
        const sg = r * 0.09 + g * 0.85 + b * 0.06;
        const sb = r * 0.05 + g * 0.11 + b * 0.74;
        return [sr * 0.94 + 12, sg * 0.94 + 10, sb * 0.92 + 8];
      }
    },
    {
      id: 'dreamy',
      name: 'Soft Dreamy',
      dot: 'linear-gradient(135deg, #f7d6e0, #c8b6e2)',
      css: 'brightness(1.05) contrast(0.93) saturate(1.06) sepia(0.06)',
      grade(r, g, b) {
        const lift = (v, bias) => Math.pow(v / 255, 0.90) * 244 + bias;
        return [lift(r, 11), lift(g, 8), lift(b, 10)];
      }
    },
    {
      id: 'y2k',
      name: 'Y2K Flash',
      dot: 'linear-gradient(135deg, #ffffff, #7ab4ff)',
      css: 'contrast(1.14) brightness(1.06) saturate(1.14)',
      grade(r, g, b) {
        const avg = (r + g + b) / 3;
        const sr = avg + (r - avg) * 1.14;
        const sg = avg + (g - avg) * 1.14;
        const sb = avg + (b - avg) * 1.18;
        const boost = (v, cool) => {
          const s = softSCurve(clampByte(v), 0.24);
          return Math.pow(clampByte(s) / 255, 0.91) * 255 + cool;
        };
        return [boost(sr, 0), boost(sg, 1), boost(sb, 5)];
      }
    },
    {
      id: 'sepia',
      name: 'Sepia',
      dot: 'linear-gradient(135deg, #d8b589, #634427)',
      css: 'sepia(0.84) contrast(1.04) brightness(0.99)',
      grade(r, g, b) {
        const sr = r * 0.393 + g * 0.769 + b * 0.189;
        const sg = r * 0.349 + g * 0.686 + b * 0.168;
        const sb = r * 0.272 + g * 0.534 + b * 0.131;
        return [sr * 0.98, sg * 0.96, sb * 0.91];
      }
    },
    {
      id: 'noir',
      name: 'Noir Contrast',
      dot: 'linear-gradient(135deg, #c9c9c9, #090909)',
      css: 'grayscale(1) contrast(1.36) brightness(0.97)',
      grade(r, g, b) {
        const y = 0.299 * r + 0.587 * g + 0.114 * b;
        const c = softSCurve(y, 0.58);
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
    { id: 'solid', name: 'solid paper' },
    { id: 'polka', name: 'polka dots' },
    { id: 'sprockets', name: '35mm film' },
    { id: 'checker', name: 'checker' },
    { id: 'stripes', name: 'retro stripes' },
    { id: 'curtain', name: 'zine trim' }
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

  const STAMP_STYLES = [
    { id: 'classic', label: 'classic', border: '#D63826', bg: '#FFF8EC', text: '#221915' },
    { id: 'yellow', label: 'yellow', border: '#122116', bg: '#F6EA28', text: '#122116' },
    { id: 'kyoto', label: 'kyoto', border: '#F6EA28', bg: '#288A3C', text: '#F6EA28' },
    { id: 'ink', label: 'noir', border: '#FAF8F2', bg: '#151816', text: '#FAF8F2' },
    { id: 'red', label: 'pop red', border: '#FFF8EC', bg: '#E32920', text: '#FFFFFF' }
  ];

  // Font sizes scaled for 2x HD canvas
  const CAPTION_FONTS = {
    typewriter: { css: '700 56px "Space Mono", "Courier New", monospace', letterSpacing: 4 },
    serif: { css: 'italic 700 68px "Fraunces", Georgia, serif', letterSpacing: 2 },
    handwritten: { css: '700 88px "Caveat", cursive', letterSpacing: 0 },
    stamp: { css: '700 60px "DM Sans", sans-serif', letterSpacing: 8, uppercase: true }
  };

  /* ==================== VECTOR STICKER PACK ==================== */
  let _measureCtx = null;
  function getMeasureCtx() {
    if (!_measureCtx) {
      _measureCtx = document.createElement('canvas').getContext('2d');
    }
    return _measureCtx;
  }

  function measureCustomStampSize(text) {
    const ctx = getMeasureCtx();
    ctx.font = '700 24px "Space Mono", monospace';
    const w = Math.max(106, Math.ceil(ctx.measureText(text).width + 32));
    return { w, h: 46 };
  }

  function drawStampBadge(ctx, text, borderColor, bgColor, textColor) {
    ctx.save();
    ctx.font = '700 24px "Space Mono", monospace';
    const w = Math.max(106, Math.ceil(ctx.measureText(text).width + 32));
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
        ctx.beginPath();
        ctx.moveTo(-44, 0);
        ctx.quadraticCurveTo(-20, -28, 0, -10);
        ctx.quadraticCurveTo(20, -28, 44, 0);
        ctx.quadraticCurveTo(0, -4, -44, 0);
        ctx.fill();
        ctx.stroke();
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
      h: 46,
      draw(ctx) { drawStampBadge(ctx, 'SMILE!', '#D63826', '#FFF8EC', '#D63826'); }
    },
    {
      id: 'stamp-xoxo',
      label: 'XOXO',
      badge: 'XOXO',
      w: 116,
      h: 46,
      draw(ctx) { drawStampBadge(ctx, 'XOXO', '#F7EFE4', '#7A2029', '#F7EFE4'); }
    },
    {
      id: 'stamp-flash',
      label: 'FLASH!',
      badge: 'FLASH!',
      w: 132,
      h: 46,
      draw(ctx) { drawStampBadge(ctx, 'FLASH!', '#221915', '#F2C14E', '#221915'); }
    },
    {
      id: 'stamp-bff',
      label: 'BFF ♥',
      badge: 'BFF ♥',
      w: 124,
      h: 46,
      draw(ctx) { drawStampBadge(ctx, 'BFF ♥', '#F5EFE3', '#1C2A40', '#E8BE6E'); }
    },
    {
      id: 'stamp-live',
      label: 'GOOD VIBES',
      badge: 'GOOD VIBES',
      w: 168,
      h: 46,
      draw(ctx) { drawStampBadge(ctx, 'GOOD VIBES', '#F6EA28', '#288A3C', '#F6EA28'); }
    },
    {
      id: 'stamp-78',
      label: '☞ SNAP!',
      badge: '☞ SNAP!',
      w: 144,
      h: 46,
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
    swapSides: false, // canonical Host/Guest side swap (synced in 2P)
    // Capture & Fine Tone
    layout: 'strip4', // 'strip4' | 'strip3' | 'grid2x2' | 'polaroid'
    timerMode: 'auto3', // 'auto3' | 'auto5' | 'single3' | 'manual'
    burstDelayMs: 900, // 900ms classic | 1500ms relaxed
    filterId: 'natural',
    filterStrength: 100,
    exposure: 0, // -35 to +45
    contrast: 0, // -40 to +40
    warmth: 0, // -40 to +40
    saturation: 0, // -50 to +50
    fade: 0, // 0 to 40
    partnerBalance: 0, // -35 (brighten local) to +35 (brighten remote)
    posePromptsEnabled: false,
    activePoses: [],
    flashEnabled: true,
    showCropGuide: false,

    // Camera & Audio
    soundEnabled: true,
    mirror: true,
    facingMode: 'user',
    selectedDeviceId: '',
    videoDevices: [],
    localStream: null,
    remoteStream: null,
    placeholderStream: null,
    cameraReady: false,
    micEnabled: false,
    micStream: null,
    nativeZoomCaps: null, // { min, max, step } if hardware zoom supported

    // Camera Zoom (Smooth Hardware or GPU-Composited Pinch Zoom, 1x–3x)
    cameraZoom: 1,
    cameraZoomCurrent: 1,
    cameraZoomMax: 3,
    cameraZoomRaf: 0,
    cameraZoomLastTs: 0,
    cameraZoomLastLabel: '',
    vfPinch: null,

    // Capture State
    // Each slot: { id, shotKey, local, remote, remoteIsHD, mode, hostIsLocal, localIsPlaceholder, adjust }
    slots: [null, null, null, null],
    isCapturing: false,
    captureAbort: false,
    captureStartedAt: 0,
    retakeSlotIndex: null,
    retakeReturnToStudio: false,
    swapSourceSlotIndex: null,
    uploadTargetSlotIndex: null,
    selectedSlotBarIndex: null,
    dragSlotIndex: null,
    userChoseSplit: false,
    suppressPersist: false,

    // Studio Styling
    activeStudioTab: 'frame',
    frameColorId: 'cream',
    customPaperHex: '#FAF8F2',
    framePatternId: 'solid',
    cornerStyle: 'sharp', // 'sharp' | 'rounded'
    adjustSlotIndex: -1, // -1 (none) or 0..3
    caption: "snapmatic '26",
    captionFont: 'typewriter',
    showDateStamp: true,
    customDateText: '',
    dateFormat: 'retro', // 'retro' | 'dots' | 'iso'
    datePlacement: 'last', // 'last' | 'all'
    showGrain: false,
    showVignette: false,
    showLightLeaks: false,
    showHallmark: true,
    comparingOriginal: false,

    // Stickers, Freeform Text, Custom Images & Doodles (normalized 0..1 coordinates)
    stickers: [],
    stickerImageCache: new Map(), // dataUrl -> HTMLImageElement
    stickerUndoStack: [],
    stickerRedoStack: [],
    selectedStickerId: null,
    activeStampStyle: 'classic',
    textOverlayMode: 'stamp', // 'stamp' | 'free'
    stampFont: 'typewriter',
    sliderUndoArmed: false,
    doodleMode: false,
    doodleTool: 'pen', // 'pen' | 'highlighter' | 'neon' | 'eraser' | 'pan'
    doodleColor: '#F6EA28',
    customDoodleHex: '#F6EA28',
    brushSize: 8,
    doodles: [],
    doodleRedoStack: [],
    activeStroke: null,
    activeStrokeStartedAt: 0,
    spacePanActive: false,

    // Canvas caches & interaction
    baseStripCanvas: null,
    doodleLayerCanvas: null,
    doodleScratchCanvas: null,
    doodleCacheDirty: true,
    baseDirty: true,
    studioRenderRaf: 0,
    studioZoom: 1,
    studioZoomCurrent: 1,
    studioZoomMax: 4,
    studioPanX: 0,
    studioPanY: 0,
    studioPanXCurrent: 0,
    studioPanYCurrent: 0,
    studioViewportRaf: 0,
    studioViewportLastTs: 0,
    grainTile: null,
    exposureLutCache: new Map(),
    filteredCache: new Map(),
    slotBlobCache: new Map(), // slotId -> { localBlob, remoteBlob }
    dragOp: null,
    activePointers: new Map(),
    stagePointers: new Map(),
    pinchOp: null,
    stagePinchOp: null,
    stagePanOp: null,
    stripRevision: 0,
    lastSavedStripRevision: -1,
    lastSavedGalleryItemId: null,
    hasExportedCurrentRoll: false,
    sessionSaveTimer: null,
    boothSyncTimer: null,
    liveStyleSyncTimer: null,
    camStateSyncTimer: null,

    // Confirm modal
    confirmResolver: null,

    // Print reveal
    printTimeoutId: null,

    // Gallery (IndexedDB full-res PNGs + editable project snapshots)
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
      liveStyleSync: false,
      remoteMirror: false,
      remoteZoom: 1,
      remoteMicEnabled: false,
      joinTimeoutId: null,
      rttMs: 160,
      peer: null,
      dataConn: null,
      mediaCall: null,
      voiceCall: null,
      manualPc: null,
      manualDc: null,
      manualSilentTrack: null,
      manualSilentCtx: null,
      incomingFrames: new Map(),
      incomingMessages: new Map(),
      pendingRemoteFrames: new Map(), // shotKey -> HTMLCanvasElement
      sendQueue: [],
      sendingFrame: false,
      inFlightTransfers: 0
    }
  };

  /* ==================== DOM REFERENCES ==================== */
  const dom = {};
  const IDS = [
    'modeSoloBtn', 'modeTogetherBtn', 'privacyBadge', 'privacyBadgeText',
    'soundToggleBtn', 'soundIconOn', 'soundIconOff', 'galleryOpenBtn', 'galleryCount',
    'boothView', 'boothStatusLed', 'boothStatusText', 'shotCounterDisplay',
    'hdSyncBadge', 'audioUnlockBtn',
    'togetherRoomPill', 'togetherRoomPillText', 'viewfinderWrap', 'splitViewfinder',
    'localPane', 'localVideo', 'localPaneBadge', 'localCropGuide', 'zoomControls', 'zoomOutBtn', 'zoomResetBtn', 'zoomInBtn',
    'remotePane', 'remoteVideo', 'remotePaneBadge', 'remoteCropGuide',
    'waitingFriendOverlay', 'waitingOpenInviteBtn', 'livePaperStrip', 'liveStripCaption',
    'mobileSlotActionBar', 'slotBarLabel', 'slotBarRetakeBtn', 'slotBarReplaceBtn',
    'slotBarSwapBtn', 'slotBarDeleteBtn', 'slotBarCloseBtn',
    'activeLayoutLabel', 'activeTimerLabel', 'activeFilterLabel', 'activeSplitLabel', 'dockTogetherQuickBtn',
    'cameraFallback', 'fallbackMessage', 'retryCameraBtn', 'fallbackUploadBtn',
    'countdownOverlay', 'countdownNumber', 'countdownSub', 'flashOverlay',
    'poseCuePill', 'poseCueText', 'poseCueRerollBtn',
    'retakeBanner', 'retakeBannerText', 'cancelRetakeBtn',
    'micToggleBtn', 'remoteVoiceAudio', 'cameraSelectWrap', 'cameraSelect', 'flipCamBtn', 'mirrorToggleBtn',
    'filmSlotsContainer', 'clearRollBtn', 'developStripBtn', 'developBtnText',
    'shutterBtn', 'shutterLabel', 'uploadPhotosBtn', 'photoFileInput', 'slotFileInput',
    'togetherControls', 'splitStyleGroup', 'boothSwapSidesBtn', 'openTogetherModalBtn', 'togetherModalBtnLabel',
    'layoutSelector', 'cropGuideToggle', 'cropGuideState',
    'timerSelector', 'flashToggle', 'flashState', 'posePromptToggle', 'posePromptState', 'rerollPosesBtn', 'burstPaceBtn', 'burstPaceValue',
    'boothFilterList', 'boothExposureSlider', 'boothExposureValue', 'boothExposureResetBtn',
    'studioView', 'backToBoothBtn', 'studioMoreBtn', 'studioMorePopover', 'studioMore2pDivider', 'liveSyncStyleWrap', 'liveSyncStyleToggle', 'liveSyncStyleState', 'newSessionBtn', 'resetStudioBtn', 'syncStyleBtn', 'resyncFramesBtn',
    'exportPopoverBtn', 'exportPopover', 'downloadPngBtn', 'downloadJpgBtn', 'exportStoryCardBtn', 'exportPrintSheetBtn', 'exportIndividualBtn',
    'shareStripBtn', 'shareStripLabel', 'saveGalleryBtn',
    'studioWorkspace', 'canvasStageInner', 'stripCanvas', 'studioZoomBtn', 'compareOrigBtn', 'studioRetakeRow', 'canvasHint',
    'studioLayoutSelector', 'studioTogetherSplitWrap', 'studioSplitSelector', 'studioSwapSidesBtn',
    'partnerBalanceSlider', 'partnerBalanceValue', 'partnerBalanceResetBtn',
    'frameAdjustGroup', 'frameAdjustResetBtn', 'frameAdjustSelector', 'frameAdjustControls',
    'slotZoomSlider', 'slotZoomValue', 'slotPanXSlider', 'slotPanXValue', 'slotPanYSlider', 'slotPanYValue', 'slotFlipBtn', 'slotRotateBtn',
    'frameColorSwatches', 'customFrameColorInput', 'framePatternList', 'cornerStyleSelector', 'captionInput', 'captionFontSelector',
    'dateStampToggle', 'dateStampOptions', 'customDateInput', 'dateFormatSelector', 'datePlacementSelector',
    'grainToggle', 'vignetteToggle', 'lightLeakToggle', 'hallmarkToggle',
    'studioFilterList', 'filterStrengthSlider', 'filterStrengthValue', 'filterStrengthResetBtn',
    'studioExposureSlider', 'studioExposureValue', 'studioExposureResetBtn',
    'resetToneBtn', 'contrastSlider', 'contrastValue', 'warmthSlider', 'warmthValue', 'saturationSlider', 'saturationValue', 'fadeSlider', 'fadeValue',
    'stickerGrid', 'textOverlayModeSelector', 'stampFontSelector', 'customStampInput', 'addCustomStampBtn', 'stampStylePicker',
    'selectedStickerBar', 'editSelectedTextWrap', 'editSelectedTextInput', 'stickerResetTransformBtn', 'stickerBringFrontBtn', 'stickerSendBackBtn',
    'stickerFlipBtn', 'stickerDuplicateBtn', 'stickerDeleteBtn',
    'stickerScaleSlider', 'stickerScaleValue', 'stickerRotateSlider', 'stickerRotateValue',
    'uploadStickerBtn', 'stickerFileInput', 'stickerUndoBtn', 'stickerRedoBtn', 'clearStickersBtn',
    'doodleToolSelector', 'doodleColorSwatches', 'customDoodleColorInput',
    'brushSizeSlider', 'brushSizeValue', 'brushSizePreview',
    'doodleUndoBtn', 'doodleRedoBtn', 'doodleClearBtn',
    'popoverBackdrop', 'printRevealOverlay', 'printRevealImg',
    'togetherModal', 'closeTogetherModalBtn', 'peerConnectedView', 'connectedRoomLabel',
    'connectedMethodLabel', 'modalResyncFramesBtn', 'disconnectPeerBtn',
    'reconnectBanner', 'reconnectBannerText', 'reconnectPeerBtn',
    'peerSetupView', 'peerJsUnavailableNotice',
    'createRoomBtn', 'hostRoomBox', 'roomQrWrap', 'roomQrCanvas', 'hostRoomCodeDisplay', 'copyRoomCodeBtn',
    'copyInviteLinkBtn', 'nativeShareLinkBtn', 'hostWaitingStatus',
    'joinCodeInput', 'joinRoomBtn', 'joinStatusMsg', 'customIceInput', 'saveCustomIceBtn', 'resetCustomIceBtn',
    'manualHostBtn', 'manualOfferSection', 'manualOfferOutput', 'copyManualOfferBtn',
    'manualAnswerInput', 'manualApplyAnswerBtn', 'manualGuestOfferInput',
    'manualCreateAnswerBtn', 'manualAnswerSection', 'manualAnswerOutput',
    'copyManualAnswerBtn', 'manualStatusMsg',
    'galleryBackdrop', 'galleryDrawer', 'closeGalleryBtn', 'clearGalleryBtn', 'galleryGrid', 'galleryEmpty',
    'galleryLightbox', 'lightboxCloseBtn', 'lightboxImg', 'lightboxMeta',
    'lightboxDownloadBtn', 'lightboxShareBtn', 'lightboxEditBtn', 'lightboxDeleteBtn',
    'confirmModal', 'confirmTitle', 'confirmMessage', 'confirmCancelBtn', 'confirmOkBtn',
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

  function formatRetroDate(d = new Date(), fmt = state.dateFormat || 'retro') {
    const custom = (state.customDateText || '').trim();
    if (custom) return custom;
    const yyyy = String(d.getFullYear());
    const yy = yyyy.slice(-2);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    if (fmt === 'dots') return `${mm}.${dd}.${yy}`;
    if (fmt === 'iso') return `${yyyy}-${mm}-${dd}`;
    return `'${yy} ${mm} ${dd}`;
  }

  function saveUserPrefs() {
    try {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify({
        timerMode: state.timerMode,
        burstDelayMs: state.burstDelayMs,
        flashEnabled: state.flashEnabled,
        soundEnabled: state.soundEnabled,
        showCropGuide: state.showCropGuide,
        posePromptsEnabled: state.posePromptsEnabled
      }));
    } catch (_) {}
  }

  function loadUserPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_STORAGE_KEY);
      if (!raw) return;
      const p = JSON.parse(raw);
      if (p && typeof p === 'object') {
        if (['auto3', 'auto5', 'single3', 'manual'].includes(p.timerMode)) state.timerMode = p.timerMode;
        if (p.burstDelayMs === 900 || p.burstDelayMs === 1500) state.burstDelayMs = p.burstDelayMs;
        if (typeof p.flashEnabled === 'boolean') state.flashEnabled = p.flashEnabled;
        if (typeof p.soundEnabled === 'boolean') state.soundEnabled = p.soundEnabled;
        if (typeof p.showCropGuide === 'boolean') state.showCropGuide = p.showCropGuide;
        if (typeof p.posePromptsEnabled === 'boolean') state.posePromptsEnabled = p.posePromptsEnabled;
      }
    } catch (_) {}
  }

  function markStripChanged() {
    state.stripRevision++;
    if (!state.suppressPersist) {
      scheduleSessionSave();
      if (state.view === 'studio' && state.p2p.connected && state.p2p.liveStyleSync) {
        clearTimeout(state.liveStyleSyncTimer);
        state.liveStyleSyncTimer = setTimeout(() => {
          sendFullStyleSyncToPartner(false);
        }, 280);
      }
    }
  }

  function updateBodyScrollLock() {
    const anyModalOpen =
      (dom.togetherModal && !dom.togetherModal.classList.contains('is-hidden')) ||
      (dom.galleryDrawer && !dom.galleryDrawer.classList.contains('is-hidden')) ||
      (dom.galleryLightbox && !dom.galleryLightbox.classList.contains('is-hidden')) ||
      (dom.confirmModal && !dom.confirmModal.classList.contains('is-hidden')) ||
      (dom.printRevealOverlay && !dom.printRevealOverlay.classList.contains('is-hidden'));
    document.body.classList.toggle('is-modal-open', Boolean(anyModalOpen));
  }

  function isAnyOverlayOpen() {
    return (
      (dom.togetherModal && !dom.togetherModal.classList.contains('is-hidden')) ||
      (dom.galleryDrawer && !dom.galleryDrawer.classList.contains('is-hidden')) ||
      (dom.galleryLightbox && !dom.galleryLightbox.classList.contains('is-hidden')) ||
      (dom.confirmModal && !dom.confirmModal.classList.contains('is-hidden')) ||
      (dom.printRevealOverlay && !dom.printRevealOverlay.classList.contains('is-hidden'))
    );
  }

  function showConfirmModal({ title = 'confirm action', message = 'are you sure?', confirmLabel = 'confirm', danger = true } = {}) {
    if (state.confirmResolver) {
      state.confirmResolver(false);
      state.confirmResolver = null;
    }
    dom.confirmTitle.textContent = title;
    dom.confirmMessage.textContent = message;
    dom.confirmOkBtn.textContent = confirmLabel;
    dom.confirmOkBtn.className = danger ? 'btn-red btn-sm' : 'btn-yellow btn-sm';
    dom.confirmModal.classList.remove('is-hidden');
    updateBodyScrollLock();
    dom.confirmCancelBtn.focus();
    return new Promise((resolve) => {
      state.confirmResolver = resolve;
    });
  }

  function closeConfirmModal(accepted = false) {
    if (dom.confirmModal) dom.confirmModal.classList.add('is-hidden');
    updateBodyScrollLock();
    if (state.confirmResolver) {
      const fn = state.confirmResolver;
      state.confirmResolver = null;
      fn(Boolean(accepted));
    }
  }

  function showToast(msg, duration = 2600) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = String(msg).toLowerCase();
    dom.toastContainer.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s';
      setTimeout(() => el.remove(), 260);
    }, duration);
  }

  async function copyText(text, successMsg = 'copied to clipboard') {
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
      showToast('could not copy automatically — select and copy manually');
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

  function hexToCustomFrameConfig(hex) {
    const clean = /^#[0-9a-f]{6}$/i.test(hex || '') ? hex : '#FAF8F2';
    const r = parseInt(clean.slice(1, 3), 16);
    const g = parseInt(clean.slice(3, 5), 16);
    const b = parseInt(clean.slice(5, 7), 16);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const isDark = lum < 0.52;
    const shift = isDark ? 24 : -22;
    const alt = `#${[r, g, b].map((v) => clampByte(v + shift).toString(16).padStart(2, '0')).join('')}`;
    return {
      id: 'custom',
      name: 'Custom',
      bg: clean,
      ink: isDark ? '#FAF8F2' : '#112215',
      accent: isDark ? '#F6EA28' : '#E32920',
      alt,
      polkaColor: isDark ? '#F6EA28' : '#E32920',
      isDark
    };
  }

  function getFrameColorConfig(colorId = state.frameColorId) {
    if (colorId === 'custom') return hexToCustomFrameConfig(state.customPaperHex);
    return FRAME_COLORS.find((c) => c.id === colorId) || FRAME_COLORS[0];
  }

  // High-quality progressive resampling for sharp downscaling + optional per-slot framing adjust
  function drawImageCoverHQ(ctx, source, dx, dy, dw, dh, adjust = null) {
    const sw = source.videoWidth || source.naturalWidth || source.width;
    const sh = source.videoHeight || source.naturalHeight || source.height;
    if (!sw || !sh || !dw || !dh) return;

    const adj = adjust || {};
    const rotDeg = ((Number(adj.rotation) || 0) % 360 + 360) % 360;
    const isQuarter = rotDeg === 90 || rotDeg === 270;
    const flipX = Boolean(adj.flipX);
    const zoom = Math.max(1, Math.min(2.5, Number(adj.zoom) || 1));
    const panX = Math.max(-50, Math.min(50, Number(adj.panX) || 0)) / 100;
    const panY = Math.max(-50, Math.min(50, Number(adj.panY) || 0)) / 100;

    // If rotated or flipped, transform into a local rotated coordinate frame
    if (rotDeg !== 0 || flipX) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(dx, dy, dw, dh);
      ctx.clip();
      ctx.translate(dx + dw / 2, dy + dh / 2);
      if (flipX) ctx.scale(-1, 1);
      if (rotDeg !== 0) ctx.rotate((rotDeg * Math.PI) / 180);
      const targetW = isQuarter ? dh : dw;
      const targetH = isQuarter ? dw : dh;
      drawImageCoverHQ(ctx, source, -targetW / 2, -targetH / 2, targetW, targetH, { zoom, panX: adj.panX, panY: adj.panY });
      ctx.restore();
      return;
    }

    const srcRatio = sw / sh;
    const dstRatio = dw / dh;
    let baseW = sw;
    let baseH = sh;

    if (srcRatio > dstRatio) {
      baseW = sh * dstRatio;
    } else {
      baseH = sw / dstRatio;
    }

    const sWidth = baseW / zoom;
    const sHeight = baseH / zoom;
    const maxShiftX = Math.max(0, (sw - sWidth) / 2);
    const maxShiftY = Math.max(0, (sh - sHeight) / 2);
    const sx = (sw - sWidth) / 2 - panX * 2 * maxShiftX;
    const sy = (sh - sHeight) / 2 - panY * 2 * maxShiftY;

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Progressive intermediate step when downscaling > 2.2x to avoid aliasing/softness
    if (sWidth > dw * 2.2 && sHeight > dh * 2.2) {
      const midW = Math.max(1, Math.round(dw * 2));
      const midH = Math.max(1, Math.round(dh * 2));
      const tmp = document.createElement('canvas');
      tmp.width = midW;
      tmp.height = midH;
      const tctx = tmp.getContext('2d');
      tctx.imageSmoothingEnabled = true;
      tctx.imageSmoothingQuality = 'high';
      tctx.drawImage(source, sx, sy, sWidth, sHeight, 0, 0, midW, midH);
      ctx.drawImage(tmp, 0, 0, midW, midH, dx, dy, dw, dh);
    } else {
      ctx.drawImage(source, sx, sy, sWidth, sHeight, dx, dy, dw, dh);
    }
    ctx.restore();
  }

  /* ==================== CAMERA, CROP GUIDES & UPLOAD ENGINE ==================== */
  function getActiveCameraZoom() {
    if (!state.cameraReady) return 1;
    // If native hardware zoom is active, the video track itself is already zoomed
    if (state.nativeZoomCaps) return 1;
    const z = state.cameraZoomCurrent;
    return Number.isFinite(z) && z > 1.005 ? z : 1;
  }

  function applyHardwareZoomIfSupported(targetZoom) {
    if (!state.nativeZoomCaps || !state.localStream) return false;
    const track = state.localStream.getVideoTracks()[0];
    if (!track || !track.applyConstraints) return false;
    const { min, max } = state.nativeZoomCaps;
    const clamped = Math.min(max, Math.max(min, targetZoom));
    track.applyConstraints({ advanced: [{ zoom: clamped }] }).catch(() => {
      state.nativeZoomCaps = null;
      applyCameraZoomTransform();
    });
    return true;
  }

  function applyCameraZoomTransform() {
    if (!dom.localVideo) return;
    const z = state.cameraReady && !state.nativeZoomCaps ? Math.max(1, state.cameraZoomCurrent) : 1;
    const sx = (state.mirror ? -1 : 1) * z;
    dom.localVideo.style.transform = `translate3d(0, 0, 0) scale3d(${sx.toFixed(5)}, ${z.toFixed(5)}, 1)`;
  }

  function applyRemoteVideoTransform() {
    if (!dom.remoteVideo) return;
    const z = Math.max(1, Math.min(3, state.p2p.remoteZoom || 1));
    const sx = (state.p2p.remoteMirror ? -1 : 1) * z;
    dom.remoteVideo.style.transform = `translate3d(0, 0, 0) scale3d(${sx.toFixed(5)}, ${z.toFixed(5)}, 1)`;
  }

  function broadcastCamStateToPeer() {
    if (!state.p2p.connected) return;
    clearTimeout(state.camStateSyncTimer);
    state.camStateSyncTimer = setTimeout(() => {
      if (!state.p2p.connected) return;
      sendPeerMessage({
        type: 'peer_cam_state',
        mirror: Boolean(state.mirror),
        zoom: state.nativeZoomCaps ? 1 : Number(Math.max(1, state.cameraZoom).toFixed(2))
      });
    }, 60);
  }

  function updateZoomUI() {
    if (dom.zoomControls) {
      dom.zoomControls.classList.toggle('is-hidden', !state.cameraReady);
      const isZoomed = state.cameraReady && (state.cameraZoomCurrent >= 1.05 || state.cameraZoom >= 1.05);
      dom.zoomControls.classList.toggle('is-zoomed', isZoomed);
    }
    if (!dom.zoomResetBtn) return;
    const z = state.cameraReady ? Math.max(1, state.cameraZoomCurrent) : 1;
    const label = `${z.toFixed(1)}×`;
    if (label !== state.cameraZoomLastLabel) {
      state.cameraZoomLastLabel = label;
      dom.zoomResetBtn.textContent = label;
    }
    if (dom.zoomOutBtn) dom.zoomOutBtn.disabled = z <= 1.02;
    if (dom.zoomInBtn) dom.zoomInBtn.disabled = z >= state.cameraZoomMax - 0.02;
  }

  function stopCameraZoomAnim() {
    if (state.cameraZoomRaf) {
      cancelAnimationFrame(state.cameraZoomRaf);
      state.cameraZoomRaf = 0;
    }
    state.cameraZoomLastTs = 0;
  }

  function stepCameraZoomAnim(ts) {
    state.cameraZoomRaf = 0;
    const dt = state.cameraZoomLastTs
      ? Math.min(0.05, Math.max(0.001, (ts - state.cameraZoomLastTs) / 1000))
      : 1 / 60;
    state.cameraZoomLastTs = ts;

    const diff = state.cameraZoom - state.cameraZoomCurrent;
    if (Math.abs(diff) < 0.0012) {
      state.cameraZoomCurrent = state.cameraZoom;
      state.cameraZoomLastTs = 0;
      if (state.nativeZoomCaps) applyHardwareZoomIfSupported(state.cameraZoomCurrent);
      applyCameraZoomTransform();
      updateZoomUI();
      return;
    }

    const speed = state.vfPinch ? 38 : 16;
    const alpha = 1 - Math.exp(-dt * speed);
    state.cameraZoomCurrent += diff * alpha;
    if (state.nativeZoomCaps) applyHardwareZoomIfSupported(state.cameraZoomCurrent);
    applyCameraZoomTransform();
    updateZoomUI();

    state.cameraZoomRaf = requestAnimationFrame(stepCameraZoomAnim);
  }

  function setCameraZoom(nextZoom, immediate = false) {
    if (!state.cameraReady && !immediate) return;
    let clamped = Number(nextZoom);
    if (!Number.isFinite(clamped)) clamped = 1;
    clamped = Math.min(state.cameraZoomMax, Math.max(1, clamped));
    if (clamped < 1.005) clamped = 1;

    state.cameraZoom = clamped;
    broadcastCamStateToPeer();

    if (immediate) {
      stopCameraZoomAnim();
      state.cameraZoomCurrent = clamped;
      if (state.nativeZoomCaps) applyHardwareZoomIfSupported(clamped);
      applyCameraZoomTransform();
      updateZoomUI();
      return;
    }

    if (!state.cameraZoomRaf) {
      state.cameraZoomLastTs = 0;
      state.cameraZoomRaf = requestAnimationFrame(stepCameraZoomAnim);
    }
  }

  function resetCameraZoomState() {
    stopCameraZoomAnim();
    state.cameraZoom = 1;
    state.cameraZoomCurrent = 1;
    state.cameraZoomLastLabel = '';
    state.vfPinch = null;
    if (state.nativeZoomCaps) applyHardwareZoomIfSupported(1);
    applyCameraZoomTransform();
    updateZoomUI();
    broadcastCamStateToPeer();
  }

  function stopCameraTracks(stream = state.localStream) {
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      if (stream === state.localStream) {
        state.localStream = null;
        resetCameraZoomState();
      }
    }
  }

  async function refreshCameraList() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const vids = all.filter((d) => d.kind === 'videoinput');
      state.videoDevices = vids;

      const isTouch = window.matchMedia && window.matchMedia('(hover: none)').matches;
      if (dom.cameraSelect && dom.cameraSelectWrap) {
        if (vids.length > 1 && !isTouch) {
          dom.cameraSelect.innerHTML = '';
          vids.forEach((dev, i) => {
            const opt = document.createElement('option');
            opt.value = dev.deviceId;
            opt.textContent = (dev.label || `camera ${i + 1}`).toLowerCase().slice(0, 24);
            dom.cameraSelect.appendChild(opt);
          });
          if (state.selectedDeviceId && vids.some((d) => d.deviceId === state.selectedDeviceId)) {
            dom.cameraSelect.value = state.selectedDeviceId;
          }
          dom.cameraSelectWrap.classList.remove('is-hidden');
        } else {
          dom.cameraSelectWrap.classList.add('is-hidden');
        }
      }

      // Hide flip on single-camera desktop systems so clicking it doesn't break mirror
      if (dom.flipCamBtn) {
        dom.flipCamBtn.classList.toggle('is-hidden', vids.length <= 1 && !isTouch);
      }
    } catch (_) {
      // Ignore device enumeration failure
    }
  }

  async function acquireVideoStream(facing, deviceId) {
    const baseConstraints = deviceId
      ? { deviceId: { exact: deviceId } }
      : { facingMode: { ideal: facing } };

    const tiers = [
      { ...baseConstraints, width: { ideal: 1920 }, height: { ideal: 1440 } },
      { ...baseConstraints, width: { ideal: 1920 }, height: { ideal: 1080 } },
      { ...baseConstraints, width: { ideal: 1280 }, height: { ideal: 960 } },
      deviceId ? { deviceId: { exact: deviceId } } : true
    ];

    let lastErr = null;
    for (const video of tiers) {
      try {
        return await navigator.mediaDevices.getUserMedia({ video, audio: false });
      } catch (err) {
        lastErr = err;
        if (err && (err.name === 'NotAllowedError' || err.name === 'NotFoundError' || err.name === 'NotReadableError')) {
          throw err;
        }
      }
    }
    throw lastErr || new Error('Camera unavailable');
  }

  async function startCamera(facing = state.facingMode, deviceId = '') {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showCameraFallback(
        window.isSecureContext
          ? 'your browser does not support live camera capture. upload photos instead.'
          : 'live camera requires https (or localhost). upload photos now, or open over https.'
      );
      return false;
    }

    const prevStream = state.localStream;
    let newStream = null;
    try {
      try {
        newStream = await acquireVideoStream(facing, deviceId);
      } catch (err) {
        // Mobile hardware often requires releasing the active camera before opening the other lens
        if (prevStream && err && (err.name === 'NotReadableError' || err.name === 'AbortError' || err.name === 'OverconstrainedError')) {
          stopCameraTracks(prevStream);
          newStream = await acquireVideoStream(facing, deviceId);
        } else {
          throw err;
        }
      }

      if (prevStream && prevStream !== newStream) {
        stopCameraTracks(prevStream);
      }

      state.localStream = newStream;
      state.cameraReady = true;
      state.facingMode = facing;

      const vTrack = newStream.getVideoTracks()[0];
      const settings = vTrack && vTrack.getSettings ? vTrack.getSettings() : {};
      if (settings.deviceId) state.selectedDeviceId = settings.deviceId;
      const actualFacing = settings.facingMode || (deviceId ? 'user' : facing);
      state.mirror = actualFacing !== 'environment';

      // Detect native optical/digital hardware zoom if supported by the camera
      state.nativeZoomCaps = null;
      state.cameraZoomMax = 3;
      if (vTrack && typeof vTrack.getCapabilities === 'function') {
        try {
          const caps = vTrack.getCapabilities();
          if (caps && caps.zoom && typeof caps.zoom.min === 'number' && typeof caps.zoom.max === 'number' && caps.zoom.max > caps.zoom.min) {
            state.nativeZoomCaps = {
              min: Math.max(1, caps.zoom.min),
              max: Math.min(5, caps.zoom.max),
              step: caps.zoom.step || 0.1
            };
            state.cameraZoomMax = Math.min(4, state.nativeZoomCaps.max);
          }
        } catch (_) {}
      }

      resetCameraZoomState();
      updateMirrorUI();

      dom.localVideo.srcObject = newStream;
      await dom.localVideo.play().catch(() => {});
      dom.cameraFallback.classList.add('is-hidden');
      setBoothStatus(state.p2p.connected ? 'linked · p2p' : 'ready', 'ready');

      replaceOutgoingVideoTrack(newStream);
      await refreshCameraList();
      updateCropGuides();
      return true;
    } catch (err) {
      // If a working camera was still running when flip failed, keep it alive!
      if (prevStream && prevStream.getVideoTracks().some((t) => t.readyState === 'live')) {
        state.localStream = prevStream;
        showToast('could not switch camera — keeping current lens');
        return false;
      }

      state.cameraReady = false;
      resetCameraZoomState();
      let msg = 'allow camera access to shoot live, or upload photos from your device.';
      if (err && err.name === 'NotAllowedError') {
        msg = 'camera permission was blocked. enable camera in browser settings or upload photos.';
      } else if (err && err.name === 'NotFoundError') {
        msg = 'no camera detected on this device. upload photos to build a strip.';
      } else if (!window.isSecureContext) {
        msg = 'phones require https for camera access. upload photos or open over https.';
      }
      showCameraFallback(msg);
      return false;
    }
  }

  function showCameraFallback(message) {
    dom.fallbackMessage.textContent = message;
    dom.cameraFallback.classList.remove('is-hidden');
    setBoothStatus('upload mode', 'amber');
  }

  function getOutgoingStream() {
    if (state.localStream) return state.localStream;
    if (!state.placeholderStream) {
      const c = document.createElement('canvas');
      c.width = 640;
      c.height = 480;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#1E6E2F';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.fillStyle = '#F6EA28';
      ctx.font = '700 26px "Space Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('SNAPMATIC PARTNER', c.width / 2, c.height / 2 - 14);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '500 18px sans-serif';
      ctx.fillText('camera off / upload mode', c.width / 2, c.height / 2 + 20);
      state.placeholderStream = c.captureStream ? c.captureStream(4) : null;
    }
    return state.placeholderStream;
  }

  function replaceOutgoingVideoTrack(newStream) {
    const newTrack = newStream && newStream.getVideoTracks()[0];
    if (!newTrack) return;

    if (state.p2p.mediaCall && state.p2p.mediaCall.peerConnection) {
      const senders = state.p2p.mediaCall.peerConnection.getSenders();
      const videoSender = senders.find((s) => s.track && s.track.kind === 'video');
      if (videoSender) {
        videoSender.replaceTrack(newTrack).catch(() => {});
      } else if (state.p2p.peer && state.p2p.partnerPeerId) {
        const call = state.p2p.peer.call(state.p2p.partnerPeerId, newStream);
        if (call) wirePeerJsMediaCall(call);
      }
    } else if (state.p2p.connected && state.p2p.method === 'peerjs' && state.p2p.peer && state.p2p.partnerPeerId) {
      // Initiate media call if peer connected earlier without captureStream / camera
      const call = state.p2p.peer.call(state.p2p.partnerPeerId, newStream);
      if (call) wirePeerJsMediaCall(call);
    }
    if (state.p2p.manualPc) {
      const senders = state.p2p.manualPc.getSenders();
      const videoSender = senders.find((s) => s.track && s.track.kind === 'video');
      if (videoSender) videoSender.replaceTrack(newTrack).catch(() => {});
    }
  }

  function updateCropGuides() {
    const guides = [
      { el: dom.localCropGuide, pane: dom.localPane },
      { el: dom.remoteCropGuide, pane: dom.remotePane }
    ];
    if (!state.showCropGuide) {
      guides.forEach(({ el }) => el && el.classList.add('is-hidden'));
      return;
    }

    const cfg = getLayoutConfig();
    const slotRect = cfg.slots[0];
    let targetRatio = slotRect.w / slotRect.h;

    if (state.mode === 'together') {
      const effectiveSplit = state.splitStyle === 'alternate' && cfg.count === 1 ? 'side' : state.splitStyle;
      if (effectiveSplit === 'side') targetRatio = (slotRect.w / 2) / slotRect.h;
      else if (effectiveSplit === 'stack') targetRatio = slotRect.w / (slotRect.h / 2);
    }

    guides.forEach(({ el, pane }) => {
      if (!el || !pane) return;
      const pw = pane.clientWidth;
      const ph = pane.clientHeight;
      if (!pw || !ph) return;
      const paneRatio = pw / ph;
      let gw = pw;
      let gh = ph;
      if (paneRatio > targetRatio) {
        gw = Math.round(ph * targetRatio);
      } else {
        gh = Math.round(pw / targetRatio);
      }
      el.style.width = `${Math.max(20, gw - 2)}px`;
      el.style.height = `${Math.max(20, gh - 2)}px`;
      el.classList.remove('is-hidden');
    });
  }

  function captureVideoFrameToCanvas(videoEl, mirrored = false, digitalZoom = 1) {
    const vw = videoEl.videoWidth;
    const vh = videoEl.videoHeight;
    if (!vw || !vh) return null;

    const zoom = Number.isFinite(digitalZoom) && digitalZoom > 1.005 ? digitalZoom : 1;
    const sw = vw / zoom;
    const sh = vh / zoom;
    const sx = (vw - sw) / 2;
    const sy = (vh - sh) / 2;

    const maxSide = 1920;
    const scale = Math.min(1, maxSide / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * scale));
    const h = Math.max(1, Math.round(sh * scale));

    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (mirrored) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, w, h);
    return c;
  }

  function makeFallbackCanvas(label = 'NO CAMERA') {
    const c = document.createElement('canvas');
    c.width = 960;
    c.height = 720;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#241B17';
    ctx.fillRect(0, 0, 960, 720);
    ctx.fillStyle = '#F6EA28';
    ctx.font = '700 40px "Space Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(label, 480, 372);
    return c;
  }

  function loadImageFileToCanvas(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const maxSide = 2200;
          const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
          const w = Math.max(1, Math.round(img.naturalWidth * scale));
          const h = Math.max(1, Math.round(img.naturalHeight * scale));
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const ctx = c.getContext('2d');
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, w, h);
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
    if (state.isCapturing) {
      showToast('stop current capture before uploading');
      return;
    }
    if (!fileList || !fileList.length) return;
    SoundFX.unlock();
    const layoutCfg = getLayoutConfig();
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (!files.length) {
      showToast('select valid image files');
      return;
    }

    // Prioritize empty slots OR slots holding a partner upload where local is still a placeholder
    let cursor = specificSlot !== null
      ? specificSlot
      : state.slots.findIndex((s, i) => i < layoutCfg.count && (!s || s.localIsPlaceholder));
    if (cursor === -1) cursor = 0;

    let added = 0;
    for (const file of files) {
      if (cursor >= layoutCfg.count) break;
      try {
        const localCanvas = await loadImageFileToCanvas(file);
        const existing = state.slots[cursor];
        const shotKey = (existing && existing.shotKey) || `up_${uid()}`;
        const remoteCanvas =
          state.mode === 'together'
            ? (existing && existing.remote) || null
            : null;
        const remoteIsHD = Boolean(existing && existing.remoteIsHD);

        state.slots[cursor] = {
          id: uid(),
          shotKey,
          local: localCanvas,
          remote: remoteCanvas,
          remoteIsHD,
          localIsPlaceholder: false,
          mode: state.mode,
          hostIsLocal: state.p2p.isHost,
          adjust: (existing && existing.adjust) || { panX: 0, panY: 0, zoom: 1, rotation: 0, flipX: false }
        };

        if (state.mode === 'together' && state.p2p.connected) {
          enqueueFrameSend(cursor, localCanvas, shotKey, true);
        }
        added++;
        cursor++;
        if (specificSlot !== null) break;
      } catch (_) {
        showToast('could not read one of the selected images');
      }
    }

    if (added > 0) {
      state.hasExportedCurrentRoll = false;
      SoundFX.playShutter();
      markStripChanged();
      invalidateCanvasCache();
      renderFilmTray();
      renderStudioCanvas();
      showToast(added === 1 ? 'photo added to film roll' : `${added} photos added to film roll`);
      if (state.retakeSlotIndex !== null) clearRetakeMode();
      if (state.swapSourceSlotIndex !== null) clearSwapMode();
    }
  }

  /* ==================== CAPTURE, SYNCED BURST & SLOT MANAGEMENT ==================== */
  async function illuminateFlashForCapture() {
    if (!state.flashEnabled || !dom.flashOverlay) return;
    dom.flashOverlay.classList.remove('is-flashing');
    dom.flashOverlay.classList.add('is-illuminating');
    // Hold full-viewport warm-white light briefly so camera auto-exposure adjusts & lights face
    await sleep(190);
  }

  function releaseFlashAfterCapture() {
    if (!dom.flashOverlay) return;
    dom.flashOverlay.classList.remove('is-illuminating');
  }

  function getFilledCount(layoutId = state.layout) {
    const count = getLayoutConfig(layoutId).count;
    let filled = 0;
    for (let i = 0; i < count; i++) {
      if (state.slots[i] && !state.slots[i].localIsPlaceholder) filled++;
    }
    return filled;
  }

  function setBoothStatus(text, style = 'ready') {
    dom.boothStatusText.textContent = String(text).toLowerCase();
    dom.boothStatusLed.classList.remove('is-ready', 'is-busy', 'is-amber');
    if (style === 'busy') dom.boothStatusLed.classList.add('is-busy');
    else if (style === 'amber') dom.boothStatusLed.classList.add('is-amber');
    else dom.boothStatusLed.classList.add('is-ready');
  }

  function updateShutterCopy() {
    const cfg = getLayoutConfig();
    const filled = getFilledCount();
    const remaining = Math.max(0, cfg.count - filled);

    if (state.isCapturing) {
      dom.shutterBtn.classList.add('is-capturing');
      dom.shutterLabel.textContent = 'stop';
      return;
    }

    dom.shutterBtn.classList.remove('is-capturing');

    if (state.retakeSlotIndex !== null) {
      dom.shutterLabel.textContent = `retake #${state.retakeSlotIndex + 1}`;
      return;
    }

    if (state.timerMode === 'manual' || state.timerMode === 'single3') {
      dom.shutterLabel.textContent = filled >= cfg.count ? 'reshoot' : `snap #${filled + 1}`;
    } else {
      dom.shutterLabel.textContent = filled > 0 && remaining > 0 ? 'finish roll' : filled >= cfg.count ? 'reshoot' : 'start burst';
    }
  }

  function clearRetakeMode() {
    state.retakeSlotIndex = null;
    state.retakeReturnToStudio = false;
    if (state.swapSourceSlotIndex === null) {
      dom.retakeBanner.classList.add('is-hidden');
    }
    renderFilmTray();
    updateShutterCopy();
  }

  function enterRetakeMode(slotIndex) {
    if (state.isCapturing) return;
    const fromStudio = state.view === 'studio';
    state.swapSourceSlotIndex = null;
    state.retakeSlotIndex = slotIndex;
    state.retakeReturnToStudio = fromStudio;
    dom.retakeBannerText.textContent = `retaking frame #${slotIndex + 1}`;
    dom.retakeBanner.classList.remove('is-hidden');
    if (fromStudio) {
      switchView('booth');
    }
    renderFilmTray();
    updateShutterCopy();
    showToast(`ready to retake frame #${slotIndex + 1}`);
  }

  function clearSwapMode() {
    state.swapSourceSlotIndex = null;
    if (state.retakeSlotIndex === null) {
      dom.retakeBanner.classList.add('is-hidden');
    }
    renderFilmTray();
  }

  function enterSwapMode(slotIndex) {
    if (state.isCapturing || !state.slots[slotIndex]) return;
    state.retakeSlotIndex = null;
    state.swapSourceSlotIndex = slotIndex;
    dom.retakeBannerText.textContent = `tap another frame to swap with #${slotIndex + 1}`;
    dom.retakeBanner.classList.remove('is-hidden');
    renderFilmTray();
  }

  function swapSlots(a, b, broadcast = true) {
    if (a === b || a < 0 || b < 0 || a >= 4 || b >= 4) return;
    const tmp = state.slots[a];
    state.slots[a] = state.slots[b];
    state.slots[b] = tmp;
    clearSwapMode();
    markStripChanged();
    invalidateCanvasCache();
    renderFilmTray();
    renderStudioCanvas();
    if (broadcast && state.mode === 'together' && state.p2p.connected) {
      sendPeerMessage({ type: 'slot_swap', a, b });
    }
    showToast(`swapped frame #${a + 1} & #${b + 1}`);
  }

  function deleteSlot(slotIndex, broadcast = true) {
    if (state.isCapturing || !state.slots[slotIndex]) return;
    state.slots[slotIndex] = null;
    if (state.retakeSlotIndex === slotIndex) clearRetakeMode();
    if (state.swapSourceSlotIndex === slotIndex) clearSwapMode();
    closeSlotActionBar();
    markStripChanged();
    invalidateCanvasCache();
    renderFilmTray();
    renderStudioCanvas();
    if (broadcast && state.mode === 'together' && state.p2p.connected) {
      sendPeerMessage({ type: 'slot_delete', slotIndex });
    }
    showToast(`removed frame #${slotIndex + 1}`);
  }

  function abortCapture(broadcast = true) {
    state.captureAbort = true;
    state.isCapturing = false;
    releaseFlashAfterCapture();
    dom.countdownOverlay.classList.add('is-hidden');
    setBoothStatus(state.p2p.connected ? 'linked · p2p' : 'ready', 'ready');
    updateShutterCopy();
    if (broadcast && state.mode === 'together' && state.p2p.connected) {
      sendPeerMessage({ type: 'capture_abort' });
    }
  }

  async function runCountdown(seconds, frameLabel, anchorEndMs = null) {
    dom.countdownOverlay.classList.remove('is-hidden');
    dom.countdownSub.textContent = String(frameLabel).toLowerCase();

    for (let s = seconds; s >= 1; s--) {
      if (state.captureAbort) return false;
      dom.countdownNumber.textContent = String(s);
      dom.countdownNumber.style.animation = 'none';
      void dom.countdownNumber.offsetWidth;
      dom.countdownNumber.style.animation = '';
      SoundFX.playBeep(s === 1);

      const waitMs = anchorEndMs !== null
        ? Math.max(80, anchorEndMs - (s - 1) * 1000 - performance.now())
        : 1000;
      await sleep(waitMs);
    }

    if (state.captureAbort) return false;
    dom.countdownOverlay.classList.add('is-hidden');
    return true;
  }

  async function snapSlotNow(slotIndex, shotKey = uid()) {
    await illuminateFlashForCapture();
    if (state.captureAbort) {
      releaseFlashAfterCapture();
      return;
    }
    SoundFX.playShutter();

    const localCanvas = captureVideoFrameToCanvas(dom.localVideo, state.mirror, getActiveCameraZoom()) || makeFallbackCanvas('YOU');
    let remoteCanvas = null;
    let remoteIsHD = false;

    if (state.mode === 'together') {
      if (state.p2p.pendingRemoteFrames.has(shotKey)) {
        remoteCanvas = state.p2p.pendingRemoteFrames.get(shotKey);
        state.p2p.pendingRemoteFrames.delete(shotKey);
        remoteIsHD = true;
      } else if (state.slots[slotIndex] && state.slots[slotIndex].shotKey === shotKey && state.slots[slotIndex].remoteIsHD) {
        remoteCanvas = state.slots[slotIndex].remote;
        remoteIsHD = true;
      } else {
        // Match partner's live mirror & zoom for provisional preview so there is zero flip jump
        remoteCanvas = captureVideoFrameToCanvas(dom.remoteVideo, state.p2p.remoteMirror, state.p2p.remoteZoom || 1) || makeFallbackCanvas('PARTNER');
        remoteIsHD = false;
      }
    }

    releaseFlashAfterCapture();

    const prevAdj = state.slots[slotIndex] && state.slots[slotIndex].adjust;
    state.slots[slotIndex] = {
      id: uid(),
      shotKey,
      local: localCanvas,
      remote: remoteCanvas,
      remoteIsHD,
      localIsPlaceholder: false,
      mode: state.mode,
      hostIsLocal: state.p2p.isHost,
      adjust: prevAdj || { panX: 0, panY: 0, zoom: 1, rotation: 0, flipX: false }
    };

    state.hasExportedCurrentRoll = false;
    markStripChanged();
    invalidateCanvasCache();
    renderFilmTray();

    if (state.mode === 'together' && state.p2p.connected) {
      enqueueFrameSend(slotIndex, localCanvas, shotKey, false);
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

  function rerollActivePoses() {
    state.activePoses = pickShuffledPoses(4);
    updatePoseCueUI();
  }

  function updatePoseCueUI() {
    if (!dom.poseCuePill) return;
    const show =
      state.posePromptsEnabled &&
      (state.timerMode === 'manual' || state.timerMode === 'single3') &&
      !state.isCapturing &&
      state.retakeSlotIndex === null &&
      state.swapSourceSlotIndex === null;

    if (!show) {
      dom.poseCuePill.classList.add('is-hidden');
      return;
    }

    if (!state.activePoses.length) state.activePoses = pickShuffledPoses(4);
    const cfg = getLayoutConfig();
    const nextIdx = state.slots.findIndex((s, i) => i < cfg.count && (!s || s.localIsPlaceholder));
    const poseIdx = nextIdx === -1 ? 0 : nextIdx % state.activePoses.length;
    dom.poseCueText.textContent = `pose #${poseIdx + 1}: ${state.activePoses[poseIdx]}`;
    dom.poseCuePill.classList.remove('is-hidden');
  }

  async function executeCaptureSequence({
    fromRemote = false,
    sessionId = null,
    targetSlots = null,
    clearFirst = null,
    timerMode = state.timerMode,
    burstDelayMs = state.burstDelayMs,
    retakeSlot = state.retakeSlotIndex,
    returnToStudioOverride = null,
    poses = null,
    startDelayMs = 0
  } = {}) {
    if (state.isCapturing) {
      if (!fromRemote) {
        abortCapture(true);
        return;
      }
      // Simultaneous shutter race resolution: Host's trigger is canonical!
      if (!state.p2p.isHost && performance.now() - state.captureStartedAt < 1200) {
        abortCapture(false);
        await sleep(30);
      } else {
        return;
      }
    }

    SoundFX.unlock();
    clearSwapMode();

    if (!state.cameraReady && state.mode === 'solo') {
      showToast('enable your camera or tap upload to add photos');
      return;
    }

    const layoutCfg = getLayoutConfig();
    const shouldClear = clearFirst !== null
      ? clearFirst
      : (retakeSlot === null && getFilledCount() >= layoutCfg.count);

    // Protect existing roll from accidental overwrite when user presses Shutter/Space on a full roll
    if (shouldClear && !fromRemote && (state.slots.some(Boolean) || state.stickers.length > 0 || state.doodles.length > 0)) {
      const ok = await showConfirmModal({
        title: 'start fresh roll',
        message: 'your current roll is full. clear existing photos, stickers, and doodles to shoot a new roll?',
        confirmLabel: 'reshoot',
        danger: true
      });
      if (!ok) return;
    }

    // Determine exact slot list upfront so both 2P devices shoot identical indices
    const isSingleMode = timerMode === 'manual' || timerMode === 'single3';
    let planSlots = Array.isArray(targetSlots) ? targetSlots.slice() : null;
    if (!planSlots) {
      if (retakeSlot !== null) {
        planSlots = [retakeSlot];
      } else if (shouldClear) {
        planSlots = isSingleMode
          ? [0]
          : Array.from({ length: layoutCfg.count }, (_, i) => i);
      } else if (isSingleMode) {
        const nextIdx = state.slots.findIndex((s, i) => i < layoutCfg.count && (!s || s.localIsPlaceholder));
        planSlots = nextIdx !== -1 ? [nextIdx] : [0];
      } else {
        planSlots = [];
        for (let i = 0; i < layoutCfg.count; i++) {
          if (!state.slots[i] || state.slots[i].localIsPlaceholder) planSlots.push(i);
        }
      }
    }

    if (!planSlots.length) return;

    const activeSessionId = sessionId || uid();
    const activePoses = poses || (state.posePromptsEnabled
      ? (state.activePoses.length >= layoutCfg.count ? state.activePoses.slice(0, layoutCfg.count) : pickShuffledPoses(layoutCfg.count))
      : null);

    const halfRtt = Math.max(40, Math.min(450, Math.round((state.p2p.rttMs || 140) / 2)));
    const plannedLeadMs = (!fromRemote && state.mode === 'together' && state.p2p.connected)
      ? Math.max(240, halfRtt + 120)
      : startDelayMs;

    const shouldReturnToStudio = returnToStudioOverride !== null
      ? Boolean(returnToStudioOverride)
      : Boolean(state.retakeReturnToStudio);

    // Broadcast deterministic synchronized capture plan to partner
    if (!fromRemote && state.mode === 'together' && state.p2p.connected) {
      sendPeerMessage({
        type: 'capture_trigger',
        sessionId: activeSessionId,
        targetSlots: planSlots,
        clearFirst: shouldClear,
        timerMode,
        burstDelayMs,
        layout: state.layout,
        splitStyle: state.splitStyle,
        swapSides: state.swapSides,
        filterId: state.filterId,
        filterStrength: state.filterStrength,
        exposure: state.exposure,
        retakeSlot,
        returnToStudio: shouldReturnToStudio,
        poses: activePoses,
        startDelayMs: plannedLeadMs
      });
    }

    if (shouldClear) {
      state.slots = [null, null, null, null];
      state.adjustSlotIndex = -1;
      state.slotBlobCache.clear();
      state.p2p.pendingRemoteFrames.clear();
      clearStripDecorations({ resetTab: true, resetView: true });
      markStripChanged();
      invalidateCanvasCache();
      renderFilmTray();
    }

    state.isCapturing = true;
    state.captureAbort = false;
    state.captureStartedAt = performance.now();
    updatePoseCueUI();
    setBoothStatus('shooting', 'busy');
    updateShutterCopy();

    try {
      // Align start millisecond between Host & Guest using measured RTT
      if (state.mode === 'together' && state.p2p.connected && plannedLeadMs > 0) {
        const waitBeforeStart = fromRemote
          ? Math.max(0, plannedLeadMs - halfRtt)
          : plannedLeadMs;
        if (waitBeforeStart > 20) {
          await sleep(waitBeforeStart);
        }
        if (state.captureAbort) return;
      }

      const countdownSecs = timerMode === 'auto5' ? 5 : (timerMode === 'auto3' || timerMode === 'single3') ? 3 : 0;

      // Case 1: Retake single slot
      if (retakeSlot !== null) {
        const slotIdx = planSlots[0];
        // Enforce a 3s countdown on 2P retakes even in instant mode so partner isn't caught off-guard
        const retakeCountdown = countdownSecs > 0 ? countdownSecs : (state.mode === 'together' && state.p2p.connected ? 3 : 0);
        if (retakeCountdown > 0) {
          const poseCue = activePoses && activePoses[0] ? ` · ${activePoses[0]}` : '';
          const ok = await runCountdown(retakeCountdown, `retaking #${slotIdx + 1}${poseCue}`, performance.now() + retakeCountdown * 1000);
          if (!ok) return;
        }
        await snapSlotNow(slotIdx, `${activeSessionId}_${slotIdx}`);
        clearRetakeMode();
        if (state.mode === 'together' && state.p2p.connected) {
          await waitForPendingRemoteFrames([slotIdx], 3500);
        } else if (shouldReturnToStudio) {
          await sleep(280);
        }
        if (shouldReturnToStudio && !state.captureAbort) {
          switchView('studio');
          showToast(`frame #${slotIdx + 1} updated`);
        }
        return;
      }

      // Case 2: Single-shot modes (instant manual or 3s single)
      if (isSingleMode) {
        const idx = planSlots[0];
        if (countdownSecs > 0) {
          const poseCue = activePoses && activePoses[idx] ? ` · ${activePoses[idx]}` : '';
          const ok = await runCountdown(countdownSecs, `frame ${idx + 1} of ${layoutCfg.count}${poseCue}`, performance.now() + countdownSecs * 1000);
          if (!ok || state.captureAbort) return;
        }
        await snapSlotNow(idx, `${activeSessionId}_${idx}`);
        if (state.mode === 'together' && state.p2p.connected) {
          await waitForPendingRemoteFrames([idx], 3000);
        }
        if (getFilledCount() >= layoutCfg.count) {
          showToast('roll complete — tap edit & print');
        }
        return;
      }

      // Case 3: Anchored auto-burst (zero cumulative clock drift across shots)
      const stepMs = countdownSecs * 1000 + burstDelayMs + (state.flashEnabled ? 200 : 0);
      const burstStart = performance.now();

      for (let step = 0; step < planSlots.length; step++) {
        if (state.captureAbort) return;
        const slotIdx = planSlots[step];
        const snapDeadline = burstStart + step * stepMs + countdownSecs * 1000;
        const poseCue = activePoses && activePoses[slotIdx] ? ` · ${activePoses[slotIdx]}` : '';

        const ok = await runCountdown(countdownSecs, `frame ${slotIdx + 1} of ${layoutCfg.count}${poseCue}`, snapDeadline);
        if (!ok || state.captureAbort) return;

        await snapSlotNow(slotIdx, `${activeSessionId}_${slotIdx}`);

        if (step < planSlots.length - 1) {
          const nextCountdownStart = burstStart + (step + 1) * stepMs;
          const gap = Math.max(120, nextCountdownStart - performance.now());
          await sleep(gap);
        }
      }

      if (!state.captureAbort && getFilledCount() >= layoutCfg.count) {
        if (state.mode === 'together' && state.p2p.connected) {
          await waitForPendingRemoteFrames(planSlots, 4500);
        } else {
          await sleep(400);
        }
        if (!state.captureAbort) {
          openPrintRevealAndStudio();
        }
      }
    } finally {
      releaseFlashAfterCapture();
      state.isCapturing = false;
      state.captureAbort = false;
      dom.countdownOverlay.classList.add('is-hidden');
      setBoothStatus(
        state.p2p.connected ? 'linked · p2p' : state.cameraReady ? 'ready' : 'upload mode',
        state.cameraReady || state.p2p.connected ? 'ready' : 'amber'
      );
      updateShutterCopy();
      updatePoseCueUI();
    }
  }

  /* ==================== FILM ROLL TRAY UI ==================== */
  function buildSlotThumbnailDataUrl(slot, slotIndex) {
    const isSquare = state.layout === 'grid2x2' || state.layout === 'polaroid';
    const thumb = document.createElement('canvas');
    thumb.width = isSquare ? 360 : 400;
    thumb.height = isSquare ? 360 : 300;
    const ctx = thumb.getContext('2d');
    drawRawSlotComposition(ctx, slot, 0, 0, thumb.width, thumb.height, slotIndex);
    return thumb.toDataURL('image/jpeg', 0.86);
  }

  function openSlotActionBar(slotIndex) {
    if (state.isCapturing || !state.slots[slotIndex]) return;
    if (state.swapSourceSlotIndex !== null) {
      if (state.swapSourceSlotIndex === slotIndex) {
        clearSwapMode();
      } else {
        swapSlots(state.swapSourceSlotIndex, slotIndex, true);
      }
      return;
    }
    if (state.selectedSlotBarIndex === slotIndex) {
      closeSlotActionBar();
      return;
    }
    state.selectedSlotBarIndex = slotIndex;
    if (dom.slotBarLabel) dom.slotBarLabel.textContent = `#${slotIndex + 1}`;
    if (dom.mobileSlotActionBar) dom.mobileSlotActionBar.classList.remove('is-hidden');
    renderFilmTray();
  }

  function closeSlotActionBar() {
    if (state.selectedSlotBarIndex === null) return;
    state.selectedSlotBarIndex = null;
    if (dom.mobileSlotActionBar) dom.mobileSlotActionBar.classList.add('is-hidden');
    renderFilmTray();
  }

  function renderStudioRetakeRow() {
    if (!dom.studioRetakeRow) return;
    const cfg = getLayoutConfig();
    dom.studioRetakeRow.innerHTML = '';

    const label = document.createElement('span');
    label.className = 'studio-retake-label';
    label.textContent = 'retake:';
    dom.studioRetakeRow.appendChild(label);

    for (let i = 0; i < cfg.count; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'studio-retake-pill';
      btn.textContent = `#${i + 1}`;
      btn.title = `Retake frame #${i + 1} in booth`;
      btn.addEventListener('click', () => enterRetakeMode(i));
      dom.studioRetakeRow.appendChild(btn);
    }
  }

  function syncLivePaperStripTheme() {
    if (!dom.livePaperStrip) return;
    const colorCfg = getFrameColorConfig();
    dom.livePaperStrip.style.background = colorCfg.bg;
    if (dom.liveStripCaption) {
      dom.liveStripCaption.style.color = colorCfg.ink;
      dom.liveStripCaption.style.opacity = '0.72';
    }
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
      syncLivePaperStripTheme();
    }
    dom.filmSlotsContainer.innerHTML = '';

    const activeCssFilter = getLiveCssFilter();

    for (let i = 0; i < cfg.count; i++) {
      const slot = state.slots[i];
      const cell = document.createElement('div');
      cell.className = 'film-slot';
      cell.setAttribute('role', 'button');
      cell.setAttribute('tabindex', '0');
      cell.setAttribute('aria-label', slot ? `Frame ${i + 1} options` : `Upload photo into frame ${i + 1}`);
      if (slot) cell.classList.add('is-filled');
      if (state.retakeSlotIndex === i) cell.classList.add('is-retaking');
      if (state.selectedSlotBarIndex === i) cell.classList.add('is-selected-slot');
      if (state.swapSourceSlotIndex === i) cell.classList.add('is-swap-source');

      // Drag-and-drop slot reordering
      cell.draggable = Boolean(slot);
      cell.addEventListener('dragstart', (e) => {
        if (!slot || state.isCapturing) {
          e.preventDefault();
          return;
        }
        state.dragSlotIndex = i;
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(i));
        }
      });
      cell.addEventListener('dragover', (e) => {
        if (state.dragSlotIndex === null || state.dragSlotIndex === i) return;
        e.preventDefault();
        cell.classList.add('is-drag-over');
      });
      cell.addEventListener('dragleave', () => {
        cell.classList.remove('is-drag-over');
      });
      cell.addEventListener('drop', (e) => {
        e.preventDefault();
        cell.classList.remove('is-drag-over');
        const fromIdx = state.dragSlotIndex;
        state.dragSlotIndex = null;
        if (fromIdx !== null && fromIdx !== i) {
          swapSlots(fromIdx, i, true);
        }
      });
      cell.addEventListener('dragend', () => {
        state.dragSlotIndex = null;
        dom.filmSlotsContainer.querySelectorAll('.is-drag-over').forEach((el) => el.classList.remove('is-drag-over'));
      });

      const num = document.createElement('span');
      num.className = 'film-slot-num';
      num.textContent = String(i + 1).padStart(2, '0');
      cell.appendChild(num);

      if (slot) {
        const img = document.createElement('img');
        img.src = buildSlotThumbnailDataUrl(slot, i);
        img.alt = `Captured frame ${i + 1}`;
        img.style.filter = activeCssFilter;
        cell.appendChild(img);

        cell.style.cursor = 'pointer';
        cell.addEventListener('click', () => openSlotActionBar(i));
        cell.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openSlotActionBar(i);
          }
        });

        const actions = document.createElement('div');
        actions.className = 'slot-overlay-actions';

        const retakeBtn = document.createElement('button');
        retakeBtn.type = 'button';
        retakeBtn.className = 'slot-act-btn';
        retakeBtn.textContent = 'retake';
        retakeBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (state.isCapturing) return;
          closeSlotActionBar();
          enterRetakeMode(i);
        });

        const upBtn = document.createElement('button');
        upBtn.type = 'button';
        upBtn.className = 'slot-act-btn';
        upBtn.textContent = 'file';
        upBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (state.isCapturing) return;
          closeSlotActionBar();
          state.uploadTargetSlotIndex = i;
          dom.slotFileInput.click();
        });

        const swapBtn = document.createElement('button');
        swapBtn.type = 'button';
        swapBtn.className = 'slot-act-btn';
        swapBtn.textContent = 'swap';
        swapBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (state.isCapturing) return;
          closeSlotActionBar();
          enterSwapMode(i);
        });

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'slot-act-btn is-danger';
        delBtn.textContent = 'del';
        delBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (state.isCapturing) return;
          deleteSlot(i, true);
        });

        actions.append(retakeBtn, upBtn, swapBtn, delBtn);
        cell.appendChild(actions);
      } else {
        const ph = document.createElement('span');
        ph.className = 'film-slot-placeholder';
        ph.textContent = state.swapSourceSlotIndex !== null ? '⇄' : '+';
        cell.appendChild(ph);
        cell.style.cursor = 'pointer';
        cell.title = state.swapSourceSlotIndex !== null
          ? 'Move selected frame here'
          : 'Click to upload a photo into this frame';

        const onEmptyActivate = () => {
          if (state.isCapturing) return;
          if (state.swapSourceSlotIndex !== null) {
            swapSlots(state.swapSourceSlotIndex, i, true);
            return;
          }
          state.uploadTargetSlotIndex = i;
          dom.slotFileInput.click();
        };
        cell.addEventListener('click', onEmptyActivate);
        cell.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onEmptyActivate();
          }
        });
      }

      dom.filmSlotsContainer.appendChild(cell);
    }

    const readyToDevelop = filled >= cfg.count;
    dom.developStripBtn.disabled = !readyToDevelop;
    dom.developBtnText.textContent = readyToDevelop ? '☞ edit & print' : `${filled} / ${cfg.count} shots`;
    updateShutterCopy();
    updatePoseCueUI();
    renderStudioRetakeRow();
  }

  /* ==================== NON-DESTRUCTIVE 2X HD STRIP RENDERING ENGINE ==================== */
  function invalidateCanvasCache() {
    state.baseDirty = true;
    state.doodleCacheDirty = true;
    state.filteredCache.clear();
  }

  function invalidateDoodleCache() {
    state.doodleCacheDirty = true;
  }

  function clearStripDecorations({ resetTab = false, resetView = false } = {}) {
    state.stickers = [];
    state.stickerUndoStack = [];
    state.stickerRedoStack = [];
    state.selectedStickerId = null;
    state.doodles = [];
    state.doodleRedoStack = [];
    state.activeStroke = null;
    state.activeStrokeStartedAt = 0;
    state.dragOp = null;
    state.pinchOp = null;
    state.stagePinchOp = null;
    state.stagePanOp = null;
    state.activePointers.clear();
    state.stagePointers.clear();
    invalidateDoodleCache();
    setDoodleMode(false);
    updateStickerHistoryButtons();
    updateDoodleHistoryButtons();
    if (resetView) resetStudioViewport(true);
    if (resetTab) setActiveStudioTab('frame');
  }

  // Smooth neutral luminance film grain tile (composited with soft-light)
  function getGrainTile() {
    if (state.grainTile) return state.grainTile;
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    const imgData = ctx.createImageData(c.width, c.height);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      // Soft bell-curve noise centered around 128 neutral gray
      const n = ((Math.random() + Math.random() + Math.random()) / 3 - 0.5) * 92;
      const v = clampByte(Math.round(128 + n));
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
      d[i + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
    state.grainTile = c;
    return c;
  }

  // Canonical Host/Guest ordering so BOTH devices produce identical strips
  function getOrderedPairForSlot(slot) {
    const isTogetherFrame = Boolean(slot.remote) && (slot.mode === 'together' || state.mode === 'together');
    if (!isTogetherFrame) {
      return { isTogether: false, first: slot.local, second: null };
    }
    const hostIsLocal = typeof slot.hostIsLocal === 'boolean' ? slot.hostIsLocal : state.p2p.isHost;
    const hostCanvas = hostIsLocal ? slot.local : slot.remote;
    const guestCanvas = hostIsLocal ? slot.remote : slot.local;
    return {
      isTogether: true,
      first: state.swapSides ? guestCanvas : hostCanvas,
      second: state.swapSides ? hostCanvas : guestCanvas
    };
  }

  function drawRawSlotComposition(ctx, slot, x, y, w, h, slotIndex) {
    if (!slot) {
      ctx.fillStyle = '#221915';
      ctx.fillRect(x, y, w, h);
      return;
    }

    const adj = slot.adjust || null;
    const pair = getOrderedPairForSlot(slot);
    if (!pair.isTogether) {
      drawImageCoverHQ(ctx, pair.first, x, y, w, h, adj);
      return;
    }

    const effectiveSplit = state.splitStyle === 'alternate' && getLayoutConfig().count === 1 ? 'side' : state.splitStyle;

    // Helper to apply 2P lighting balance (partnerBalance < 0 brightens local, > 0 brightens remote)
    const getBalancedSource = (src) => {
      if (!state.partnerBalance || !src) return src;
      const isLocalSrc = src === slot.local;
      const delta = isLocalSrc ? -state.partnerBalance : state.partnerBalance;
      if (delta === 0) return src;
      const bKey = `bal_${slot.id}_${isLocalSrc ? 'L' : 'R'}_${delta}`;
      if (state.filteredCache.has(bKey)) return state.filteredCache.get(bKey);
      const sw = src.width || 640;
      const sh = src.height || 480;
      const c = document.createElement('canvas');
      c.width = sw;
      c.height = sh;
      const bctx = c.getContext('2d', { willReadFrequently: true });
      bctx.drawImage(src, 0, 0, sw, sh);
      const lut = getExposureLut(delta);
      const imgData = bctx.getImageData(0, 0, sw, sh);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        d[i] = lut[d[i]];
        d[i + 1] = lut[d[i + 1]];
        d[i + 2] = lut[d[i + 2]];
      }
      bctx.putImageData(imgData, 0, 0);
      if (state.filteredCache.size > 24) state.filteredCache.clear();
      state.filteredCache.set(bKey, c);
      return c;
    };

    const firstSrc = getBalancedSource(pair.first);
    const secondSrc = getBalancedSource(pair.second);

    if (effectiveSplit === 'side') {
      const halfW = Math.floor(w / 2);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, halfW, h);
      ctx.clip();
      drawImageCoverHQ(ctx, firstSrc, x, y, halfW, h, adj);
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.rect(x + halfW, y, w - halfW, h);
      ctx.clip();
      drawImageCoverHQ(ctx, secondSrc, x + halfW, y, w - halfW, h, adj);
      ctx.restore();

      ctx.fillStyle = 'rgba(20, 14, 11, 0.32)';
      ctx.fillRect(x + halfW - 1, y, 2, h);
    } else if (effectiveSplit === 'stack') {
      const halfH = Math.floor(h / 2);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, halfH);
      ctx.clip();
      drawImageCoverHQ(ctx, firstSrc, x, y, w, halfH, adj);
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y + halfH, w, h - halfH);
      ctx.clip();
      drawImageCoverHQ(ctx, secondSrc, x, y + halfH, w, h - halfH, adj);
      ctx.restore();

      ctx.fillStyle = 'rgba(20, 14, 11, 0.32)';
      ctx.fillRect(x, y + halfH - 1, w, 2);
    } else {
      const src = slotIndex % 2 === 0 ? firstSrc : secondSrc;
      drawImageCoverHQ(ctx, src, x, y, w, h, adj);
    }
  }

  function getExposureLut(exposure) {
    if (state.exposureLutCache.has(exposure)) {
      return state.exposureLutCache.get(exposure);
    }
    const lut = new Uint8Array(256);
    const ev = exposure / 30;
    const gamma = Math.pow(2, -ev * 0.65);
    for (let i = 0; i < 256; i++) {
      const u = i / 255;
      lut[i] = clampByte(Math.round(Math.pow(u, gamma) * 255));
    }
    state.exposureLutCache.set(exposure, lut);
    return lut;
  }

  function getLiveCssFilter() {
    const f = getFilterConfig();
    const s = state.filterStrength / 100;
    const parts = [];

    if (s > 0 && f.id !== 'natural') {
      // Scale CSS filter approximation smoothly with filterStrength (0..1)
      if (f.id === 'bw') {
        parts.push(`grayscale(${s.toFixed(2)})`, `contrast(${(1 + 0.12 * s).toFixed(2)})`, `brightness(${(1 + 0.02 * s).toFixed(2)})`);
      } else if (f.id === 'kodak') {
        parts.push(`contrast(${(1 + 0.05 * s).toFixed(2)})`, `saturate(${(1 + 0.12 * s).toFixed(2)})`, `sepia(${(0.14 * s).toFixed(2)})`, `brightness(${(1 + 0.02 * s).toFixed(2)})`);
      } else if (f.id === 'fuji') {
        parts.push(`contrast(${(1 + 0.05 * s).toFixed(2)})`, `saturate(${(1 + 0.08 * s).toFixed(2)})`, `hue-rotate(${(-6 * s).toFixed(1)}deg)`, `brightness(${(1 + 0.01 * s).toFixed(2)})`);
      } else if (f.id === 'vintage70') {
        parts.push(`sepia(${(0.28 * s).toFixed(2)})`, `contrast(${(1 - 0.05 * s).toFixed(2)})`, `brightness(${(1 + 0.03 * s).toFixed(2)})`, `saturate(${(1 - 0.10 * s).toFixed(2)})`);
      } else if (f.id === 'dreamy') {
        parts.push(`brightness(${(1 + 0.05 * s).toFixed(2)})`, `contrast(${(1 - 0.07 * s).toFixed(2)})`, `saturate(${(1 + 0.06 * s).toFixed(2)})`, `sepia(${(0.06 * s).toFixed(2)})`);
      } else if (f.id === 'y2k') {
        parts.push(`contrast(${(1 + 0.14 * s).toFixed(2)})`, `brightness(${(1 + 0.06 * s).toFixed(2)})`, `saturate(${(1 + 0.14 * s).toFixed(2)})`);
      } else if (f.id === 'sepia') {
        parts.push(`sepia(${(0.84 * s).toFixed(2)})`, `contrast(${(1 + 0.04 * s).toFixed(2)})`, `brightness(${(1 - 0.01 * s).toFixed(2)})`);
      } else if (f.id === 'noir') {
        parts.push(`grayscale(${s.toFixed(2)})`, `contrast(${(1 + 0.36 * s).toFixed(2)})`, `brightness(${(1 - 0.03 * s).toFixed(2)})`);
      }
    }

    if (state.exposure !== 0) {
      // Gentle soft-shoulder brightness approximation matching studio gamma curve better
      const expMult = state.exposure > 0
        ? 1 + (state.exposure / 45) * 0.34
        : Math.pow(2, (state.exposure / 35) * 0.42);
      parts.push(`brightness(${expMult.toFixed(2)})`);
    }
    if (state.contrast !== 0) {
      parts.push(`contrast(${(1 + state.contrast / 100).toFixed(2)})`);
    }
    if (state.saturation !== 0) {
      parts.push(`saturate(${Math.max(0, 1 + state.saturation / 60).toFixed(2)})`);
    }
    return parts.length ? parts.join(' ') : 'none';
  }

  function getFilteredSlotCanvas(slot, slotIndex, w, h, ignoreGrading = false) {
    const adj = slot.adjust || {};
    const adjKey = `${adj.zoom || 1}_${adj.panX || 0}_${adj.panY || 0}_${adj.rotation || 0}_${adj.flipX ? 1 : 0}`;
    const toneKey = `${state.contrast}_${state.warmth}_${state.saturation}_${state.fade}_${state.partnerBalance}`;
    const cacheKey = ignoreGrading
      ? `${slot.id}_${slotIndex}_${adjKey}_${state.splitStyle}_${state.swapSides}_orig_${w}x${h}`
      : `${slot.id}_${slotIndex}_${adjKey}_${state.splitStyle}_${state.swapSides}_${state.filterId}_${state.filterStrength}_${state.exposure}_${toneKey}_${w}x${h}`;
    if (state.filteredCache.has(cacheKey)) {
      return state.filteredCache.get(cacheKey);
    }

    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    drawRawSlotComposition(ctx, slot, 0, 0, w, h, slotIndex);

    if (!ignoreGrading) {
      const filterCfg = getFilterConfig();
      const strength = state.filterStrength / 100;
      const hasTone = state.contrast !== 0 || state.warmth !== 0 || state.saturation !== 0 || state.fade !== 0;
      const needsGrade = (filterCfg.grade && strength > 0) || state.exposure !== 0 || hasTone;

      if (needsGrade) {
        const imgData = ctx.getImageData(0, 0, w, h);
        const data = imgData.data;
        const gradeFn = filterCfg.grade;
        const lut = state.exposure !== 0 ? getExposureLut(state.exposure) : null;
        const contrastAmt = state.contrast / 100;
        const warmthAmt = state.warmth * 0.55;
        const satMult = 1 + state.saturation / 55;
        const fadeLift = state.fade * 0.9;
        const fadeScale = 1 - fadeLift / 340;

        for (let i = 0; i < data.length; i += 4) {
          let r = lut ? lut[data[i]] : data[i];
          let g = lut ? lut[data[i + 1]] : data[i + 1];
          let b = lut ? lut[data[i + 2]] : data[i + 2];

          if (gradeFn && strength > 0) {
            const [nr, ng, nb] = gradeFn(r, g, b);
            r = clampByte(r + (nr - r) * strength);
            g = clampByte(g + (ng - g) * strength);
            b = clampByte(b + (nb - b) * strength);
          }

          if (hasTone) {
            if (contrastAmt !== 0) {
              r = softSCurve(r, contrastAmt * 0.75);
              g = softSCurve(g, contrastAmt * 0.75);
              b = softSCurve(b, contrastAmt * 0.75);
            }
            if (warmthAmt !== 0) {
              r += warmthAmt;
              g += warmthAmt * 0.2;
              b -= warmthAmt * 0.85;
            }
            if (state.saturation !== 0) {
              const luma = 0.299 * r + 0.587 * g + 0.114 * b;
              r = luma + (r - luma) * satMult;
              g = luma + (g - luma) * satMult;
              b = luma + (b - luma) * satMult;
            }
            if (fadeLift > 0) {
              r = r * fadeScale + fadeLift;
              g = g * fadeScale + fadeLift * 0.96;
              b = b * fadeScale + fadeLift * 1.04;
            }
            r = clampByte(r);
            g = clampByte(g);
            b = clampByte(b);
          }

          data[i] = r;
          data[i + 1] = g;
          data[i + 2] = b;
        }
        ctx.putImageData(imgData, 0, 0);
      }
    }

    if (state.filteredCache.size > 24) {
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

    const fromLeft = seedIdx % 2 === 0;
    const gx = fromLeft ? x + w * 0.06 : x + w * 0.94;
    const gy = y + h * (0.28 + ((seedIdx * 0.23) % 0.45));
    const rad = Math.max(w, h) * 0.72;

    const flare = ctx.createRadialGradient(gx, gy, 0, gx, gy, rad);
    flare.addColorStop(0, 'rgba(255, 112, 42, 0.46)');
    flare.addColorStop(0.32, 'rgba(246, 176, 48, 0.24)');
    flare.addColorStop(0.68, 'rgba(227, 41, 32, 0.09)');
    flare.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = flare;
    ctx.fillRect(x, y, w, h);

    const edgeGrad = ctx.createLinearGradient(fromLeft ? x : x + w, y, fromLeft ? x + w * 0.36 : x + w * 0.64, y);
    edgeGrad.addColorStop(0, 'rgba(255, 92, 36, 0.30)');
    edgeGrad.addColorStop(1, 'rgba(255, 92, 36, 0)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }

  function drawFramePattern(ctx, cfg, colorCfg) {
    const W = cfg.width;
    const H = cfg.height;
    const p = state.framePatternId;
    const s = DESIGN_SCALE;

    ctx.fillStyle = colorCfg.bg;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    if (p === 'checker') {
      const tile = 26 * s;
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
      const step = 36 * s;
      for (let y = 14 * s; y < H; y += step) {
        const offset = (Math.floor(y / step) % 2) * (step / 2);
        for (let x = 14 * s + offset; x < W; x += step) {
          ctx.beginPath();
          ctx.arc(x, y, 7 * s, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (p === 'stripes') {
      ctx.strokeStyle = colorCfg.alt;
      ctx.lineWidth = 14 * s;
      for (let i = -H; i < W + H; i += 34 * s) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + H, H);
        ctx.stroke();
      }
    } else if (p === 'sprockets') {
      ctx.fillStyle = colorCfg.isDark ? 'rgba(245, 239, 227, 0.85)' : 'rgba(28, 20, 16, 0.85)';
      const holeW = 14 * s;
      const holeH = 22 * s;
      const stepY = 44 * s;
      for (let y = 22 * s; y < H - 30 * s; y += stepY) {
        roundRectPath(ctx, 11 * s, y, holeW, holeH, 4 * s);
        ctx.fill();
        roundRectPath(ctx, W - 11 * s - holeW, y, holeW, holeH, 4 * s);
        ctx.fill();
      }
      ctx.fillStyle = colorCfg.accent;
      ctx.font = `700 ${11 * s}px "Space Mono", monospace`;
      ctx.textAlign = 'center';
      cfg.slots.forEach((slot, idx) => {
        ctx.save();
        ctx.translate(W - 18 * s, slot.y + slot.h / 2);
        ctx.rotate(Math.PI / 2);
        ctx.fillText(`35MM · 0${idx + 1}A`, 0, 0);
        ctx.restore();
      });
    } else if (p === 'curtain') {
      ctx.strokeStyle = colorCfg.accent;
      ctx.lineWidth = 4 * s;
      ctx.strokeRect(14 * s, 14 * s, W - 28 * s, H - 28 * s);
      ctx.lineWidth = 1.5 * s;
      ctx.strokeRect(22 * s, 22 * s, W - 44 * s, H - 44 * s);
      ctx.fillStyle = colorCfg.accent;
      const corners = [
        [24 * s, 24 * s],
        [W - 24 * s, 24 * s],
        [24 * s, H - 24 * s],
        [W - 24 * s, H - 24 * s]
      ];
      corners.forEach(([cx, cy]) => {
        ctx.beginPath();
        ctx.arc(cx, cy, 5 * s, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // Very subtle tactile paper grain using soft-light
    const pattern = ctx.createPattern(getGrainTile(), 'repeat');
    if (pattern) {
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = 0.14;
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  }

  function fillTextWithSpacing(ctx, text, cx, cy, letterSpacing, maxWidth) {
    if (!letterSpacing) {
      ctx.fillText(text, cx, cy, maxWidth);
      return;
    }
    if ('letterSpacing' in ctx) {
      ctx.letterSpacing = `${letterSpacing}px`;
      ctx.fillText(text, cx, cy, maxWidth);
      ctx.letterSpacing = '0px';
      return;
    }
    // Manual letterSpacing fallback
    const chars = Array.from(text);
    const widths = chars.map((ch) => ctx.measureText(ch).width);
    const totalW = widths.reduce((a, b) => a + b, 0) + letterSpacing * Math.max(0, chars.length - 1);
    const scale = maxWidth && totalW > maxWidth ? maxWidth / totalW : 1;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.textAlign = 'left';
    let x = -totalW / 2;
    for (let i = 0; i < chars.length; i++) {
      ctx.fillText(chars[i], x, 0);
      x += widths[i] + letterSpacing;
    }
    ctx.restore();
  }

  function rebuildBaseStripCanvas(compareOrig = false) {
    const cfg = getLayoutConfig();
    const colorCfg = getFrameColorConfig();
    const s = DESIGN_SCALE;

    if (!state.baseStripCanvas) {
      state.baseStripCanvas = document.createElement('canvas');
    }
    const base = state.baseStripCanvas;
    base.width = cfg.width;
    base.height = cfg.height;
    const ctx = base.getContext('2d');

    drawFramePattern(ctx, cfg, colorCfg);

    const grainPattern = !compareOrig && state.showGrain ? ctx.createPattern(getGrainTile(), 'repeat') : null;
    const retroDate = formatRetroDate();
    const cornerRad = state.cornerStyle === 'rounded' ? 22 * s : 0;

    cfg.slots.forEach((rect, idx) => {
      const slot = state.slots[idx];

      ctx.save();
      ctx.fillStyle = colorCfg.isDark ? 'rgba(255,255,255,0.1)' : 'rgba(25,18,14,0.12)';
      if (cornerRad > 0) {
        roundRectPath(ctx, rect.x - 3 * s, rect.y - 3 * s, rect.w + 6 * s, rect.h + 6 * s, cornerRad + 3 * s);
        ctx.fill();
        roundRectPath(ctx, rect.x, rect.y, rect.w, rect.h, cornerRad);
        ctx.clip();
      } else {
        ctx.fillRect(rect.x - 3 * s, rect.y - 3 * s, rect.w + 6 * s, rect.h + 6 * s);
      }

      if (slot) {
        const filtered = getFilteredSlotCanvas(slot, idx, rect.w, rect.h, compareOrig);
        ctx.drawImage(filtered, rect.x, rect.y, rect.w, rect.h);
      } else {
        ctx.fillStyle = '#241B17';
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      }

      if (!compareOrig && state.showVignette) {
        const cx = rect.x + rect.w / 2;
        const cy = rect.y + rect.h / 2;
        const grad = ctx.createRadialGradient(cx, cy, Math.min(rect.w, rect.h) * 0.38, cx, cy, Math.max(rect.w, rect.h) * 0.78);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, 'rgba(12,6,4,0.28)');
        ctx.fillStyle = grad;
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      }

      if (!compareOrig && state.showLightLeaks) {
        drawLightLeakOnRect(ctx, rect.x, rect.y, rect.w, rect.h, idx);
      }

      if (!compareOrig && state.showGrain && grainPattern) {
        ctx.save();
        ctx.globalCompositeOperation = 'soft-light';
        ctx.globalAlpha = 0.36;
        ctx.fillStyle = grainPattern;
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        ctx.restore();
      }

      const showStampHere = state.showDateStamp && (state.datePlacement === 'all' || idx === cfg.slots.length - 1);
      if (showStampHere) {
        ctx.save();
        ctx.font = `700 ${22 * s}px "Space Mono", monospace`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.shadowColor = 'rgba(255, 118, 24, 0.85)';
        ctx.shadowBlur = 10 * s;
        ctx.fillStyle = '#FF8B38';
        ctx.fillText(retroDate, rect.x + rect.w - 16 * s, rect.y + rect.h - 14 * s);
        ctx.restore();
      }

      ctx.restore();
    });

    // Bottom Caption & Optional Booth Hallmark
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
      fillTextWithSpacing(
        ctx,
        displayStr,
        cfg.width / 2,
        capY + capH * (state.showHallmark ? 0.44 : 0.50),
        fontCfg.letterSpacing || 0,
        cfg.width - 96 * s
      );
    }

    if (state.showHallmark) {
      ctx.globalAlpha = 0.6;
      ctx.font = `700 ${13 * s}px "Space Mono", monospace`;
      ctx.fillStyle = colorCfg.ink;
      const subTag = state.mode === 'together' ? `SNAPMATIC 2P · ${retroDate}` : `SNAPMATIC ANALOG · ${retroDate}`;
      ctx.fillText(subTag, cfg.width / 2, capY + capH * (captionText ? 0.74 : 0.52));
    }
    ctx.restore();

    if (!compareOrig) {
      state.baseDirty = false;
    }
  }

  // Draws normalized doodles (marker, highlighter, neon, and destination-out eraser) onto a transparent layer
  function drawDoodlesOnCtx(ctx, strokes, width, height) {
    strokes.forEach((stroke) => {
      if (!stroke.points || stroke.points.length === 0) return;
      const tool = stroke.tool || 'pen';
      const isEraser = tool === 'eraser';
      const isHighlighter = tool === 'highlighter';
      const isNeon = tool === 'neon';
      const mult = isEraser ? 1.8 : isHighlighter ? 2.2 : 1;
      const pxSize = Math.max(2, (stroke.sizeNorm || 0.014) * width * mult);

      const traceStrokePath = () => {
        if (stroke.points.length === 1) {
          ctx.beginPath();
          ctx.arc(stroke.points[0].nx * width, stroke.points[0].ny * height, pxSize / 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.moveTo(stroke.points[0].nx * width, stroke.points[0].ny * height);
          for (let i = 1; i < stroke.points.length - 1; i++) {
            const x1 = stroke.points[i].nx * width;
            const y1 = stroke.points[i].ny * height;
            const x2 = stroke.points[i + 1].nx * width;
            const y2 = stroke.points[i + 1].ny * height;
            ctx.quadraticCurveTo(x1, y1, (x1 + x2) / 2, (y1 + y2) / 2);
          }
          const last = stroke.points[stroke.points.length - 1];
          ctx.lineTo(last.nx * width, last.ny * height);
          ctx.stroke();
        }
      };

      ctx.save();
      ctx.globalCompositeOperation = isEraser ? 'destination-out' : 'source-over';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (isNeon) {
        ctx.strokeStyle = stroke.color;
        ctx.fillStyle = stroke.color;
        ctx.shadowColor = stroke.color;
        ctx.shadowBlur = Math.max(12, pxSize * 1.4);
        ctx.lineWidth = pxSize * 1.15;
        traceStrokePath();
        // Crisp bright inner core
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#FFFFFF';
        ctx.fillStyle = '#FFFFFF';
        ctx.lineWidth = Math.max(2, pxSize * 0.42);
        traceStrokePath();
      } else {
        ctx.globalAlpha = isHighlighter ? 0.42 : 1;
        ctx.strokeStyle = isEraser ? 'rgba(0,0,0,1)' : stroke.color;
        ctx.fillStyle = isEraser ? 'rgba(0,0,0,1)' : stroke.color;
        ctx.lineWidth = pxSize;
        traceStrokePath();
      }
      ctx.restore();
    });
  }

  function ensureStickerImageLoaded(dataUrl) {
    if (!dataUrl) return null;
    if (state.stickerImageCache.has(dataUrl)) return state.stickerImageCache.get(dataUrl);
    const img = new Image();
    img.onload = () => {
      scheduleStudioRender();
    };
    img.src = dataUrl;
    state.stickerImageCache.set(dataUrl, img);
    return img;
  }

  function getFreeTextFontCss(fontId) {
    if (fontId === 'serif') return 'italic 700 34px "Fraunces", Georgia, serif';
    if (fontId === 'handwritten') return '700 44px "Caveat", cursive';
    if (fontId === 'stamp') return '700 30px "DM Sans", sans-serif';
    return '700 28px "Space Mono", "Courier New", monospace';
  }

  function measureFreeTextSize(text, fontId = 'typewriter') {
    const ctx = getMeasureCtx();
    ctx.font = getFreeTextFontCss(fontId);
    const disp = fontId === 'stamp' ? text.toUpperCase() : text;
    const w = Math.max(60, Math.ceil(ctx.measureText(disp).width + 20));
    const h = fontId === 'handwritten' ? 52 : 42;
    return { w, h };
  }

  function drawFreeTextOverlay(ctx, text, fontId, styleCfg) {
    ctx.save();
    ctx.font = getFreeTextFontCss(fontId);
    const disp = fontId === 'stamp' ? text.toUpperCase() : text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 5;
    ctx.strokeStyle = styleCfg.border === styleCfg.bg ? '#122116' : styleCfg.border;
    ctx.strokeText(disp, 0, 0);
    ctx.fillStyle = styleCfg.bg;
    ctx.fillText(disp, 0, 0);
    ctx.restore();
  }

  function getStickerWorldPos(sticker, cfg = getLayoutConfig()) {
    return {
      x: sticker.nx * cfg.width,
      y: sticker.ny * cfg.height
    };
  }

  function drawStickerObj(ctx, sticker, cfg = getLayoutConfig()) {
    const pos = getStickerWorldPos(sticker, cfg);
    const sx = DESIGN_SCALE * sticker.scale * (sticker.flipped ? -1 : 1);
    const sy = DESIGN_SCALE * sticker.scale;

    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(sticker.rotation);
    ctx.scale(sx, sy);

    if (sticker.imageDataUrl) {
      const img = ensureStickerImageLoaded(sticker.imageDataUrl);
      if (img && img.complete && img.naturalWidth) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, -sticker.w / 2, -sticker.h / 2, sticker.w, sticker.h);
      }
    } else if (sticker.customText) {
      const styleCfg = STAMP_STYLES.find((st) => st.id === sticker.stampStyle) || STAMP_STYLES[0];
      if (sticker.textMode === 'free') {
        drawFreeTextOverlay(ctx, sticker.customText, sticker.stampFont || 'typewriter', styleCfg);
      } else {
        drawStampBadge(ctx, sticker.customText, styleCfg.border, styleCfg.bg, styleCfg.text);
      }
    } else {
      const def = STICKER_PACK.find((s) => s.id === sticker.packId);
      if (def) def.draw(ctx);
    }
    ctx.restore();
  }

  function getStickerBounds(sticker) {
    const hw = (sticker.w * DESIGN_SCALE * sticker.scale) / 2 + 18;
    const hh = (sticker.h * DESIGN_SCALE * sticker.scale) / 2 + 18;
    return { hw, hh };
  }

  function getStickerHandleWorldPos(sticker, localX, localY, cfg = getLayoutConfig()) {
    const pos = getStickerWorldPos(sticker, cfg);
    const cos = Math.cos(sticker.rotation);
    const sin = Math.sin(sticker.rotation);
    return {
      x: pos.x + localX * cos - localY * sin,
      y: pos.y + localX * sin + localY * cos
    };
  }

  function getCanvasDisplayRatio() {
    if (!dom.stripCanvas) return 2;
    const rect = dom.stripCanvas.getBoundingClientRect();
    if (!rect.width) return 2;
    return Math.max(1, Math.min(7, dom.stripCanvas.width / rect.width));
  }

  function drawSelectionGizmo(ctx, sticker) {
    const cfg = getLayoutConfig();
    const pos = getStickerWorldPos(sticker, cfg);
    const { hw, hh } = getStickerBounds(sticker);
    const ratio = getCanvasDisplayRatio();
    const maxSafeR = Math.max(16, Math.min(hw, hh) * 0.42);
    const r = Math.min(maxSafeR, Math.max(18, Math.round(11 * ratio)));
    const lw = Math.max(3, Math.min(9, Math.round(1.8 * ratio)));
    const iconArm = Math.round(r * 0.36);

    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(sticker.rotation);

    ctx.strokeStyle = '#F6EA28';
    ctx.lineWidth = lw;
    ctx.setLineDash([12, 8]);
    ctx.strokeRect(-hw, -hh, hw * 2, hh * 2);
    ctx.setLineDash([]);

    // Top-right Delete Handle (pop red circle with X)
    ctx.fillStyle = '#E32920';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(hw, -hh, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(hw - iconArm, -hh - iconArm);
    ctx.lineTo(hw + iconArm, -hh + iconArm);
    ctx.moveTo(hw + iconArm, -hh - iconArm);
    ctx.lineTo(hw - iconArm, -hh + iconArm);
    ctx.stroke();

    // Bottom-right Scale & Rotate Handle (marker yellow circle)
    ctx.fillStyle = '#F6EA28';
    ctx.strokeStyle = '#122116';
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(hw, hh, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#122116';
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(hw - iconArm, hh - iconArm);
    ctx.lineTo(hw + iconArm, hh + iconArm);
    ctx.moveTo(hw + iconArm, hh + iconArm);
    ctx.lineTo(hw + Math.round(iconArm * 0.15), hh + iconArm);
    ctx.moveTo(hw + iconArm, hh + iconArm);
    ctx.lineTo(hw + iconArm, hh + Math.round(iconArm * 0.15));
    ctx.stroke();

    ctx.restore();
  }

  function renderStripToCanvas(targetCanvas, forExport = false) {
    const compareOrig = !forExport && state.comparingOriginal;
    if (compareOrig || state.baseDirty || !state.baseStripCanvas) {
      rebuildBaseStripCanvas(compareOrig);
    }
    const base = state.baseStripCanvas;
    if (targetCanvas.width !== base.width || targetCanvas.height !== base.height) {
      targetCanvas.width = base.width;
      targetCanvas.height = base.height;
    }

    const ctx = targetCanvas.getContext('2d');
    ctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);
    ctx.drawImage(base, 0, 0);

    // Cached committed doodles layer so live drawing stays 60fps without re-stroking history at 2x HD
    const hasCommitted = state.doodles.length > 0;
    const hasActive = !forExport && Boolean(state.activeStroke);
    if (hasCommitted || hasActive) {
      if (!state.doodleLayerCanvas) state.doodleLayerCanvas = document.createElement('canvas');
      if (state.doodleLayerCanvas.width !== base.width || state.doodleLayerCanvas.height !== base.height) {
        state.doodleLayerCanvas.width = base.width;
        state.doodleLayerCanvas.height = base.height;
        state.doodleCacheDirty = true;
      }
      if (state.doodleCacheDirty) {
        const dctx = state.doodleLayerCanvas.getContext('2d');
        dctx.clearRect(0, 0, base.width, base.height);
        if (hasCommitted) {
          drawDoodlesOnCtx(dctx, state.doodles, base.width, base.height);
        }
        state.doodleCacheDirty = false;
      }

      if (hasActive && state.activeStroke.tool === 'eraser') {
        if (!state.doodleScratchCanvas) state.doodleScratchCanvas = document.createElement('canvas');
        if (state.doodleScratchCanvas.width !== base.width || state.doodleScratchCanvas.height !== base.height) {
          state.doodleScratchCanvas.width = base.width;
          state.doodleScratchCanvas.height = base.height;
        }
        const sctx = state.doodleScratchCanvas.getContext('2d');
        sctx.clearRect(0, 0, base.width, base.height);
        if (hasCommitted) sctx.drawImage(state.doodleLayerCanvas, 0, 0);
        drawDoodlesOnCtx(sctx, [state.activeStroke], base.width, base.height);
        ctx.drawImage(state.doodleScratchCanvas, 0, 0);
      } else {
        if (hasCommitted) ctx.drawImage(state.doodleLayerCanvas, 0, 0);
        if (hasActive) drawDoodlesOnCtx(ctx, [state.activeStroke], base.width, base.height);
      }
    }

    const cfg = getLayoutConfig();
    state.stickers.forEach((st) => drawStickerObj(ctx, st, cfg));

    if (!forExport && !compareOrig && !state.doodleMode && state.selectedStickerId) {
      const sel = state.stickers.find((s) => s.id === state.selectedStickerId);
      if (sel) drawSelectionGizmo(ctx, sel);
    }

    if (compareOrig) {
      // Ensure cached graded base rebuilds once user releases Compare
      state.baseDirty = true;
    }
  }

  function renderStudioCanvas() {
    if (state.studioRenderRaf) {
      cancelAnimationFrame(state.studioRenderRaf);
      state.studioRenderRaf = 0;
    }
    if (state.view !== 'studio') return;
    renderStripToCanvas(dom.stripCanvas, false);
    updateSelectedStickerBar();
  }

  function scheduleStudioRender() {
    if (state.view !== 'studio' || state.studioRenderRaf) return;
    state.studioRenderRaf = requestAnimationFrame(() => {
      state.studioRenderRaf = 0;
      if (state.view !== 'studio') return;
      renderStripToCanvas(dom.stripCanvas, false);
    });
  }

  /* ==================== STUDIO VIEWPORT PINCH-ZOOM & PAN ENGINE ==================== */
  function clampStudioPan(zoom, panX, panY) {
    if (zoom <= 1.005 || !dom.stripCanvas || !dom.canvasStageInner) {
      return { x: 0, y: 0 };
    }
    const stageW = dom.canvasStageInner.clientWidth || 300;
    const stageH = dom.canvasStageInner.clientHeight || 300;
    const baseW = dom.stripCanvas.offsetWidth || stageW;
    const baseH = dom.stripCanvas.offsetHeight || stageH;
    const maxX = Math.max(0, (baseW * zoom - stageW) / 2 + 24);
    const maxY = Math.max(0, (baseH * zoom - stageH) / 2 + 28);
    return {
      x: Math.max(-maxX, Math.min(maxX, panX)),
      y: Math.max(-maxY, Math.min(maxY, panY))
    };
  }

  function applyStudioViewportTransform() {
    if (!dom.stripCanvas) return;
    const z = Math.max(1, state.studioZoomCurrent);
    const tx = z <= 1.002 ? 0 : state.studioPanXCurrent;
    const ty = z <= 1.002 ? 0 : state.studioPanYCurrent;
    dom.stripCanvas.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale3d(${z.toFixed(4)}, ${z.toFixed(4)}, 1)`;
  }

  function updateStudioZoomUI() {
    if (!dom.studioZoomBtn) return;
    const zoomed = state.studioZoom > 1.05 || state.studioZoomCurrent > 1.05;
    dom.studioZoomBtn.classList.toggle('is-zoomed', zoomed);
    if (zoomed) {
      dom.studioZoomBtn.textContent = `${Math.max(1.1, state.studioZoomCurrent).toFixed(1)}× · fit`;
      dom.studioZoomBtn.title = 'Tap to fit full strip';
    } else {
      dom.studioZoomBtn.textContent = 'zoom 2×';
      dom.studioZoomBtn.title = 'Zoom into strip for easier doodling and stickers';
    }
  }

  function stopStudioViewportAnim() {
    if (state.studioViewportRaf) {
      cancelAnimationFrame(state.studioViewportRaf);
      state.studioViewportRaf = 0;
    }
    state.studioViewportLastTs = 0;
  }

  function stepStudioViewportAnim(ts) {
    state.studioViewportRaf = 0;
    const dt = state.studioViewportLastTs
      ? Math.min(0.05, Math.max(0.001, (ts - state.studioViewportLastTs) / 1000))
      : 1 / 60;
    state.studioViewportLastTs = ts;

    const dz = state.studioZoom - state.studioZoomCurrent;
    const dx = state.studioPanX - state.studioPanXCurrent;
    const dy = state.studioPanY - state.studioPanYCurrent;

    if (Math.abs(dz) < 0.0015 && Math.abs(dx) < 0.35 && Math.abs(dy) < 0.35) {
      state.studioZoomCurrent = state.studioZoom;
      state.studioPanXCurrent = state.studioPanX;
      state.studioPanYCurrent = state.studioPanY;
      state.studioViewportLastTs = 0;
      applyStudioViewportTransform();
      updateStudioZoomUI();
      if (state.selectedStickerId) scheduleStudioRender();
      return;
    }

    const activeGesture = Boolean(state.stagePinchOp || state.stagePanOp);
    const speed = activeGesture ? 38 : 16;
    const alpha = 1 - Math.exp(-dt * speed);
    state.studioZoomCurrent += dz * alpha;
    state.studioPanXCurrent += dx * alpha;
    state.studioPanYCurrent += dy * alpha;
    applyStudioViewportTransform();
    updateStudioZoomUI();

    state.studioViewportRaf = requestAnimationFrame(stepStudioViewportAnim);
  }

  function setStudioViewport(nextZoom, nextPanX = state.studioPanX, nextPanY = state.studioPanY, immediate = false) {
    let z = Number(nextZoom);
    if (!Number.isFinite(z)) z = 1;
    z = Math.min(state.studioZoomMax, Math.max(1, z));
    if (z < 1.01) z = 1;

    const clampedPan = clampStudioPan(z, Number.isFinite(nextPanX) ? nextPanX : 0, Number.isFinite(nextPanY) ? nextPanY : 0);
    state.studioZoom = z;
    state.studioPanX = clampedPan.x;
    state.studioPanY = clampedPan.y;

    if (immediate) {
      stopStudioViewportAnim();
      state.studioZoomCurrent = z;
      state.studioPanXCurrent = clampedPan.x;
      state.studioPanYCurrent = clampedPan.y;
      applyStudioViewportTransform();
      updateStudioZoomUI();
      return;
    }

    if (!state.studioViewportRaf) {
      state.studioViewportLastTs = 0;
      state.studioViewportRaf = requestAnimationFrame(stepStudioViewportAnim);
    }
  }

  function resetStudioViewport(immediate = false) {
    setStudioViewport(1, 0, 0, immediate);
  }

  function computeSmartStudioZoom() {
    if (!dom.stripCanvas || !dom.canvasStageInner) return 2.4;
    const stageW = dom.canvasStageInner.clientWidth || 320;
    const baseW = dom.stripCanvas.offsetWidth || 100;
    // Scale narrow vertical strips so each photo fills ~72% of phone screen width for comfortable finger drawing
    const ideal = (stageW * 0.72) / Math.max(40, baseW);
    return Math.max(2.0, Math.min(3.2, Number(ideal.toFixed(2))));
  }

  function toggleStudioZoom() {
    if (state.studioZoom > 1.05) {
      resetStudioViewport(false);
    } else {
      const z = computeSmartStudioZoom();
      setStudioViewport(z, 0, 0, false);
    }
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
    const pos = getStickerWorldPos(sticker);
    const dx = pt.x - pos.x;
    const dy = pt.y - pos.y;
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

  function cloneStickersSnapshot() {
    return state.stickers.map((s) => ({ ...s }));
  }

  function pushStickerHistory() {
    state.stickerUndoStack.push(cloneStickersSnapshot());
    if (state.stickerUndoStack.length > 40) state.stickerUndoStack.shift();
    state.stickerRedoStack = [];
    updateStickerHistoryButtons();
  }

  function updateStickerHistoryButtons() {
    if (dom.stickerUndoBtn) dom.stickerUndoBtn.disabled = state.stickerUndoStack.length === 0;
    if (dom.stickerRedoBtn) dom.stickerRedoBtn.disabled = state.stickerRedoStack.length === 0;
  }

  function undoSticker() {
    if (!state.stickerUndoStack.length) return;
    state.stickerRedoStack.push(cloneStickersSnapshot());
    state.stickers = state.stickerUndoStack.pop();
    if (!state.stickers.some((s) => s.id === state.selectedStickerId)) {
      state.selectedStickerId = null;
    }
    markStripChanged();
    updateStickerHistoryButtons();
    renderStudioCanvas();
  }

  function redoSticker() {
    if (!state.stickerRedoStack.length) return;
    state.stickerUndoStack.push(cloneStickersSnapshot());
    state.stickers = state.stickerRedoStack.pop();
    if (!state.stickers.some((s) => s.id === state.selectedStickerId)) {
      state.selectedStickerId = null;
    }
    markStripChanged();
    updateStickerHistoryButtons();
    renderStudioCanvas();
  }

  function isAnyPopoverOpen() {
    return Boolean(document.querySelector('.dock-popover:not(.is-hidden)'));
  }

  function isClientPointOnStripCanvas(clientX, clientY) {
    if (!dom.stripCanvas) return false;
    const r = dom.stripCanvas.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
  }

  function getStageMidpoint(p0, p1) {
    const stageRect = dom.canvasStageInner.getBoundingClientRect();
    return {
      x: (p0.clientX + p1.clientX) / 2 - (stageRect.left + stageRect.width / 2),
      y: (p0.clientY + p1.clientY) / 2 - (stageRect.top + stageRect.height / 2),
      stageRect
    };
  }

  function beginStagePinchGesture() {
    const pts = Array.from(state.stagePointers.values());
    if (pts.length < 2) return;
    const [p0, p1] = pts;
    const startDist = Math.max(12, Math.hypot(p1.clientX - p0.clientX, p1.clientY - p0.clientY));
    const mid = getStageMidpoint(p0, p1);
    const refSpan = Math.max(140, Math.min(mid.stageRect.width || 300, mid.stageRect.height || 300) * 0.58);
    state.stagePinchOp = {
      startDist,
      startZoom: state.studioZoomCurrent,
      startPanX: state.studioPanXCurrent,
      startPanY: state.studioPanYCurrent,
      startMidX: mid.x,
      startMidY: mid.y,
      refSpan
    };
  }

  function handleCanvasPointerDown(ev) {
    if (ev.target && ev.target.closest('#studioZoomBtn')) return;
    if (isAnyPopoverOpen()) {
      closeAllPopovers();
      return;
    }

    ev.preventDefault();
    const captureEl = dom.canvasStageInner || dom.stripCanvas;
    try { captureEl.setPointerCapture(ev.pointerId); } catch (_) {}

    const pt = getCanvasCoords(ev);
    const cfg = getLayoutConfig();
    state.activePointers.set(ev.pointerId, pt);
    state.stagePointers.set(ev.pointerId, { clientX: ev.clientX, clientY: ev.clientY });

    // 3+ fingers -> reset active gestures cleanly
    if (state.stagePointers.size > 2) {
      if (state.activeStroke) {
        state.activeStroke = null;
        scheduleStudioRender();
      }
      state.stagePinchOp = null;
      state.stagePanOp = null;
      state.pinchOp = null;
      state.dragOp = null;
      return;
    }

    // Two-finger gesture: sticker pinch (on Stickers tab if hitting/selecting a sticker) OR Studio zoom & pan
    if (state.stagePointers.size === 2) {
      // Discard any stray finger-1 doodle stroke started right before finger-2 landed
      if (state.activeStroke) {
        state.activeStroke = null;
        state.activeStrokeStartedAt = 0;
        scheduleStudioRender();
      }
      state.stagePanOp = null;
      state.dragOp = null;

      // Allow 2-finger sticker pinch from any non-doodle tab if a sticker is selected or tapped
      if (!state.doodleMode) {
        let target = state.stickers.find((s) => s.id === state.selectedStickerId);
        if (!target && state.activeStudioTab === 'stickers') {
          const pts = Array.from(state.activePointers.values());
          for (let i = state.stickers.length - 1; i >= 0; i--) {
            if (pointHitsSticker(pts[0], state.stickers[i]) || pointHitsSticker(pts[1], state.stickers[i])) {
              target = state.stickers[i];
              state.selectedStickerId = target.id;
              bringStickerToFront(target.id, false);
              break;
            }
          }
        }
        if (target) {
          const m = getTwoPointerMetrics();
          const pos = getStickerWorldPos(target, cfg);
          state.stagePinchOp = null;
          state.pinchOp = {
            sticker: target,
            snapshotBefore: cloneStickersSnapshot(),
            moved: false,
            startDist: m.dist,
            startAngle: m.angle,
            startMidX: m.midX,
            startMidY: m.midY,
            origX: pos.x,
            origY: pos.y,
            origScale: target.scale,
            origRot: target.rotation
          };
          renderStudioCanvas();
          return;
        }
      }

      // Studio strip pinch-to-zoom & 2-finger pan
      state.pinchOp = null;
      beginStagePinchGesture();
      return;
    }

    const onCanvas = isClientPointOnStripCanvas(ev.clientX, ev.clientY);
    const wantsPan = state.spacePanActive || ev.button === 1 || (state.doodleMode && state.doodleTool === 'pan');

    if (wantsPan) {
      if (state.studioZoomCurrent > 1.01) {
        state.stagePanOp = {
          startX: ev.clientX,
          startY: ev.clientY,
          origPanX: state.studioPanXCurrent,
          origPanY: state.studioPanYCurrent,
          moved: false
        };
      }
      return;
    }

    if (state.doodleMode) {
      if (onCanvas) {
        state.selectedStickerId = null;
        state.activeStrokeStartedAt = performance.now();
        state.activeStroke = {
          tool: state.doodleTool,
          color: state.doodleColor,
          sizeNorm: (state.brushSize * 1.4 * DESIGN_SCALE) / cfg.width,
          points: [{ nx: pt.x / cfg.width, ny: pt.y / cfg.height }]
        };
        scheduleStudioRender();
      } else if (state.studioZoomCurrent > 1.05) {
        state.stagePanOp = {
          startX: ev.clientX,
          startY: ev.clientY,
          origPanX: state.studioPanXCurrent,
          origPanY: state.studioPanYCurrent,
          moved: false
        };
      }
      return;
    }

    const ratio = getCanvasDisplayRatio();
    const canvasRect = dom.stripCanvas.getBoundingClientRect();

    // 1) Check selected sticker handles FIRST (even if handle extends slightly past strip border!)
    if (state.selectedStickerId) {
      const sel = state.stickers.find((s) => s.id === state.selectedStickerId);
      if (sel) {
        const { hw, hh } = getStickerBounds(sel);
        const pos = getStickerWorldPos(sel, cfg);
        const safeHit = Math.max(22, Math.min(Math.round(18 * ratio), Math.min(hw, hh) * 0.48));
        const delPos = getStickerHandleWorldPos(sel, hw, -hh, cfg);
        const distToDel = Math.hypot(pt.x - delPos.x, pt.y - delPos.y);
        const distToCenter = Math.hypot(pt.x - pos.x, pt.y - pos.y);
        if (distToDel <= safeHit && (canvasRect.width >= 150 || distToDel < distToCenter)) {
          deleteSticker(sel.id);
          return;
        }
        const transPos = getStickerHandleWorldPos(sel, hw, hh, cfg);
        const distToTrans = Math.hypot(pt.x - transPos.x, pt.y - transPos.y);
        if (distToTrans <= safeHit + 5 && (canvasRect.width >= 150 || distToTrans < distToCenter)) {
          state.dragOp = {
            type: 'transform',
            sticker: sel,
            snapshotBefore: cloneStickersSnapshot(),
            moved: false,
            origScale: sel.scale,
            origRot: sel.rotation,
            startDist: Math.max(12, Math.hypot(pt.x - pos.x, pt.y - pos.y)),
            startAngle: Math.atan2(pt.y - pos.y, pt.x - pos.x)
          };
          return;
        }
      }
    }

    if (onCanvas) {
      // 2) Hit-test stickers from top to bottom
      for (let i = state.stickers.length - 1; i >= 0; i--) {
        const st = state.stickers[i];
        if (pointHitsSticker(pt, st)) {
          const snapshotBefore = cloneStickersSnapshot();
          state.selectedStickerId = st.id;
          bringStickerToFront(st.id, false);
          if (state.activeStudioTab !== 'stickers') {
            setActiveStudioTab('stickers');
          }
          const pos = getStickerWorldPos(st, cfg);
          state.dragOp = {
            type: 'move',
            sticker: st,
            snapshotBefore,
            moved: false,
            startX: pt.x,
            startY: pt.y,
            origX: pos.x,
            origY: pos.y
          };
          renderStudioCanvas();
          return;
        }
      }
    }

    // 3) Empty canvas/stage: allow 1-finger pan when zoomed in, or deselect on tap
    if (state.studioZoomCurrent > 1.05) {
      state.stagePanOp = {
        startX: ev.clientX,
        startY: ev.clientY,
        origPanX: state.studioPanXCurrent,
        origPanY: state.studioPanYCurrent,
        moved: false
      };
    } else if (state.selectedStickerId) {
      state.selectedStickerId = null;
      state.dragOp = null;
      renderStudioCanvas();
    }
  }

  function handleCanvasPointerMove(ev) {
    if (!state.stagePointers.has(ev.pointerId)) return;
    const pt = getCanvasCoords(ev);
    const cfg = getLayoutConfig();
    state.activePointers.set(ev.pointerId, pt);
    state.stagePointers.set(ev.pointerId, { clientX: ev.clientX, clientY: ev.clientY });

    // Studio stage 2-finger pinch-zoom & pan
    if (state.stagePinchOp && state.stagePointers.size === 2) {
      ev.preventDefault();
      const [p0, p1] = Array.from(state.stagePointers.values());
      const dist = Math.max(12, Math.hypot(p1.clientX - p0.clientX, p1.clientY - p0.clientY));
      const mid = getStageMidpoint(p0, p1);
      const op = state.stagePinchOp;
      const deltaPx = dist - op.startDist;
      const nextZoom = Math.max(1, Math.min(state.studioZoomMax, op.startZoom * Math.pow(2, deltaPx / op.refSpan)));
      const ratio = nextZoom / op.startZoom;
      const nextPanX = mid.x - (op.startMidX - op.startPanX) * ratio;
      const nextPanY = mid.y - (op.startMidY - op.startPanY) * ratio;
      setStudioViewport(nextZoom, nextPanX, nextPanY, false);
      return;
    }

    // 1-finger pan when zoomed in
    if (state.stagePanOp && state.stagePointers.size === 1) {
      ev.preventDefault();
      const dx = ev.clientX - state.stagePanOp.startX;
      const dy = ev.clientY - state.stagePanOp.startY;
      if (Math.hypot(dx, dy) > 4) state.stagePanOp.moved = true;
      setStudioViewport(state.studioZoom, state.stagePanOp.origPanX + dx, state.stagePanOp.origPanY + dy, false);
      return;
    }

    if (state.pinchOp && state.activePointers.size >= 2) {
      ev.preventDefault();
      const m = getTwoPointerMetrics();
      const { sticker } = state.pinchOp;
      const nextScale = state.pinchOp.origScale * (m.dist / state.pinchOp.startDist);
      sticker.scale = Math.max(0.35, Math.min(3.0, nextScale));
      sticker.rotation = state.pinchOp.origRot + (m.angle - state.pinchOp.startAngle);
      const nextX = state.pinchOp.origX + (m.midX - state.pinchOp.startMidX);
      const nextY = state.pinchOp.origY + (m.midY - state.pinchOp.startMidY);
      sticker.nx = Math.max(0.03, Math.min(0.97, nextX / cfg.width));
      sticker.ny = Math.max(0.03, Math.min(0.97, nextY / cfg.height));
      state.pinchOp.moved = true;
      scheduleStudioRender();
      return;
    }

    if (!state.activeStroke && !state.dragOp) return;
    ev.preventDefault();

    if (state.activeStroke) {
      const pts = state.activeStroke.points;
      const last = pts[pts.length - 1];
      const nx = pt.x / cfg.width;
      const ny = pt.y / cfg.height;
      if (!last || Math.hypot((nx - last.nx) * cfg.width, (ny - last.ny) * cfg.height) > 2.5) {
        pts.push({ nx, ny });
        scheduleStudioRender();
      }
      return;
    }

    if (state.dragOp) {
      const { type, sticker } = state.dragOp;
      if (type === 'move') {
        const nextX = state.dragOp.origX + (pt.x - state.dragOp.startX);
        const nextY = state.dragOp.origY + (pt.y - state.dragOp.startY);
        sticker.nx = Math.max(0.03, Math.min(0.97, nextX / cfg.width));
        sticker.ny = Math.max(0.03, Math.min(0.97, nextY / cfg.height));
        state.dragOp.moved = true;
      } else if (type === 'transform') {
        const pos = getStickerWorldPos(sticker, cfg);
        const curDist = Math.max(12, Math.hypot(pt.x - pos.x, pt.y - pos.y));
        const curAngle = Math.atan2(pt.y - pos.y, pt.x - pos.x);
        const nextScale = state.dragOp.origScale * (curDist / state.dragOp.startDist);
        sticker.scale = Math.max(0.35, Math.min(3.0, nextScale));
        sticker.rotation = state.dragOp.origRot + (curAngle - state.dragOp.startAngle);
        state.dragOp.moved = true;
      }
      scheduleStudioRender();
    }
  }

  function handleCanvasPointerUp(ev) {
    const isCancel = ev.type === 'pointercancel';
    state.activePointers.delete(ev.pointerId);
    state.stagePointers.delete(ev.pointerId);

    const captureEl = dom.canvasStageInner || dom.stripCanvas;
    if (captureEl.hasPointerCapture && captureEl.hasPointerCapture(ev.pointerId)) {
      try { captureEl.releasePointerCapture(ev.pointerId); } catch (_) {}
    }

    if (state.stagePinchOp && state.stagePointers.size < 2) {
      state.stagePinchOp = null;
      if (state.studioZoom < 1.05) {
        resetStudioViewport(false);
      }
    }

    if (state.stagePanOp && state.stagePointers.size === 0) {
      const wasTap = !state.stagePanOp.moved;
      state.stagePanOp = null;
      if (wasTap && !isCancel && state.selectedStickerId) {
        state.selectedStickerId = null;
        renderStudioCanvas();
      }
    }

    if (state.pinchOp && state.activePointers.size < 2) {
      if (state.pinchOp.moved && !isCancel) {
        state.stickerUndoStack.push(state.pinchOp.snapshotBefore);
        if (state.stickerUndoStack.length > 40) state.stickerUndoStack.shift();
        state.stickerRedoStack = [];
        updateStickerHistoryButtons();
        markStripChanged();
      }
      state.pinchOp = null;
      renderStudioCanvas();
    }

    if (state.activeStroke && state.stagePointers.size === 0) {
      if (isCancel) {
        state.activeStroke = null;
        state.activeStrokeStartedAt = 0;
        renderStudioCanvas();
      } else {
        state.doodles.push(state.activeStroke);
        state.doodleRedoStack = [];
        state.activeStroke = null;
        state.activeStrokeStartedAt = 0;
        invalidateDoodleCache();
        markStripChanged();
        updateDoodleHistoryButtons();
        renderStudioCanvas();
      }
    }

    if (state.dragOp && state.stagePointers.size === 0) {
      if (state.dragOp.moved && !isCancel) {
        state.stickerUndoStack.push(state.dragOp.snapshotBefore);
        if (state.stickerUndoStack.length > 40) state.stickerUndoStack.shift();
        state.stickerRedoStack = [];
        updateStickerHistoryButtons();
        markStripChanged();
      }
      state.dragOp = null;
      renderStudioCanvas();
    }
  }

  function addStickerToStrip(packId, customText = null, imageDataUrl = null, customDims = null) {
    let w = 120;
    let h = 46;
    const textMode = customText ? state.textOverlayMode : 'stamp';
    const stampFont = state.stampFont || 'typewriter';

    if (imageDataUrl && customDims) {
      w = customDims.w;
      h = customDims.h;
      ensureStickerImageLoaded(imageDataUrl);
    } else if (!customText) {
      const def = STICKER_PACK.find((s) => s.id === packId);
      if (!def) return;
      w = def.w;
      h = def.h;
    } else if (textMode === 'free') {
      const dims = measureFreeTextSize(customText, stampFont);
      w = dims.w;
      h = dims.h;
    } else {
      const dims = measureCustomStampSize(customText);
      w = dims.w;
      h = dims.h;
    }

    pushStickerHistory();
    const st = {
      id: uid(),
      packId,
      customText,
      textMode,
      stampFont,
      stampStyle: state.activeStampStyle,
      imageDataUrl: imageDataUrl || null,
      flipped: false,
      w,
      h,
      nx: 0.5 + (Math.random() - 0.5) * 0.14,
      ny: 0.45 + (Math.random() - 0.5) * 0.14,
      scale: imageDataUrl ? 1.0 : 1.15,
      rotation: imageDataUrl ? 0 : (Math.random() - 0.5) * 0.22
    };

    setDoodleMode(false);
    state.stickers.push(st);
    state.selectedStickerId = st.id;
    markStripChanged();
    renderStudioCanvas();
  }

  async function handleCustomStickerImageFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      showToast('select a valid image file');
      return;
    }
    try {
      const c = await loadImageFileToCanvas(file);
      const maxDim = 360;
      const scale = Math.min(1, maxDim / Math.max(c.width, c.height));
      const rw = Math.max(24, Math.round(c.width * scale));
      const rh = Math.max(24, Math.round(c.height * scale));
      const out = document.createElement('canvas');
      out.width = rw;
      out.height = rh;
      const octx = out.getContext('2d');
      octx.imageSmoothingEnabled = true;
      octx.imageSmoothingQuality = 'high';
      octx.drawImage(c, 0, 0, rw, rh);
      const dataUrl = out.toDataURL('image/png');
      const dispScale = 120 / Math.max(rw, rh);
      addStickerToStrip('custom-img', null, dataUrl, {
        w: Math.max(40, Math.round(rw * dispScale)),
        h: Math.max(40, Math.round(rh * dispScale))
      });
      showToast('custom image sticker added');
    } catch (_) {
      showToast('could not load sticker image');
    }
  }

  function bringStickerToFront(id, recordHistory = true) {
    const idx = state.stickers.findIndex((s) => s.id === id);
    if (idx === -1 || idx === state.stickers.length - 1) return;
    if (recordHistory) pushStickerHistory();
    const [item] = state.stickers.splice(idx, 1);
    state.stickers.push(item);
    if (recordHistory) markStripChanged();
  }

  function sendStickerToBack(id) {
    const idx = state.stickers.findIndex((s) => s.id === id);
    if (idx <= 0) return;
    pushStickerHistory();
    const [item] = state.stickers.splice(idx, 1);
    state.stickers.unshift(item);
    markStripChanged();
    renderStudioCanvas();
  }

  function flipSelectedSticker() {
    const sel = state.stickers.find((s) => s.id === state.selectedStickerId);
    if (!sel) return;
    pushStickerHistory();
    sel.flipped = !sel.flipped;
    markStripChanged();
    renderStudioCanvas();
  }

  function resetSelectedStickerTransform() {
    const sel = state.stickers.find((s) => s.id === state.selectedStickerId);
    if (!sel) return;
    pushStickerHistory();
    sel.scale = 1.0;
    sel.rotation = 0;
    sel.flipped = false;
    markStripChanged();
    renderStudioCanvas();
  }

  function deleteSticker(id) {
    if (!state.stickers.some((s) => s.id === id)) return;
    pushStickerHistory();
    state.stickers = state.stickers.filter((s) => s.id !== id);
    if (state.selectedStickerId === id) state.selectedStickerId = null;
    markStripChanged();
    renderStudioCanvas();
  }

  function updateSelectedStickerBar() {
    const sel = !state.doodleMode && state.selectedStickerId
      ? state.stickers.find((s) => s.id === state.selectedStickerId)
      : null;

    if (sel) {
      dom.selectedStickerBar.classList.remove('is-hidden');
      const pct = Math.round(sel.scale * 100);
      const deg = Math.round(((sel.rotation * 180) / Math.PI) % 360);
      const normDeg = deg > 180 ? deg - 360 : deg < -180 ? deg + 360 : deg;
      if (dom.stickerScaleSlider) dom.stickerScaleSlider.value = String(Math.max(35, Math.min(300, pct)));
      if (dom.stickerScaleValue) dom.stickerScaleValue.textContent = `${pct}%`;
      if (dom.stickerRotateSlider) dom.stickerRotateSlider.value = String(normDeg);
      if (dom.stickerRotateValue) dom.stickerRotateValue.textContent = `${normDeg}°`;
      if (dom.editSelectedTextWrap && dom.editSelectedTextInput) {
        const isText = Boolean(sel.customText);
        dom.editSelectedTextWrap.classList.toggle('is-hidden', !isText);
        if (isText && document.activeElement !== dom.editSelectedTextInput) {
          dom.editSelectedTextInput.value = sel.customText;
        }
      }
    } else {
      dom.selectedStickerBar.classList.add('is-hidden');
      if (dom.editSelectedTextWrap) dom.editSelectedTextWrap.classList.add('is-hidden');
    }
  }

  function setActiveStudioTab(target) {
    const valid = target === 'filter' || target === 'stickers' || target === 'doodle' ? target : 'frame';
    state.activeStudioTab = valid;
    document.querySelectorAll('[data-studio-tab]').forEach((b) => {
      const active = b.dataset.studioTab === valid;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.studio-tab-panel').forEach((panel) => {
      panel.classList.toggle('is-active', panel.id === `panel-${valid}`);
    });
    if (dom.studioWorkspace) {
      dom.studioWorkspace.classList.toggle('is-doodle-tab', valid === 'doodle');
    }
    setDoodleMode(valid === 'doodle');
  }

  function setDoodleMode(enabled) {
    state.doodleMode = Boolean(enabled);
    if (dom.stripCanvas) {
      const isPan = state.doodleMode && (state.doodleTool === 'pan' || state.spacePanActive);
      dom.stripCanvas.classList.toggle('is-drawing', state.doodleMode && !isPan);
      dom.stripCanvas.classList.toggle('is-panning', isPan || state.spacePanActive);
    }
    if (dom.canvasHint) {
      if (state.doodleMode) {
        state.selectedStickerId = null;
        if (state.doodleTool === 'pan') {
          dom.canvasHint.textContent = 'pan mode — drag zoomed strip · switch back to marker to draw';
        } else if (state.doodleTool === 'eraser') {
          dom.canvasHint.textContent = 'eraser active — 1 finger erases · 2 fingers or space+drag pans';
        } else {
          dom.canvasHint.textContent = `${state.doodleTool === 'pen' ? 'marker' : state.doodleTool} active — 1 finger draws · 2 fingers or space+drag pans`;
        }
      } else {
        dom.canvasHint.textContent = 'tap stickers to edit · pinch stage to zoom & pan';
      }
    } else if (state.doodleMode) {
      state.selectedStickerId = null;
    }
    renderStudioCanvas();
  }

  function setDoodleTool(tool) {
    const valid = ['pen', 'highlighter', 'neon', 'eraser', 'pan'].includes(tool) ? tool : 'pen';
    state.doodleTool = valid;
    if (dom.doodleToolSelector) {
      dom.doodleToolSelector.querySelectorAll('[data-doodle-tool]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.doodleTool === state.doodleTool);
      });
    }
    updateBrushPreview();
    if (state.doodleMode) setDoodleMode(true);
  }

  function updateBrushPreview() {
    if (!dom.brushSizePreview) return;
    const d = Math.max(4, Math.min(22, Math.round(state.brushSize * 0.85)));
    dom.brushSizePreview.style.width = `${d}px`;
    dom.brushSizePreview.style.height = `${d}px`;
    dom.brushSizePreview.style.background = (state.doodleTool === 'eraser' || state.doodleTool === 'pan') ? 'transparent' : state.doodleColor;
    dom.brushSizePreview.style.opacity = state.doodleTool === 'highlighter' ? '0.5' : '1';
    dom.brushSizePreview.style.boxShadow = state.doodleTool === 'neon' ? `0 0 8px ${state.doodleColor}` : 'none';
  }

  function updateDoodleHistoryButtons() {
    if (dom.doodleUndoBtn) dom.doodleUndoBtn.disabled = state.doodles.length === 0;
    if (dom.doodleRedoBtn) dom.doodleRedoBtn.disabled = state.doodleRedoStack.length === 0;
  }

  /* ==================== PRINT-OUT REVEAL & VIEW SWITCHING ==================== */
  function switchView(nextView) {
    state.view = nextView;
    state.activePointers.clear();
    state.stagePointers.clear();
    state.activeStroke = null;
    state.activeStrokeStartedAt = 0;
    state.dragOp = null;
    state.pinchOp = null;
    state.stagePinchOp = null;
    state.stagePanOp = null;

    dom.boothView.classList.toggle('is-hidden', nextView !== 'booth');
    dom.studioView.classList.toggle('is-hidden', nextView !== 'studio');

    if (nextView === 'studio') {
      resetStudioViewport(true);
      setDoodleMode(state.activeStudioTab === 'doodle');
      if (dom.studioWorkspace) {
        dom.studioWorkspace.classList.toggle('is-doodle-tab', state.activeStudioTab === 'doodle');
      }
      syncStudioControlsUI();
      renderStudioRetakeRow();
      invalidateCanvasCache();
      renderStudioCanvas();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      renderFilmTray();
      updateCropGuides();
    }
  }

  function openPrintRevealAndStudio() {
    const previewCanvas = document.createElement('canvas');
    invalidateCanvasCache();
    renderStripToCanvas(previewCanvas, true);
    dom.printRevealImg.src = previewCanvas.toDataURL('image/jpeg', 0.94);

    dom.printRevealOverlay.classList.remove('is-hidden');
    updateBodyScrollLock();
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
    if (dom.printRevealOverlay.classList.contains('is-hidden')) return;
    dom.printRevealOverlay.classList.add('is-hidden');
    dom.printRevealImg.classList.remove('is-printing');
    updateBodyScrollLock();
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

  async function downloadCurrentStrip(format = 'png') {
    closeAllPopovers();
    const isJpg = format === 'jpg';
    const canvas = createExportCanvas();
    const blob = await canvasToBlob(canvas, isJpg ? 'image/jpeg' : 'image/png', isJpg ? 0.92 : 0.96);
    if (!blob) return;
    const filename = isJpg ? makeStripFilename().replace('.png', '.jpg') : makeStripFilename();
    triggerDownloadBlob(blob, filename);
    state.hasExportedCurrentRoll = true;
    await saveCanvasToLocalGallery(canvas, false, false);
    showToast(isJpg ? 'downloaded light jpg & saved locally' : 'downloaded full-res hd png & saved locally');
  }

  async function exportStoryCard9x16() {
    closeAllPopovers();
    const stripCanvas = createExportCanvas();
    const W = 1080;
    const H = 1920;
    const card = document.createElement('canvas');
    card.width = W;
    card.height = H;
    const ctx = card.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const colorCfg = getFrameColorConfig();
    ctx.fillStyle = colorCfg.id === 'kyoto' ? '#185A26' : '#288A3C';
    ctx.fillRect(0, 0, W, H);

    // Subtle tactile grain on backdrop
    const gp = ctx.createPattern(getGrainTile(), 'repeat');
    if (gp) {
      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = gp;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    const padX = 96;
    const padY = 128;
    const scale = Math.min((W - padX * 2) / stripCanvas.width, (H - padY * 2) / stripCanvas.height);
    const drawW = Math.round(stripCanvas.width * scale);
    const drawH = Math.round(stripCanvas.height * scale);
    const dx = Math.round((W - drawW) / 2);
    const dy = Math.round((H - drawH) / 2);

    ctx.save();
    ctx.shadowColor = 'rgba(10, 42, 18, 0.44)';
    ctx.shadowBlur = 48;
    ctx.shadowOffsetY = 20;
    ctx.drawImage(stripCanvas, dx, dy, drawW, drawH);
    ctx.restore();

    const blob = await canvasToBlob(card, 'image/png');
    if (!blob) return;
    triggerDownloadBlob(blob, makeStripFilename().replace('.png', '-story.png'));
    state.hasExportedCurrentRoll = true;
    showToast('downloaded 9:16 story card png');
  }

  async function exportIndividualPhotos() {
    closeAllPopovers();
    const cfg = getLayoutConfig();
    const baseName = makeStripFilename().replace('.png', '');
    let saved = 0;

    for (let i = 0; i < cfg.count; i++) {
      const slot = state.slots[i];
      if (!slot) continue;
      const rect = cfg.slots[i];
      const fc = getFilteredSlotCanvas(slot, i, rect.w, rect.h, false);
      const out = document.createElement('canvas');
      out.width = rect.w;
      out.height = rect.h;
      const ctx = out.getContext('2d');
      ctx.drawImage(fc, 0, 0);

      if (state.showVignette) {
        const grad = ctx.createRadialGradient(rect.w / 2, rect.h / 2, Math.min(rect.w, rect.h) * 0.38, rect.w / 2, rect.h / 2, Math.max(rect.w, rect.h) * 0.78);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, 'rgba(12,6,4,0.28)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, rect.w, rect.h);
      }
      if (state.showLightLeaks) {
        drawLightLeakOnRect(ctx, 0, 0, rect.w, rect.h, i);
      }
      if (state.showGrain) {
        const gp = ctx.createPattern(getGrainTile(), 'repeat');
        if (gp) {
          ctx.save();
          ctx.globalCompositeOperation = 'soft-light';
          ctx.globalAlpha = 0.36;
          ctx.fillStyle = gp;
          ctx.fillRect(0, 0, rect.w, rect.h);
          ctx.restore();
        }
      }

      const blob = await canvasToBlob(out, 'image/png');
      if (blob) {
        triggerDownloadBlob(blob, `${baseName}-frame-${i + 1}.png`);
        saved++;
        await sleep(160);
      }
    }

    if (saved > 0) {
      state.hasExportedCurrentRoll = true;
      showToast(`downloaded ${saved} individual photo${saved > 1 ? 's' : ''}`);
    } else {
      showToast('no captured frames to export');
    }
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
        state.hasExportedCurrentRoll = true;
        await saveCanvasToLocalGallery(canvas, false, false);
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    if (navigator.clipboard && window.ClipboardItem) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        state.hasExportedCurrentRoll = true;
        await saveCanvasToLocalGallery(canvas, false, false);
        showToast('hd strip copied to clipboard');
        return;
      } catch (_) {}
    }

    triggerDownloadBlob(blob, filename);
    state.hasExportedCurrentRoll = true;
    await saveCanvasToLocalGallery(canvas, false, false);
    showToast('downloaded full-res hd png');
  }

  async function exportPrintSheet4x6() {
    closeAllPopovers();
    const stripCanvas = createExportCanvas();
    const isTall = state.layout === 'strip4' || state.layout === 'strip3';

    // 300 DPI 4x6 inch sheet: 1200x1800 portrait (tall strips) or 1800x1200 landscape (2x2 / polaroid)
    const sheet = document.createElement('canvas');
    sheet.width = isTall ? 1200 : 1800;
    sheet.height = isTall ? 1800 : 1200;
    const ctx = sheet.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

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

    [leftX, rightX].forEach((xPos) => {
      ctx.drawImage(stripCanvas, xPos, y, drawW, drawH);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.14)';
      ctx.lineWidth = 1;
      ctx.strokeRect(xPos, y, drawW, drawH);
    });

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
    state.hasExportedCurrentRoll = true;
    showToast('downloaded 4×6 dual-strip print sheet');
  }

  /* ==================== FULL-RES LOCAL GALLERY & SESSION AUTO-SAVE (IndexedDB) ==================== */
  const LocalGalleryDB = {
    dbPromise: null,
    open() {
      if (this.dbPromise) return this.dbPromise;
      this.dbPromise = new Promise((resolve, reject) => {
        if (!window.indexedDB) {
          reject(new Error('IndexedDB unavailable'));
          return;
        }
        const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
        req.onupgradeneeded = (ev) => {
          const db = ev.target.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(IDB_SESSION_STORE)) {
            db.createObjectStore(IDB_SESSION_STORE, { keyPath: 'key' });
          }
          if (!db.objectStoreNames.contains(IDB_BLOB_STORE)) {
            db.createObjectStore(IDB_BLOB_STORE, { keyPath: 'id' });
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
    },
    async saveSession(payload) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_SESSION_STORE, 'readwrite');
        tx.objectStore(IDB_SESSION_STORE).put({ key: 'active', ...payload });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    },
    async loadSession() {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_SESSION_STORE, 'readonly');
        const req = tx.objectStore(IDB_SESSION_STORE).get('active');
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    },
    async clearSession() {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction([IDB_SESSION_STORE, IDB_BLOB_STORE], 'readwrite');
        tx.objectStore(IDB_SESSION_STORE).delete('active');
        tx.objectStore(IDB_BLOB_STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    },
    async putSlotBlob(id, localBlob, remoteBlob) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_BLOB_STORE, 'readwrite');
        tx.objectStore(IDB_BLOB_STORE).put({ id, localBlob, remoteBlob });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    },
    async getSlotBlob(id) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_BLOB_STORE, 'readonly');
        const req = tx.objectStore(IDB_BLOB_STORE).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    }
  };

  async function ensureSlotBlobsCached(slot) {
    if (!slot || !slot.id) return null;
    if (state.slotBlobCache.has(slot.id)) {
      return state.slotBlobCache.get(slot.id);
    }
    const localBlob = slot.local ? await canvasToBlob(slot.local, 'image/jpeg', 0.93) : null;
    const remoteBlob = slot.remote ? await canvasToBlob(slot.remote, 'image/jpeg', 0.93) : null;
    const pair = { localBlob, remoteBlob };
    state.slotBlobCache.set(slot.id, pair);
    // Keep cache bounded
    if (state.slotBlobCache.size > 16) {
      const oldestKey = state.slotBlobCache.keys().next().value;
      if (oldestKey) state.slotBlobCache.delete(oldestKey);
    }
    await LocalGalleryDB.putSlotBlob(slot.id, localBlob, remoteBlob).catch(() => {});
    return pair;
  }

  function buildSerializableStyleState() {
    return {
      mode: state.mode,
      layout: state.layout,
      splitStyle: state.splitStyle,
      swapSides: state.swapSides,
      partnerBalance: state.partnerBalance,
      filterId: state.filterId,
      filterStrength: state.filterStrength,
      exposure: state.exposure,
      contrast: state.contrast,
      warmth: state.warmth,
      saturation: state.saturation,
      fade: state.fade,
      frameColorId: state.frameColorId,
      customPaperHex: state.customPaperHex,
      framePatternId: state.framePatternId,
      cornerStyle: state.cornerStyle,
      caption: state.caption,
      captionFont: state.captionFont,
      showDateStamp: state.showDateStamp,
      customDateText: state.customDateText,
      dateFormat: state.dateFormat,
      datePlacement: state.datePlacement,
      showGrain: state.showGrain,
      showVignette: state.showVignette,
      showLightLeaks: state.showLightLeaks,
      showHallmark: state.showHallmark,
      stickers: state.stickers.map((s) => ({ ...s })),
      doodles: state.doodles.map((d) => ({
        tool: d.tool || 'pen',
        color: d.color,
        sizeNorm: d.sizeNorm,
        points: d.points.map((p) => ({ nx: p.nx, ny: p.ny }))
      }))
    };
  }

  async function buildEditableProjectSnapshot() {
    const serializedSlots = await Promise.all(
      state.slots.map(async (slot) => {
        if (!slot) return null;
        const blobs = await ensureSlotBlobsCached(slot);
        return {
          id: slot.id,
          shotKey: slot.shotKey,
          localBlob: blobs ? blobs.localBlob : null,
          remoteBlob: blobs ? blobs.remoteBlob : null,
          remoteIsHD: Boolean(slot.remoteIsHD),
          localIsPlaceholder: Boolean(slot.localIsPlaceholder),
          mode: slot.mode,
          hostIsLocal: Boolean(slot.hostIsLocal),
          adjust: slot.adjust ? { ...slot.adjust } : { panX: 0, panY: 0, zoom: 1, rotation: 0, flipX: false }
        };
      })
    );
    return {
      ...buildSerializableStyleState(),
      slots: serializedSlots
    };
  }

  function scheduleSessionSave() {
    if (state.suppressPersist) return;
    clearTimeout(state.sessionSaveTimer);
    state.sessionSaveTimer = setTimeout(() => {
      persistActiveSession().catch(() => {});
    }, 650);
  }

  async function persistActiveSession() {
    const hasAnySlot = state.slots.some(Boolean);
    if (!hasAnySlot && !state.stickers.length && !state.doodles.length) {
      await LocalGalleryDB.clearSession().catch(() => {});
      return;
    }

    // Only encode any new/uncached slot once — metadata edits never re-encode photos!
    const slotRefs = await Promise.all(
      state.slots.map(async (slot) => {
        if (!slot) return null;
        await ensureSlotBlobsCached(slot);
        return {
          id: slot.id,
          shotKey: slot.shotKey,
          remoteIsHD: Boolean(slot.remoteIsHD),
          localIsPlaceholder: Boolean(slot.localIsPlaceholder),
          mode: slot.mode,
          hostIsLocal: Boolean(slot.hostIsLocal),
          adjust: slot.adjust ? { ...slot.adjust } : { panX: 0, panY: 0, zoom: 1, rotation: 0, flipX: false }
        };
      })
    );

    await LocalGalleryDB.saveSession({
      savedAt: Date.now(),
      ...buildSerializableStyleState(),
      slotRefs
    });
  }

  async function blobToCanvas(blob) {
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    try {
      return await loadDataUrlToCanvas(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function applySavedProjectSnapshot(saved, toastMsg = 'restored previous roll', openStudio = false) {
    if (!saved) return false;
    const rawList = Array.isArray(saved.slotRefs) ? saved.slotRefs : Array.isArray(saved.slots) ? saved.slots : null;
    if (!rawList || !rawList.some(Boolean)) return false;

    const restoredSlots = await Promise.all(
      rawList.slice(0, 4).map(async (s) => {
        if (!s) return null;
        let localBlob = s.localBlob || null;
        let remoteBlob = s.remoteBlob || null;
        if (!localBlob && s.id) {
          const rec = await LocalGalleryDB.getSlotBlob(s.id).catch(() => null);
          if (rec) {
            localBlob = rec.localBlob || null;
            remoteBlob = rec.remoteBlob || null;
          }
        }
        if (!localBlob) return null;
        const local = await blobToCanvas(localBlob);
        if (!local) return null;
        const remote = remoteBlob ? await blobToCanvas(remoteBlob) : null;
        const slotId = s.id || uid();
        state.slotBlobCache.set(slotId, { localBlob, remoteBlob });
        return {
          id: slotId,
          shotKey: s.shotKey || uid(),
          local,
          remote,
          remoteIsHD: Boolean(s.remoteIsHD),
          localIsPlaceholder: Boolean(s.localIsPlaceholder),
          mode: s.mode || 'solo',
          hostIsLocal: Boolean(s.hostIsLocal),
          adjust: s.adjust ? { ...s.adjust } : { panX: 0, panY: 0, zoom: 1, rotation: 0, flipX: false }
        };
      })
    );

    while (restoredSlots.length < 4) restoredSlots.push(null);
    if (!restoredSlots.some(Boolean)) return false;

    state.suppressPersist = true;
    try {
      state.slots = restoredSlots;
      state.adjustSlotIndex = -1;
      if (saved.layout && LAYOUTS[saved.layout]) state.layout = saved.layout;
      if (saved.splitStyle) state.splitStyle = saved.splitStyle;
      if (typeof saved.swapSides === 'boolean') state.swapSides = saved.swapSides;
      if (typeof saved.partnerBalance === 'number') state.partnerBalance = saved.partnerBalance;
      if (saved.filterId) state.filterId = saved.filterId;
      if (typeof saved.filterStrength === 'number') state.filterStrength = saved.filterStrength;
      if (typeof saved.exposure === 'number') state.exposure = saved.exposure;
      if (typeof saved.contrast === 'number') state.contrast = saved.contrast;
      if (typeof saved.warmth === 'number') state.warmth = saved.warmth;
      if (typeof saved.saturation === 'number') state.saturation = saved.saturation;
      if (typeof saved.fade === 'number') state.fade = saved.fade;
      if (saved.frameColorId) state.frameColorId = saved.frameColorId;
      if (saved.customPaperHex) state.customPaperHex = saved.customPaperHex;
      if (saved.framePatternId) state.framePatternId = saved.framePatternId;
      if (saved.cornerStyle) state.cornerStyle = saved.cornerStyle;
      if (typeof saved.caption === 'string') state.caption = saved.caption;
      if (saved.captionFont) state.captionFont = saved.captionFont;
      if (typeof saved.showDateStamp === 'boolean') state.showDateStamp = saved.showDateStamp;
      if (typeof saved.customDateText === 'string') state.customDateText = saved.customDateText;
      if (saved.dateFormat) state.dateFormat = saved.dateFormat;
      if (saved.datePlacement) state.datePlacement = saved.datePlacement;
      if (typeof saved.showGrain === 'boolean') state.showGrain = saved.showGrain;
      if (typeof saved.showVignette === 'boolean') state.showVignette = saved.showVignette;
      if (typeof saved.showLightLeaks === 'boolean') state.showLightLeaks = saved.showLightLeaks;
      if (typeof saved.showHallmark === 'boolean') state.showHallmark = saved.showHallmark;
      if (Array.isArray(saved.stickers)) {
        state.stickers = saved.stickers.map((st) => {
          if (st.imageDataUrl) ensureStickerImageLoaded(st.imageDataUrl);
          return { ...st };
        });
      } else {
        state.stickers = [];
      }
      if (Array.isArray(saved.doodles)) {
        state.doodles = saved.doodles.map((d) => ({
          tool: d.tool || 'pen',
          color: d.color || '#F6EA28',
          sizeNorm: d.sizeNorm || 0.014,
          points: (d.points || []).map((p) => ({ nx: p.nx, ny: p.ny }))
        }));
      } else {
        state.doodles = [];
      }
      state.stickerUndoStack = [];
      state.stickerRedoStack = [];
      state.doodleRedoStack = [];
      state.selectedStickerId = null;
      invalidateDoodleCache();
      updateDoodleHistoryButtons();
      updateStickerHistoryButtons();

      setLayout(state.layout, false);
      setSplitStyle(state.splitStyle, false);
      setFilter(state.filterId, false);
      setExposure(state.exposure, false);
      if (dom.liveStripCaption) {
        dom.liveStripCaption.textContent = (state.caption || "snapmatic '26").toLowerCase();
      }
      syncLivePaperStripTheme();
      syncStudioControlsUI();
      invalidateCanvasCache();
      renderFilmTray();
      state.hasExportedCurrentRoll = true;
    } finally {
      state.suppressPersist = false;
    }

    if (openStudio) {
      switchView('studio');
    } else if (state.view === 'studio') {
      renderStudioCanvas();
    }
    if (toastMsg) showToast(toastMsg);
    return true;
  }

  async function restoreActiveSession() {
    try {
      const saved = await LocalGalleryDB.loadSession();
      return await applySavedProjectSnapshot(saved, 'restored previous roll', false);
    } catch (_) {
      return false;
    }
  }

  function revokeGalleryUrls(items) {
    items.forEach((it) => {
      if (it.previewUrl && it.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(it.previewUrl);
      }
    });
  }

  async function loadLocalGallery() {
    try {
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

  async function saveCanvasToLocalGallery(sourceCanvas, notify = true, allowDuplicate = false) {
    if (!allowDuplicate && state.lastSavedStripRevision === state.stripRevision && state.gallery.length > 0) {
      if (notify) showToast('already saved in local gallery');
      return;
    }

    const blob = await canvasToBlob(sourceCanvas, 'image/png');
    if (!blob) return;

    const projectSnapshot = await buildEditableProjectSnapshot().catch(() => null);
    const record = {
      id: uid(),
      blob,
      projectSnapshot,
      caption: (state.caption || 'snapmatic').trim(),
      layout: getLayoutConfig().name,
      together: state.mode === 'together',
      createdAt: formatRetroDate(),
      timestamp: Date.now()
    };

    const previewUrl = URL.createObjectURL(blob);
    state.gallery.unshift({ ...record, previewUrl });
    state.lastSavedStripRevision = state.stripRevision;
    state.lastSavedGalleryItemId = record.id;
    state.hasExportedCurrentRoll = true;

    try {
      await LocalGalleryDB.put(record);
      while (state.gallery.length > MAX_GALLERY_ITEMS) {
        const dropped = state.gallery.pop();
        if (dropped) {
          if (dropped.previewUrl && dropped.previewUrl.startsWith('blob:')) URL.revokeObjectURL(dropped.previewUrl);
          await LocalGalleryDB.delete(dropped.id).catch(() => {});
        }
      }
    } catch (_) {
      // Keep in-memory fallback if IndexedDB is blocked
    }

    renderGalleryUI();
    if (notify) showToast('saved full-res hd png locally (zero cloud)');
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
    updateBodyScrollLock();
  }

  function closeGalleryDrawer() {
    dom.galleryBackdrop.classList.add('is-hidden');
    dom.galleryDrawer.classList.add('is-hidden');
    updateBodyScrollLock();
  }

  function openLightbox(itemId) {
    const item = state.gallery.find((g) => g.id === itemId);
    if (!item) return;
    state.lightboxItemId = itemId;
    dom.lightboxImg.src = item.previewUrl || item.dataUrl;
    dom.lightboxMeta.textContent = `${item.layout}${item.together ? ' · 2p' : ''} · ${item.createdAt}`;
    dom.lightboxShareBtn.textContent = navigator.share ? 'share' : 'copy';
    if (dom.lightboxEditBtn) {
      dom.lightboxEditBtn.classList.toggle('is-hidden', !item.projectSnapshot);
    }
    dom.galleryLightbox.classList.remove('is-hidden');
    updateBodyScrollLock();
  }

  function closeLightbox() {
    state.lightboxItemId = null;
    dom.galleryLightbox.classList.add('is-hidden');
    updateBodyScrollLock();
  }

  /* ==================== PRIVATE WEBRTC P2P TOGETHER ENGINE ==================== */
  function updateTogetherViewOrder() {
    // Host is canonical pane #1 (left/top/odd) unless swapSides is toggled
    const localIsFirst = state.mode !== 'together'
      ? true
      : (state.p2p.isHost ? !state.swapSides : state.swapSides);

    dom.splitViewfinder.setAttribute('data-order', localIsFirst ? 'local-first' : 'remote-first');

    if (state.splitStyle === 'alternate') {
      const cfg = getLayoutConfig();
      if (cfg.count === 3) {
        dom.localPaneBadge.textContent = localIsFirst ? 'you · 1,3' : 'you · 2';
        dom.remotePaneBadge.textContent = localIsFirst ? 'friend · 2' : 'friend · 1,3';
      } else {
        dom.localPaneBadge.textContent = localIsFirst ? 'you · 1,3' : 'you · 2,4';
        dom.remotePaneBadge.textContent = localIsFirst ? 'friend · 2,4' : 'friend · 1,3';
      }
    } else {
      dom.localPaneBadge.textContent = 'you';
      dom.remotePaneBadge.textContent = 'friend';
    }
  }

  function toggleSwapSides(broadcast = true) {
    state.swapSides = !state.swapSides;
    updateTogetherViewOrder();
    if (broadcast && state.p2p.connected) {
      broadcastBoothSettings();
    }
    markStripChanged();
    invalidateCanvasCache();
    renderFilmTray();
    renderStudioCanvas();
    showToast('swapped 2p sides');
  }

  function setMode(nextMode) {
    if (state.mode === nextMode) return;
    if (state.isCapturing) abortCapture(true);
    clearRetakeMode();
    clearSwapMode();
    closeSlotActionBar();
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

    if (nextMode === 'together' && window.innerWidth <= 600 && !state.userChoseSplit && state.splitStyle === 'side') {
      setSplitStyle('stack', false);
    }

    updateTogetherViewOrder();
    updateViewfinderAspectForMobile();
    updateTogetherBadges();
    updateCropGuides();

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

    if (dom.activeSplitLabel) {
      dom.activeSplitLabel.textContent = nextSplit === 'side' ? 'side' : nextSplit === 'stack' ? 'stack' : 'alt';
    }

    updateTogetherViewOrder();
    updateViewfinderAspectForMobile();
    updateCropGuides();

    if (broadcast && state.p2p.connected) {
      broadcastBoothSettings();
    }

    markStripChanged();
    invalidateCanvasCache();
    renderFilmTray();
    renderStudioCanvas();
  }

  function updateViewfinderAspectForMobile() {
    const isMobileStack = state.mode === 'together' && state.splitStyle === 'stack';
    dom.viewfinderWrap.classList.toggle('is-mobile-stack', isMobileStack);
  }

  function updateHdSyncUI() {
    if (!dom.hdSyncBadge) return;
    const busy = state.p2p.inFlightTransfers > 0 || state.p2p.incomingFrames.size > 0;
    dom.hdSyncBadge.classList.toggle('is-hidden', !busy);
  }

  function updateTogetherBadges() {
    const linked = state.p2p.connected;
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
    if (dom.liveSyncStyleWrap) dom.liveSyncStyleWrap.classList.toggle('is-hidden', !linked);
    if (dom.liveSyncStyleToggle) dom.liveSyncStyleToggle.checked = Boolean(state.p2p.liveStyleSync);
    if (dom.liveSyncStyleState) dom.liveSyncStyleState.textContent = state.p2p.liveStyleSync ? 'on' : 'off';
    if (dom.resyncFramesBtn) dom.resyncFramesBtn.classList.toggle('is-hidden', !linked);
    if (dom.studioMore2pDivider) dom.studioMore2pDivider.classList.toggle('is-hidden', !linked);
    dom.micToggleBtn.classList.toggle('is-hidden', !linked);
    dom.peerConnectedView.classList.toggle('is-hidden', !linked);
    dom.peerSetupView.classList.toggle('is-hidden', linked);

    const showReconnect = !linked && state.p2p.droppedRoom && Boolean(state.p2p.lastRoomCode);
    dom.reconnectBanner.classList.toggle('is-hidden', !showReconnect);
    if (showReconnect) {
      dom.reconnectBannerText.textContent = `disconnected · room ${state.p2p.lastRoomCode}`;
    }

    updateTogetherViewOrder();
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
    dom.micToggleBtn.textContent = state.micEnabled ? 'mic on' : 'mic';
    dom.micToggleBtn.classList.toggle('is-mic-live', state.micEnabled);
  }

  function tryPlayRemoteVoice(showUnlockIfBlocked = true) {
    if (!dom.remoteVoiceAudio || !dom.remoteVoiceAudio.srcObject) return;
    dom.remoteVoiceAudio.play()
      .then(() => {
        if (dom.audioUnlockBtn) dom.audioUnlockBtn.classList.add('is-hidden');
      })
      .catch(() => {
        if (showUnlockIfBlocked && dom.audioUnlockBtn) {
          dom.audioUnlockBtn.classList.remove('is-hidden');
        }
      });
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
    if (dom.audioUnlockBtn) {
      dom.audioUnlockBtn.classList.add('is-hidden');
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
      state.p2p.manualSilentCtx = ctx;
      return track;
    } catch (_) {
      return null;
    }
  }

  async function toggleVoiceMic() {
    if (!state.p2p.connected) return;
    SoundFX.unlock();

    if (state.micStream) {
      state.micEnabled = !state.micEnabled;
      state.micStream.getAudioTracks().forEach((t) => {
        t.enabled = state.micEnabled;
      });
      updateMicButtonUI();
      sendPeerMessage({ type: 'mic_state', enabled: state.micEnabled });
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

      if (state.p2p.method === 'peerjs' && state.p2p.peer && state.p2p.partnerPeerId) {
        // Close any stale/one-way voice call before opening a clean bidirectional one
        if (state.p2p.voiceCall) {
          try { state.p2p.voiceCall.close(); } catch (_) {}
          state.p2p.voiceCall = null;
        }
        const vCall = state.p2p.peer.call(state.p2p.partnerPeerId, micStream, { metadata: { kind: 'voice' } });
        if (vCall) {
          state.p2p.voiceCall = vCall;
          vCall.on('stream', (remoteAudio) => {
            dom.remoteVoiceAudio.srcObject = remoteAudio;
            tryPlayRemoteVoice();
          });
        }
      } else if (state.p2p.method === 'manual' && state.p2p.manualPc) {
        const audioTrack = micStream.getAudioTracks()[0];
        const sender = state.p2p.manualPc.getSenders().find((s) => s.track && s.track.kind === 'audio');
        if (!sender || !audioTrack) {
          micStream.getTracks().forEach((t) => t.stop());
          showToast('voice channel unavailable in this manual session');
          return;
        }
        await sender.replaceTrack(audioTrack);
      }

      state.micStream = micStream;
      state.micEnabled = true;
      updateMicButtonUI();
      sendPeerMessage({ type: 'mic_state', enabled: true });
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
    updateBodyScrollLock();
  }

  function closeTogetherModal() {
    dom.togetherModal.classList.add('is-hidden');
    updateBodyScrollLock();
  }

  function attachRemoteStream(stream) {
    state.remoteStream = stream;
    dom.remoteVideo.srcObject = stream;
    dom.remoteVideo.play().catch(() => {});
    dom.waitingFriendOverlay.classList.add('is-hidden');
    applyRemoteVideoTransform();
    updateCropGuides();
  }

  function broadcastBoothSettings() {
    if (!state.p2p.connected) return;
    sendPeerMessage({
      type: 'sync_booth',
      layout: state.layout,
      splitStyle: state.splitStyle,
      swapSides: state.swapSides,
      burstDelayMs: state.burstDelayMs,
      filterId: state.filterId,
      filterStrength: state.filterStrength,
      exposure: state.exposure
    });
  }

  function clearP2PJoinTimeout() {
    if (state.p2p.joinTimeoutId) {
      clearTimeout(state.p2p.joinTimeoutId);
      state.p2p.joinTimeoutId = null;
    }
  }

  function onPeerLinkEstablished(method, roomCode) {
    clearP2PJoinTimeout();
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

    // Measure RTT immediately for synchronized shutter timing
    sendPeerMessage({ type: 'ping', t: Date.now() });

    sendPeerMessage({
      type: 'hello',
      layout: state.layout,
      splitStyle: state.splitStyle,
      swapSides: state.swapSides,
      burstDelayMs: state.burstDelayMs,
      filterId: state.filterId,
      filterStrength: state.filterStrength,
      exposure: state.exposure,
      mirror: Boolean(state.mirror),
      zoom: state.nativeZoomCaps ? 1 : Number(Math.max(1, state.cameraZoom).toFixed(2))
    });
  }

  async function sendChunkedPeerMessage(payload) {
    if (!state.p2p.connected) return false;
    const raw = JSON.stringify(payload);
    if (raw.length <= CHUNK_SIZE) {
      return sendPeerMessage(payload);
    }
    const msgId = uid();
    const totalChunks = Math.ceil(raw.length / CHUNK_SIZE);
    sendPeerMessage({ type: 'msg_start', msgId, totalChunks });
    for (let i = 0; i < totalChunks; i++) {
      if (!state.p2p.connected) return false;
      if (i % 4 === 0) await waitForDataChannelDrain();
      sendPeerMessage({
        type: 'msg_chunk',
        msgId,
        index: i,
        data: raw.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE)
      });
    }
    sendPeerMessage({ type: 'msg_end', msgId });
    return true;
  }

  function buildFullStyleSyncPayload() {
    return {
      type: 'sync_style',
      layout: state.layout,
      splitStyle: state.splitStyle,
      swapSides: state.swapSides,
      partnerBalance: state.partnerBalance,
      frameColorId: state.frameColorId,
      customPaperHex: state.customPaperHex,
      framePatternId: state.framePatternId,
      cornerStyle: state.cornerStyle,
      caption: state.caption,
      captionFont: state.captionFont,
      filterId: state.filterId,
      filterStrength: state.filterStrength,
      exposure: state.exposure,
      contrast: state.contrast,
      warmth: state.warmth,
      saturation: state.saturation,
      fade: state.fade,
      showDateStamp: state.showDateStamp,
      customDateText: state.customDateText,
      dateFormat: state.dateFormat,
      datePlacement: state.datePlacement,
      showGrain: state.showGrain,
      showVignette: state.showVignette,
      showLightLeaks: state.showLightLeaks,
      showHallmark: state.showHallmark,
      slotAdjusts: state.slots.map((s) => (s && s.adjust ? { ...s.adjust } : null)),
      stickers: state.stickers.map((s) => ({
        packId: s.packId,
        customText: s.customText || null,
        textMode: s.textMode || 'stamp',
        stampFont: s.stampFont || 'typewriter',
        stampStyle: s.stampStyle || 'classic',
        imageDataUrl: s.imageDataUrl || null,
        flipped: Boolean(s.flipped),
        w: s.w,
        h: s.h,
        nx: s.nx,
        ny: s.ny,
        scale: s.scale,
        rotation: s.rotation
      })),
      doodles: state.doodles.map((d) => ({
        tool: d.tool || 'pen',
        color: d.color,
        sizeNorm: d.sizeNorm,
        pts: d.points.map((p) => [p.nx, p.ny])
      }))
    };
  }

  function sendFullStyleSyncToPartner(notify = true) {
    if (!state.p2p.connected) return;
    sendChunkedPeerMessage(buildFullStyleSyncPayload());
    if (notify) showToast('synced style, stickers & doodles to partner');
  }

  function getActiveDataChannel() {
    if (state.p2p.method === 'peerjs' && state.p2p.dataConn && state.p2p.dataConn.open) {
      return state.p2p.dataConn.dataChannel || null;
    }
    if (state.p2p.method === 'manual' && state.p2p.manualDc && state.p2p.manualDc.readyState === 'open') {
      return state.p2p.manualDc;
    }
    return null;
  }

  function sendPeerMessage(payload) {
    if (!state.p2p.connected) return false;
    try {
      if (state.p2p.method === 'peerjs' && state.p2p.dataConn && state.p2p.dataConn.open) {
        state.p2p.dataConn.send(payload);
        return true;
      } else if (state.p2p.method === 'manual' && state.p2p.manualDc && state.p2p.manualDc.readyState === 'open') {
        state.p2p.manualDc.send(JSON.stringify(payload));
        return true;
      }
    } catch (_) {
      // Ignore transient send error
    }
    return false;
  }

  async function waitForDataChannelDrain() {
    const dc = getActiveDataChannel();
    if (!dc || typeof dc.bufferedAmount !== 'number') return;
    let waited = 0;
    while (dc.bufferedAmount > 192000 && waited < 4000 && state.p2p.connected) {
      await sleep(25);
      waited += 25;
    }
  }

  function enqueueFrameSend(slotIndex, canvas, shotKey = uid(), isUpload = false, isRetry = false) {
    if (!state.p2p.connected || !canvas) return;
    state.p2p.sendQueue.push({ slotIndex, canvas, shotKey, isUpload, isRetry });
    if (!state.p2p.sendingFrame) {
      drainFrameSendQueue();
    }
  }

  async function drainFrameSendQueue() {
    if (state.p2p.sendingFrame) return;
    state.p2p.sendingFrame = true;
    state.p2p.inFlightTransfers++;
    updateHdSyncUI();

    try {
      while (state.p2p.sendQueue.length > 0 && state.p2p.connected) {
        const job = state.p2p.sendQueue.shift();
        await transmitFrameJob(job);
      }
    } finally {
      state.p2p.sendingFrame = false;
      state.p2p.inFlightTransfers = Math.max(0, state.p2p.inFlightTransfers - 1);
      updateHdSyncUI();
    }
  }

  async function transmitFrameJob({ slotIndex, canvas, shotKey, isUpload, isRetry }) {
    if (!state.p2p.connected || !canvas) return;

    // High-definition 1440px JPEG 0.92 transfer so partner receives crisp print-quality frames
    const maxSide = 1440;
    const scale = Math.min(1, maxSide / Math.max(canvas.width, canvas.height));
    const tmp = document.createElement('canvas');
    tmp.width = Math.max(1, Math.round(canvas.width * scale));
    tmp.height = Math.max(1, Math.round(canvas.height * scale));
    const tctx = tmp.getContext('2d');
    tctx.imageSmoothingEnabled = true;
    tctx.imageSmoothingQuality = 'high';
    tctx.drawImage(canvas, 0, 0, tmp.width, tmp.height);

    const dataUrl = tmp.toDataURL('image/jpeg', 0.92);
    const transferId = uid();
    const totalChunks = Math.ceil(dataUrl.length / CHUNK_SIZE);

    sendPeerMessage({
      type: 'frame_start',
      transferId,
      slotIndex,
      shotKey,
      isUpload: Boolean(isUpload),
      isRetry: Boolean(isRetry),
      totalChunks
    });

    for (let i = 0; i < totalChunks; i++) {
      if (!state.p2p.connected) return;
      if (i % 4 === 0) await waitForDataChannelDrain();
      sendPeerMessage({
        type: 'frame_chunk',
        transferId,
        index: i,
        data: dataUrl.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE)
      });
    }
    sendPeerMessage({ type: 'frame_end', transferId });
  }

  async function waitForPendingRemoteFrames(slotIndices, timeoutMs = 4500) {
    if (!state.p2p.connected || !slotIndices.length) return;
    const deadline = performance.now() + timeoutMs;
    if (dom.hdSyncBadge) dom.hdSyncBadge.classList.remove('is-hidden');

    while (performance.now() < deadline && !state.captureAbort && state.p2p.connected) {
      const allHD = slotIndices.every((idx) => {
        const s = state.slots[idx];
        return !s || s.mode !== 'together' || s.remoteIsHD;
      });
      if (allHD) break;
      await sleep(60);
    }

    updateHdSyncUI();
  }

  function resyncAllFrames(requestPartnerToo = true) {
    if (!state.p2p.connected) return;
    let pushed = 0;
    state.slots.forEach((slot, idx) => {
      if (slot && slot.local) {
        enqueueFrameSend(idx, slot.local, slot.shotKey || uid(), true);
        pushed++;
      }
    });
    if (requestPartnerToo) {
      sendPeerMessage({ type: 'request_all_frames' });
      showToast(pushed ? 'syncing hd frames with partner…' : 'requesting partner frames…');
    }
  }

  async function handlePeerMessage(msg) {
    if (!msg || typeof msg !== 'object') return;

    switch (msg.type) {
      case 'ping':
        sendPeerMessage({ type: 'pong', t: msg.t });
        break;

      case 'pong':
        if (typeof msg.t === 'number') {
          const rtt = Math.max(20, Math.min(1200, Date.now() - msg.t));
          state.p2p.rttMs = Math.round(state.p2p.rttMs * 0.4 + rtt * 0.6);
        }
        break;

      case 'hello':
        if (typeof msg.mirror === 'boolean') state.p2p.remoteMirror = msg.mirror;
        if (typeof msg.zoom === 'number') state.p2p.remoteZoom = Math.max(1, Math.min(3, msg.zoom));
        applyRemoteVideoTransform();
        // Guest aligns to Host's booth settings immediately on join
        if (!state.p2p.isHost) {
          if (msg.layout && LAYOUTS[msg.layout]) setLayout(msg.layout, false);
          if (msg.splitStyle) setSplitStyle(msg.splitStyle, false);
          if (typeof msg.swapSides === 'boolean') {
            state.swapSides = msg.swapSides;
            updateTogetherViewOrder();
          }
          if (typeof msg.burstDelayMs === 'number') {
            state.burstDelayMs = msg.burstDelayMs;
            updateBurstPaceUI();
          }
          if (msg.filterId) setFilter(msg.filterId, false);
          if (typeof msg.filterStrength === 'number') state.filterStrength = msg.filterStrength;
          if (typeof msg.exposure === 'number') setExposure(msg.exposure, false);
          invalidateCanvasCache();
          renderFilmTray();
          renderStudioCanvas();
        }
        break;

      case 'peer_cam_state':
        if (typeof msg.mirror === 'boolean') state.p2p.remoteMirror = msg.mirror;
        if (typeof msg.zoom === 'number') state.p2p.remoteZoom = Math.max(1, Math.min(3, msg.zoom));
        applyRemoteVideoTransform();
        break;

      case 'mic_state':
        state.p2p.remoteMicEnabled = Boolean(msg.enabled);
        if (state.p2p.remoteMicEnabled) {
          tryPlayRemoteVoice(true);
          showToast('partner voice mic is live');
        } else if (dom.audioUnlockBtn) {
          dom.audioUnlockBtn.classList.add('is-hidden');
        }
        break;

      case 'msg_start':
        state.p2p.incomingMessages.set(msg.msgId, {
          totalChunks: msg.totalChunks,
          receivedCount: 0,
          chunks: new Array(msg.totalChunks)
        });
        break;

      case 'msg_chunk': {
        const mRec = state.p2p.incomingMessages.get(msg.msgId);
        if (mRec && msg.index >= 0 && msg.index < mRec.totalChunks) {
          if (mRec.chunks[msg.index] === undefined) mRec.receivedCount++;
          mRec.chunks[msg.index] = msg.data;
        }
        break;
      }

      case 'msg_end': {
        const mRec = state.p2p.incomingMessages.get(msg.msgId);
        state.p2p.incomingMessages.delete(msg.msgId);
        if (mRec && mRec.receivedCount === mRec.totalChunks) {
          try {
            const parsed = JSON.parse(mRec.chunks.join(''));
            handlePeerMessage(parsed);
          } catch (_) {}
        }
        break;
      }

      case 'sync_booth':
        if (msg.layout && LAYOUTS[msg.layout] && msg.layout !== state.layout) {
          setLayout(msg.layout, false);
        }
        if (msg.splitStyle && msg.splitStyle !== state.splitStyle) {
          setSplitStyle(msg.splitStyle, false);
        }
        if (typeof msg.swapSides === 'boolean' && msg.swapSides !== state.swapSides) {
          state.swapSides = msg.swapSides;
          updateTogetherViewOrder();
          invalidateCanvasCache();
          renderFilmTray();
          renderStudioCanvas();
        }
        if (typeof msg.burstDelayMs === 'number') {
          state.burstDelayMs = msg.burstDelayMs;
          updateBurstPaceUI();
        }
        if (msg.filterId && msg.filterId !== state.filterId) {
          setFilter(msg.filterId, false);
        }
        if (typeof msg.filterStrength === 'number' && msg.filterStrength !== state.filterStrength) {
          state.filterStrength = msg.filterStrength;
          invalidateCanvasCache();
          syncStudioControlsUI();
          renderStudioCanvas();
        }
        if (typeof msg.exposure === 'number' && msg.exposure !== state.exposure) {
          setExposure(msg.exposure, false);
        }
        break;

      case 'capture_trigger':
        if (msg.layout && LAYOUTS[msg.layout]) setLayout(msg.layout, false);
        if (msg.splitStyle) setSplitStyle(msg.splitStyle, false);
        if (typeof msg.swapSides === 'boolean') {
          state.swapSides = msg.swapSides;
          updateTogetherViewOrder();
        }
        if (msg.filterId) setFilter(msg.filterId, false);
        if (typeof msg.filterStrength === 'number') state.filterStrength = msg.filterStrength;
        if (typeof msg.exposure === 'number') setExposure(msg.exposure, false);
        if (state.view === 'studio') switchView('booth');

        executeCaptureSequence({
          fromRemote: true,
          sessionId: msg.sessionId || null,
          targetSlots: Array.isArray(msg.targetSlots) ? msg.targetSlots : null,
          clearFirst: typeof msg.clearFirst === 'boolean' ? msg.clearFirst : null,
          timerMode: msg.timerMode || state.timerMode,
          burstDelayMs: typeof msg.burstDelayMs === 'number' ? msg.burstDelayMs : state.burstDelayMs,
          retakeSlot: msg.retakeSlot !== undefined ? msg.retakeSlot : null,
          returnToStudioOverride: typeof msg.returnToStudio === 'boolean' ? msg.returnToStudio : null,
          poses: Array.isArray(msg.poses) ? msg.poses : null,
          startDelayMs: typeof msg.startDelayMs === 'number' ? msg.startDelayMs : 0
        });
        break;

      case 'capture_abort':
        if (state.isCapturing) {
          abortCapture(false);
          showToast('partner stopped capture');
        }
        break;

      case 'clear_roll':
        if (state.isCapturing) abortCapture(false);
        state.slots = [null, null, null, null];
        state.p2p.pendingRemoteFrames.clear();
        clearStripDecorations({ resetTab: true, resetView: true });
        clearRetakeMode();
        clearSwapMode();
        closeSlotActionBar();
        markStripChanged();
        invalidateCanvasCache();
        renderFilmTray();
        if (state.view === 'studio') switchView('booth');
        showToast('partner cleared the film roll');
        break;

      case 'slot_delete':
        if (typeof msg.slotIndex === 'number' && state.slots[msg.slotIndex]) {
          deleteSlot(msg.slotIndex, false);
        }
        break;

      case 'slot_swap':
        if (typeof msg.a === 'number' && typeof msg.b === 'number') {
          swapSlots(msg.a, msg.b, false);
        }
        break;

      case 'request_frame':
        if (typeof msg.slotIndex === 'number' && state.slots[msg.slotIndex] && state.slots[msg.slotIndex].local) {
          enqueueFrameSend(msg.slotIndex, state.slots[msg.slotIndex].local, msg.shotKey || state.slots[msg.slotIndex].shotKey, true, true);
        }
        break;

      case 'request_all_frames':
        resyncAllFrames(false);
        break;

      case 'frame_start':
        state.p2p.incomingFrames.set(msg.transferId, {
          slotIndex: msg.slotIndex,
          shotKey: msg.shotKey || null,
          isUpload: Boolean(msg.isUpload),
          isRetry: Boolean(msg.isRetry),
          totalChunks: msg.totalChunks,
          receivedCount: 0,
          chunks: new Array(msg.totalChunks)
        });
        updateHdSyncUI();
        break;

      case 'frame_chunk': {
        const rec = state.p2p.incomingFrames.get(msg.transferId);
        if (rec && msg.index >= 0 && msg.index < rec.totalChunks) {
          if (rec.chunks[msg.index] === undefined) rec.receivedCount++;
          rec.chunks[msg.index] = msg.data;
        }
        break;
      }

      case 'frame_end': {
        const rec = state.p2p.incomingFrames.get(msg.transferId);
        state.p2p.incomingFrames.delete(msg.transferId);
        updateHdSyncUI();
        if (!rec) break;

        if (rec.receivedCount < rec.totalChunks) {
          // Request clean retransmission once if any chunk went missing
          if (!rec.isRetry) {
            sendPeerMessage({ type: 'request_frame', slotIndex: rec.slotIndex, shotKey: rec.shotKey });
          }
          break;
        }

        const fullUrl = rec.chunks.join('');
        try {
          const crispRemote = await loadDataUrlToCanvas(fullUrl);
          const idx = rec.slotIndex;
          const existing = state.slots[idx];

          // If local capture for this exact shot hasn't snapped yet, buffer HD frame without firing webcam early!
          if (!rec.isUpload && rec.shotKey && (!existing || existing.shotKey !== rec.shotKey)) {
            if (state.isCapturing) {
              state.p2p.pendingRemoteFrames.set(rec.shotKey, crispRemote);
              break;
            }
          }

          if (existing) {
            state.slots[idx] = {
              ...existing,
              id: uid(),
              shotKey: rec.shotKey || existing.shotKey,
              remote: crispRemote,
              remoteIsHD: true,
              mode: 'together',
              hostIsLocal: state.p2p.isHost
            };
          } else {
            // Partner uploaded or synced into a slot we don't have yet — mark local as placeholder so our upload/shoot pairs into this slot!
            state.slots[idx] = {
              id: uid(),
              shotKey: rec.shotKey || uid(),
              local: makeFallbackCanvas('YOU'),
              remote: crispRemote,
              remoteIsHD: true,
              localIsPlaceholder: true,
              mode: 'together',
              hostIsLocal: state.p2p.isHost,
              adjust: { panX: 0, panY: 0, zoom: 1, rotation: 0, flipX: false }
            };
          }

          markStripChanged();
          invalidateCanvasCache();
          renderFilmTray();
          renderStudioCanvas();
        } catch (_) {
          // Request retry once if decode failed
          if (!rec.isRetry) {
            sendPeerMessage({ type: 'request_frame', slotIndex: rec.slotIndex, shotKey: rec.shotKey });
          }
        }
        break;
      }

      case 'sync_style': {
        state.suppressPersist = true;
        try {
          if (msg.layout && LAYOUTS[msg.layout]) setLayout(msg.layout, false);
          if (msg.splitStyle) setSplitStyle(msg.splitStyle, false);
          if (typeof msg.swapSides === 'boolean') {
            state.swapSides = msg.swapSides;
            updateTogetherViewOrder();
          }
          if (typeof msg.partnerBalance === 'number') state.partnerBalance = msg.partnerBalance;
          if (msg.frameColorId) state.frameColorId = msg.frameColorId;
          if (msg.customPaperHex) state.customPaperHex = msg.customPaperHex;
          if (msg.framePatternId) state.framePatternId = msg.framePatternId;
          if (msg.cornerStyle) state.cornerStyle = msg.cornerStyle;
          if (typeof msg.caption === 'string') {
            state.caption = msg.caption;
            if (dom.liveStripCaption) dom.liveStripCaption.textContent = (state.caption || "snapmatic '26").toLowerCase();
          }
          if (msg.captionFont) state.captionFont = msg.captionFont;
          if (msg.filterId) setFilter(msg.filterId, false);
          if (typeof msg.filterStrength === 'number') state.filterStrength = msg.filterStrength;
          if (typeof msg.exposure === 'number') setExposure(msg.exposure, false);
          if (typeof msg.contrast === 'number') state.contrast = msg.contrast;
          if (typeof msg.warmth === 'number') state.warmth = msg.warmth;
          if (typeof msg.saturation === 'number') state.saturation = msg.saturation;
          if (typeof msg.fade === 'number') state.fade = msg.fade;
          if (typeof msg.showDateStamp === 'boolean') state.showDateStamp = msg.showDateStamp;
          if (typeof msg.customDateText === 'string') state.customDateText = msg.customDateText;
          if (msg.dateFormat) state.dateFormat = msg.dateFormat;
          if (msg.datePlacement) state.datePlacement = msg.datePlacement;
          if (typeof msg.showGrain === 'boolean') state.showGrain = msg.showGrain;
          if (typeof msg.showVignette === 'boolean') state.showVignette = msg.showVignette;
          if (typeof msg.showLightLeaks === 'boolean') state.showLightLeaks = msg.showLightLeaks;
          if (typeof msg.showHallmark === 'boolean') state.showHallmark = msg.showHallmark;

          if (Array.isArray(msg.slotAdjusts)) {
            msg.slotAdjusts.forEach((adj, idx) => {
              if (adj && state.slots[idx]) {
                state.slots[idx].adjust = { ...adj };
              }
            });
          }

          if (Array.isArray(msg.stickers)) {
            state.stickers = msg.stickers.map((s) => {
              if (s.imageDataUrl) ensureStickerImageLoaded(s.imageDataUrl);
              return {
                id: uid(),
                packId: s.packId,
                customText: s.customText || null,
                textMode: s.textMode || 'stamp',
                stampFont: s.stampFont || 'typewriter',
                stampStyle: s.stampStyle || 'classic',
                imageDataUrl: s.imageDataUrl || null,
                flipped: Boolean(s.flipped),
                w: s.w || 100,
                h: s.h || 100,
                nx: typeof s.nx === 'number' ? s.nx : 0.5,
                ny: typeof s.ny === 'number' ? s.ny : 0.5,
                scale: s.scale || 1,
                rotation: s.rotation || 0
              };
            });
            state.selectedStickerId = null;
          }
          if (Array.isArray(msg.doodles)) {
            state.doodles = msg.doodles.map((d) => ({
              tool: d.tool || 'pen',
              color: d.color || '#F6EA28',
              sizeNorm: typeof d.sizeNorm === 'number' ? d.sizeNorm : 0.015,
              points: (d.pts || []).map(([nx, ny]) => ({ nx, ny }))
            }));
            state.doodleRedoStack = [];
            invalidateDoodleCache();
            updateDoodleHistoryButtons();
          }
        } finally {
          state.suppressPersist = false;
        }

        state.stripRevision++;
        scheduleSessionSave();
        invalidateCanvasCache();
        syncLivePaperStripTheme();
        syncStudioControlsUI();
        renderStudioCanvas();
        if (!state.p2p.liveStyleSync) {
          showToast('synced frame, stickers & doodles from partner');
        }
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
    clearP2PJoinTimeout();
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
    if (state.p2p.manualSilentCtx) {
      try { state.p2p.manualSilentCtx.close(); } catch (_) {}
    }

    state.p2p.connected = false;
    state.p2p.method = null;
    state.p2p.roomCode = null;
    state.p2p.isHost = false;
    state.p2p.partnerPeerId = null;
    state.p2p.remoteMirror = false;
    state.p2p.remoteZoom = 1;
    state.p2p.remoteMicEnabled = false;
    state.p2p.peer = null;
    state.p2p.dataConn = null;
    state.p2p.mediaCall = null;
    state.p2p.voiceCall = null;
    state.p2p.manualPc = null;
    state.p2p.manualDc = null;
    state.p2p.manualSilentTrack = null;
    state.p2p.manualSilentCtx = null;
    state.p2p.incomingFrames.clear();
    state.p2p.incomingMessages.clear();
    state.p2p.pendingRemoteFrames.clear();
    state.p2p.sendQueue = [];
    state.p2p.sendingFrame = false;
    state.p2p.inFlightTransfers = 0;

    if (dom.remoteVideo) {
      dom.remoteVideo.srcObject = null;
      dom.remoteVideo.style.transform = '';
    }
    state.remoteStream = null;
    updateHdSyncUI();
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
    dom.hostRoomCodeDisplay.textContent = '------';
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
      if (state.p2p.connected && state.p2p.dataConn === conn) {
        disconnectPeer(false, true);
        showToast('partner disconnected — tap reconnect');
      }
    });
    conn.on('error', () => {
      dom.joinStatusMsg.textContent = 'connection interrupted — try reconnect or manual mode';
    });
  }

  function wirePeerJsMediaCall(call) {
    if (state.p2p.mediaCall && state.p2p.mediaCall !== call) {
      try { state.p2p.mediaCall.close(); } catch (_) {}
    }
    state.p2p.mediaCall = call;
    call.on('stream', (remoteStream) => {
      attachRemoteStream(remoteStream);
    });
    call.on('close', () => {
      if (state.p2p.mediaCall === call) {
        dom.remoteVideo.srcObject = null;
        if (!state.p2p.connected) {
          dom.waitingFriendOverlay.classList.remove('is-hidden');
        }
      }
    });
  }

  function handleIncomingPeerJsCall(call) {
    if (call.metadata && call.metadata.kind === 'voice') {
      if (state.p2p.voiceCall && state.p2p.voiceCall !== call) {
        try { state.p2p.voiceCall.close(); } catch (_) {}
      }
      call.answer(state.micStream || undefined);
      state.p2p.voiceCall = call;
      call.on('stream', (remoteAudio) => {
        if (dom.remoteVoiceAudio) {
          dom.remoteVoiceAudio.srcObject = remoteAudio;
          tryPlayRemoteVoice();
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
      config: { iceServers: getActiveIceServers() }
    });
    state.p2p.peer = peer;

    peer.on('open', () => {
      dom.hostWaitingStatus.textContent = 'ready — scan qr or share link with friend';
      renderRoomQrCode(getInviteLinkUrl());
      updateTogetherBadges();
    });

    peer.on('connection', (conn) => {
      // Reject extra participants if room already has an active 2P partner
      if (state.p2p.connected && state.p2p.dataConn && state.p2p.dataConn.open) {
        conn.on('open', () => conn.close());
        return;
      }
      wirePeerJsDataConn(conn, code);
    });

    peer.on('call', handleIncomingPeerJsCall);

    peer.on('error', (err) => {
      if (err && err.type === 'unavailable-id' && reuseCode) {
        dom.hostWaitingStatus.textContent = 'previous code still held by broker — generating fresh room…';
        setTimeout(() => {
          if (!state.p2p.connected) hostInstantRoom(null);
        }, 400);
        return;
      }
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

    clearP2PJoinTimeout();
    state.p2p.joinTimeoutId = setTimeout(() => {
      if (!state.p2p.connected) {
        dom.joinStatusMsg.textContent = 'timed out (strict nat / firewall?) — add a turn server below or use zero-server manual';
      }
    }, 12000);

    const peer = new window.Peer({
      config: { iceServers: getActiveIceServers() }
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
      clearP2PJoinTimeout();
      dom.joinStatusMsg.textContent =
        err && err.type === 'peer-unavailable'
          ? `room ${code} not found — check code or ask host to stay open`
          : 'p2p connection failed — add turn server or try zero-server manual';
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
  function waitForIceComplete(pc, timeoutMs = 4500) {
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
    const bytes = new TextEncoder().encode(json);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function decodeSdp(encoded) {
    const bin = atob(encoded.trim());
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const json = new TextDecoder().decode(bytes);
    const obj = JSON.parse(json);
    if (!obj.t || !obj.s) throw new Error('Invalid code');
    return { type: obj.t, sdp: obj.s };
  }

  function createManualPeerConnection() {
    const pc = new RTCPeerConnection({ iceServers: getActiveIceServers() });
    const stream = getOutgoingStream();
    if (stream) {
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    }
    const silentTrack = createSilentAudioTrack();
    if (silentTrack) {
      pc.addTrack(silentTrack, new MediaStream([silentTrack]));
    }
    pc.ontrack = (ev) => {
      if (ev.track && ev.track.kind === 'audio' && dom.remoteVoiceAudio) {
        const audioStream = (ev.streams && ev.streams[0]) || new MediaStream([ev.track]);
        dom.remoteVoiceAudio.srcObject = audioStream;
        // Only surface "hear" autoplay-unlock button if partner actually enabled their mic
        tryPlayRemoteVoice(state.p2p.remoteMicEnabled);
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
        disconnectPeer(false, false);
        showToast('partner disconnected');
      }
    };
  }

  async function startManualHost() {
    disconnectPeer(false, false);
    state.p2p.isHost = true;
    dom.manualStatusMsg.textContent = 'generating zero-server invite code…';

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
      dom.manualStatusMsg.textContent = 'invite code ready — send to friend, then paste their reply below';
    } catch (_) {
      dom.manualStatusMsg.textContent = 'could not create manual invite code';
    }
  }

  async function applyManualAnswer() {
    const raw = dom.manualAnswerInput.value.trim();
    if (!raw || !state.p2p.manualPc) {
      dom.manualStatusMsg.textContent = 'generate an invite code first, then paste the reply code';
      return;
    }
    try {
      const desc = decodeSdp(raw);
      await state.p2p.manualPc.setRemoteDescription(desc);
      dom.manualStatusMsg.textContent = 'establishing direct encrypted p2p link…';
    } catch (_) {
      dom.manualStatusMsg.textContent = 'invalid reply code — make sure the entire text was copied';
    }
  }

  async function createManualAnswer() {
    const raw = dom.manualGuestOfferInput.value.trim();
    if (!raw) {
      dom.manualStatusMsg.textContent = 'paste the host invite code first';
      return;
    }
    disconnectPeer(false, false);
    state.p2p.isHost = false;
    dom.manualStatusMsg.textContent = 'creating zero-server reply code…';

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
      dom.manualStatusMsg.textContent = 'send this reply code back to host to finish connecting';
    } catch (_) {
      dom.manualStatusMsg.textContent = 'invalid invite code — make sure the whole text was copied';
    }
  }

  /* ==================== DOCK POPOVERS & STATE SYNC ==================== */
  function closeAllPopovers() {
    document.querySelectorAll('.dock-popover').forEach((p) => p.classList.add('is-hidden'));
    document.querySelectorAll('[data-popover-trigger]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
    if (dom.popoverBackdrop) dom.popoverBackdrop.classList.add('is-hidden');
  }

  function togglePopover(popoverId, triggerBtn) {
    const target = document.getElementById(popoverId);
    if (!target) return;
    const wasOpen = !target.classList.contains('is-hidden');
    closeAllPopovers();
    if (!wasOpen) {
      target.classList.remove('is-hidden');
      if (triggerBtn) triggerBtn.setAttribute('aria-expanded', 'true');
      if (dom.popoverBackdrop && target.closest('.control-dock')) {
        dom.popoverBackdrop.classList.remove('is-hidden');
      }
    }
  }

  function updateBurstPaceUI() {
    if (dom.burstPaceValue) {
      dom.burstPaceValue.textContent = `${(state.burstDelayMs / 1000).toFixed(1)}s`;
    }
  }

  function remapDecorationsForLayoutChange(oldLayoutId, newLayoutId) {
    const oldCfg = LAYOUTS[oldLayoutId];
    const newCfg = LAYOUTS[newLayoutId];
    if (!oldCfg || !newCfg || oldLayoutId === newLayoutId) return;

    const scale = Math.min(newCfg.width / oldCfg.width, newCfg.height / oldCfg.height);
    const oldCx = oldCfg.width / 2;
    const oldCy = oldCfg.height / 2;
    const newCx = newCfg.width / 2;
    const newCy = newCfg.height / 2;

    const mapPt = (nx, ny) => {
      const px = (nx * oldCfg.width - oldCx) * scale + newCx;
      const py = (ny * oldCfg.height - oldCy) * scale + newCy;
      return {
        nx: Math.max(0.02, Math.min(0.98, px / newCfg.width)),
        ny: Math.max(0.02, Math.min(0.98, py / newCfg.height))
      };
    };

    state.stickers.forEach((st) => {
      const m = mapPt(st.nx, st.ny);
      st.nx = m.nx;
      st.ny = m.ny;
    });
    state.doodles.forEach((stroke) => {
      if (stroke.sizeNorm) {
        stroke.sizeNorm = (stroke.sizeNorm * oldCfg.width * scale) / newCfg.width;
      }
      stroke.points = stroke.points.map((p) => mapPt(p.nx, p.ny));
    });
    if (state.doodles.length) invalidateDoodleCache();
  }

  function setLayout(nextLayout, broadcast = true) {
    if (!LAYOUTS[nextLayout]) return;
    const prevLayout = state.layout;
    const changed = prevLayout !== nextLayout;
    if (changed && !state.suppressPersist && (state.stickers.length > 0 || state.doodles.length > 0)) {
      remapDecorationsForLayoutChange(prevLayout, nextLayout);
    }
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
      broadcastBoothSettings();
    }

    if (changed && state.view === 'studio') {
      resetStudioViewport(true);
      renderFrameAdjustUI();
    }

    updateTogetherViewOrder();
    markStripChanged();
    invalidateCanvasCache();
    renderFilmTray();
    renderStudioCanvas();
    updateCropGuides();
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

  function updateExposureResetButtons() {
    const isDefault = state.exposure === 0;
    if (dom.boothExposureResetBtn) dom.boothExposureResetBtn.classList.toggle('is-hidden', isDefault);
    if (dom.studioExposureResetBtn) dom.studioExposureResetBtn.classList.toggle('is-hidden', isDefault);
  }

  function updateFilterStrengthResetButton() {
    if (dom.filterStrengthResetBtn) {
      dom.filterStrengthResetBtn.classList.toggle('is-hidden', state.filterStrength === 100);
    }
  }

  function setExposure(val, broadcast = true) {
    state.exposure = Math.max(-35, Math.min(45, Number(val) || 0));
    const display = state.exposure > 0 ? `+${state.exposure}` : String(state.exposure);
    if (dom.boothExposureSlider) dom.boothExposureSlider.value = String(state.exposure);
    if (dom.boothExposureValue) dom.boothExposureValue.textContent = display;
    if (dom.studioExposureSlider) dom.studioExposureSlider.value = String(state.exposure);
    if (dom.studioExposureValue) dom.studioExposureValue.textContent = display;
    updateExposureResetButtons();

    applyLiveVideoFilterCss();
    markStripChanged();
    invalidateCanvasCache();
    renderStudioCanvas();

    if (broadcast && state.p2p.connected) {
      clearTimeout(state.boothSyncTimer);
      state.boothSyncTimer = setTimeout(() => broadcastBoothSettings(), 120);
    }
  }

  function setFilter(filterId, broadcast = true) {
    state.filterId = filterId;
    const f = getFilterConfig(filterId);

    applyLiveVideoFilterCss();
    if (dom.activeFilterLabel) {
      dom.activeFilterLabel.textContent = f.name.toLowerCase();
    }

    document.querySelectorAll('[data-filter-id]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.filterId === filterId);
    });

    markStripChanged();
    invalidateCanvasCache();
    renderStudioCanvas();

    if (broadcast && state.p2p.connected) {
      broadcastBoothSettings();
    }
  }

  function setFilterStrength(val, broadcast = true) {
    state.filterStrength = Math.max(0, Math.min(100, Number(val) || 0));
    if (dom.filterStrengthSlider) dom.filterStrengthSlider.value = String(state.filterStrength);
    if (dom.filterStrengthValue) dom.filterStrengthValue.textContent = `${state.filterStrength}%`;
    updateFilterStrengthResetButton();
    applyLiveVideoFilterCss();
    markStripChanged();
    invalidateCanvasCache();
    renderStudioCanvas();

    if (broadcast && state.p2p.connected) {
      clearTimeout(state.boothSyncTimer);
      state.boothSyncTimer = setTimeout(() => broadcastBoothSettings(), 120);
    }
  }

  function updateMirrorUI() {
    dom.localVideo.classList.toggle('is-mirrored', state.mirror);
    dom.mirrorToggleBtn.classList.toggle('is-active', state.mirror);
    applyCameraZoomTransform();
    broadcastCamStateToPeer();
  }

  function updateFlashUI() {
    if (dom.flashToggle) dom.flashToggle.checked = state.flashEnabled;
    if (dom.flashState) dom.flashState.textContent = state.flashEnabled ? 'on' : 'off';
  }

  function updateTimerUI() {
    if (dom.timerSelector) {
      dom.timerSelector.querySelectorAll('[data-timer]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.timer === state.timerMode);
      });
    }
    if (dom.activeTimerLabel) {
      dom.activeTimerLabel.textContent =
        state.timerMode === 'auto3' ? '3s auto'
          : state.timerMode === 'auto5' ? '5s auto'
            : state.timerMode === 'single3' ? '3s single'
              : 'instant';
    }
    updateShutterCopy();
    updatePoseCueUI();
  }

  function updateToneSlidersUI() {
    const fmt = (v) => (v > 0 ? `+${v}` : String(v));
    if (dom.contrastSlider) dom.contrastSlider.value = String(state.contrast);
    if (dom.contrastValue) dom.contrastValue.textContent = fmt(state.contrast);
    if (dom.warmthSlider) dom.warmthSlider.value = String(state.warmth);
    if (dom.warmthValue) dom.warmthValue.textContent = fmt(state.warmth);
    if (dom.saturationSlider) dom.saturationSlider.value = String(state.saturation);
    if (dom.saturationValue) dom.saturationValue.textContent = fmt(state.saturation);
    if (dom.fadeSlider) dom.fadeSlider.value = String(state.fade);
    if (dom.fadeValue) dom.fadeValue.textContent = String(state.fade);
    const hasTone = state.contrast !== 0 || state.warmth !== 0 || state.saturation !== 0 || state.fade !== 0;
    if (dom.resetToneBtn) dom.resetToneBtn.classList.toggle('is-hidden', !hasTone);
  }

  function renderFrameAdjustUI() {
    if (!dom.frameAdjustSelector || !dom.frameAdjustControls) return;
    const cfg = getLayoutConfig();
    if (state.adjustSlotIndex >= cfg.count || (state.adjustSlotIndex >= 0 && !state.slots[state.adjustSlotIndex])) {
      state.adjustSlotIndex = -1;
    }

    dom.frameAdjustSelector.innerHTML = '';
    const offBtn = document.createElement('button');
    offBtn.type = 'button';
    offBtn.className = 'seg-btn' + (state.adjustSlotIndex === -1 ? ' is-active' : '');
    offBtn.textContent = 'off';
    offBtn.addEventListener('click', () => {
      state.adjustSlotIndex = -1;
      renderFrameAdjustUI();
    });
    dom.frameAdjustSelector.appendChild(offBtn);

    for (let i = 0; i < cfg.count; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn' + (state.adjustSlotIndex === i ? ' is-active' : '');
      btn.textContent = `#${i + 1}`;
      btn.disabled = !state.slots[i];
      btn.addEventListener('click', () => {
        state.adjustSlotIndex = i;
        renderFrameAdjustUI();
      });
      dom.frameAdjustSelector.appendChild(btn);
    }

    const activeSlot = state.adjustSlotIndex >= 0 ? state.slots[state.adjustSlotIndex] : null;
    dom.frameAdjustControls.classList.toggle('is-hidden', !activeSlot);
    if (dom.frameAdjustResetBtn) dom.frameAdjustResetBtn.classList.toggle('is-hidden', !activeSlot);

    if (activeSlot) {
      if (!activeSlot.adjust) activeSlot.adjust = { panX: 0, panY: 0, zoom: 1, rotation: 0, flipX: false };
      const a = activeSlot.adjust;
      if (dom.slotZoomSlider) dom.slotZoomSlider.value = String(Math.round((a.zoom || 1) * 100));
      if (dom.slotZoomValue) dom.slotZoomValue.textContent = `${(a.zoom || 1).toFixed(1)}×`;
      if (dom.slotPanXSlider) dom.slotPanXSlider.value = String(Math.round(a.panX || 0));
      if (dom.slotPanXValue) dom.slotPanXValue.textContent = `${Math.round(a.panX || 0)}%`;
      if (dom.slotPanYSlider) dom.slotPanYSlider.value = String(Math.round(a.panY || 0));
      if (dom.slotPanYValue) dom.slotPanYValue.textContent = `${Math.round(a.panY || 0)}%`;
      if (dom.slotFlipBtn) dom.slotFlipBtn.classList.toggle('is-active', Boolean(a.flipX));
    }
  }

  function resetStudioEdits() {
    state.frameColorId = 'cream';
    state.customPaperHex = '#FAF8F2';
    state.framePatternId = 'solid';
    state.cornerStyle = 'sharp';
    state.caption = "snapmatic '26";
    state.captionFont = 'typewriter';
    state.showDateStamp = true;
    state.customDateText = '';
    state.dateFormat = 'retro';
    state.datePlacement = 'last';
    state.showGrain = false;
    state.showVignette = false;
    state.showLightLeaks = false;
    state.showHallmark = true;
    state.filterId = 'natural';
    state.filterStrength = 100;
    state.exposure = 0;
    state.contrast = 0;
    state.warmth = 0;
    state.saturation = 0;
    state.fade = 0;
    state.partnerBalance = 0;
    state.slots.forEach((s) => {
      if (s) s.adjust = { panX: 0, panY: 0, zoom: 1, rotation: 0, flipX: false };
    });

    if (dom.liveStripCaption) dom.liveStripCaption.textContent = state.caption.toLowerCase();
    syncLivePaperStripTheme();
    setFilter('natural', false);
    setFilterStrength(100, false);
    setExposure(0, false);
    syncStudioControlsUI();
    invalidateCanvasCache();
    renderStudioCanvas();
    showToast('studio adjustments reset');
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
    if (dom.partnerBalanceSlider) dom.partnerBalanceSlider.value = String(state.partnerBalance);
    if (dom.partnerBalanceValue) dom.partnerBalanceValue.textContent = state.partnerBalance > 0 ? `+${state.partnerBalance}` : String(state.partnerBalance);
    if (dom.partnerBalanceResetBtn) dom.partnerBalanceResetBtn.classList.toggle('is-hidden', state.partnerBalance === 0);

    renderFrameAdjustUI();

    dom.frameColorSwatches.querySelectorAll('[data-color-id]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.colorId === state.frameColorId);
      if (b.dataset.colorId === 'custom' && state.frameColorId === 'custom') {
        b.style.background = state.customPaperHex;
      } else if (b.dataset.colorId === 'custom') {
        b.style.background = '';
      }
    });
    if (dom.customFrameColorInput) {
      dom.customFrameColorInput.value = state.customPaperHex;
    }
    dom.framePatternList.querySelectorAll('[data-pattern-id]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.patternId === state.framePatternId);
    });
    if (dom.cornerStyleSelector) {
      dom.cornerStyleSelector.querySelectorAll('[data-corners]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.corners === state.cornerStyle);
      });
    }
    dom.captionInput.value = state.caption;
    dom.captionFontSelector.querySelectorAll('[data-font]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.font === state.captionFont);
    });
    dom.dateStampToggle.checked = state.showDateStamp;
    if (dom.dateStampOptions) dom.dateStampOptions.classList.toggle('is-hidden', !state.showDateStamp);
    if (dom.customDateInput && document.activeElement !== dom.customDateInput) {
      dom.customDateInput.value = state.customDateText || '';
    }
    if (dom.dateFormatSelector) {
      dom.dateFormatSelector.querySelectorAll('[data-date-fmt]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.dateFmt === state.dateFormat);
      });
    }
    if (dom.datePlacementSelector) {
      dom.datePlacementSelector.querySelectorAll('[data-date-place]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.datePlace === state.datePlacement);
      });
    }
    dom.grainToggle.checked = state.showGrain;
    dom.vignetteToggle.checked = state.showVignette;
    if (dom.lightLeakToggle) dom.lightLeakToggle.checked = state.showLightLeaks;
    if (dom.hallmarkToggle) dom.hallmarkToggle.checked = state.showHallmark;

    dom.filterStrengthSlider.value = String(state.filterStrength);
    dom.filterStrengthValue.textContent = `${state.filterStrength}%`;
    updateFilterStrengthResetButton();

    const expStr = state.exposure > 0 ? `+${state.exposure}` : String(state.exposure);
    if (dom.studioExposureSlider) dom.studioExposureSlider.value = String(state.exposure);
    if (dom.studioExposureValue) dom.studioExposureValue.textContent = expStr;
    if (dom.boothExposureSlider) dom.boothExposureSlider.value = String(state.exposure);
    if (dom.boothExposureValue) dom.boothExposureValue.textContent = expStr;
    updateExposureResetButtons();
    updateToneSlidersUI();

    if (dom.textOverlayModeSelector) {
      dom.textOverlayModeSelector.querySelectorAll('[data-text-mode]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.textMode === state.textOverlayMode);
      });
    }
    if (dom.stampFontSelector) {
      dom.stampFontSelector.classList.toggle('is-hidden', state.textOverlayMode !== 'free');
      dom.stampFontSelector.querySelectorAll('[data-stamp-font]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.stampFont === state.stampFont);
      });
    }

    dom.shareStripLabel.textContent = navigator.share ? 'share' : 'copy';
    updateSelectedStickerBar();
    updateStickerHistoryButtons();
    updateDoodleHistoryButtons();
    updateBrushPreview();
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
          setFilter(f.id, true);
          closeAllPopovers();
        });
        container.appendChild(btn);
      });
    });

    // 2) Frame color swatches (+ 10th circular custom picker swatch)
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
        syncLivePaperStripTheme();
        markStripChanged();
        invalidateCanvasCache();
        syncStudioControlsUI();
        renderStudioCanvas();
      });
      dom.frameColorSwatches.appendChild(btn);
    });
    const customSwatchBtn = document.createElement('button');
    customSwatchBtn.type = 'button';
    customSwatchBtn.className = 'color-swatch custom-swatch-btn' + (state.frameColorId === 'custom' ? ' is-active' : '');
    customSwatchBtn.dataset.colorId = 'custom';
    customSwatchBtn.textContent = '+';
    customSwatchBtn.title = 'Custom paper color';
    customSwatchBtn.setAttribute('aria-label', 'Pick custom paper color');
    customSwatchBtn.addEventListener('click', () => {
      if (dom.customFrameColorInput) dom.customFrameColorInput.click();
    });
    dom.frameColorSwatches.appendChild(customSwatchBtn);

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
        markStripChanged();
        invalidateCanvasCache();
        syncStudioControlsUI();
        renderStudioCanvas();
      });
      dom.framePatternList.appendChild(btn);
    });

    // 4) Custom stamp style picker (clean color dots)
    if (dom.stampStylePicker) {
      dom.stampStylePicker.innerHTML = '';
      STAMP_STYLES.forEach((st) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'stamp-style-dot' + (st.id === state.activeStampStyle ? ' is-active' : '');
        btn.dataset.stampStyle = st.id;
        btn.title = `${st.label} stamp`;
        btn.setAttribute('aria-label', `${st.label} stamp style`);
        btn.style.background = st.bg;
        btn.style.borderColor = st.border;
        btn.addEventListener('click', () => {
          state.activeStampStyle = st.id;
          dom.stampStylePicker.querySelectorAll('[data-stamp-style]').forEach((b) => {
            b.classList.toggle('is-active', b.dataset.stampStyle === st.id);
          });
          // Live-update selected custom stamp if one is currently active
          const sel = state.stickers.find((s) => s.id === state.selectedStickerId);
          if (sel && sel.customText) {
            pushStickerHistory();
            sel.stampStyle = st.id;
            markStripChanged();
            renderStudioCanvas();
          }
        });
        dom.stampStylePicker.appendChild(btn);
      });
    }

    // 5) Stickers pack
    dom.stickerGrid.innerHTML = '';
    STICKER_PACK.forEach((s) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sticker-tile';
      if (s.badge) {
        btn.innerHTML = `<span class="sticker-tile-badge">${s.badge}</span>`;
      } else {
        btn.innerHTML = `<span class="sticker-tile-icon">${s.preview}</span><span>${s.label.toLowerCase()}</span>`;
      }
      btn.addEventListener('click', () => addStickerToStrip(s.id, null));
      dom.stickerGrid.appendChild(btn);
    });

    // 6) Doodle ink swatches (+ 10th custom circular color picker)
    dom.doodleColorSwatches.innerHTML = '';
    DOODLE_COLORS.forEach((c) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'color-swatch' + (c.hex === state.doodleColor ? ' is-active' : '');
      btn.dataset.doodleHex = c.hex;
      btn.style.background = c.hex;
      btn.title = c.name;
      btn.setAttribute('aria-label', c.name);
      btn.addEventListener('click', () => {
        state.doodleColor = c.hex;
        dom.doodleColorSwatches.querySelectorAll('.color-swatch').forEach((el) => el.classList.remove('is-active'));
        btn.classList.add('is-active');
        if (state.doodleTool === 'eraser' || state.doodleTool === 'pan') setDoodleTool('pen');
        else updateBrushPreview();
        setDoodleMode(true);
      });
      dom.doodleColorSwatches.appendChild(btn);
    });
    const customInkBtn = document.createElement('button');
    customInkBtn.type = 'button';
    customInkBtn.className = 'color-swatch custom-swatch-btn';
    customInkBtn.dataset.doodleHex = 'custom';
    customInkBtn.textContent = '+';
    customInkBtn.title = 'Custom ink color';
    customInkBtn.setAttribute('aria-label', 'Pick custom doodle ink color');
    customInkBtn.addEventListener('click', () => {
      if (dom.customDoodleColorInput) dom.customDoodleColorInput.click();
    });
    dom.doodleColorSwatches.appendChild(customInkBtn);
  }

  /* ==================== EVENT BINDINGS ==================== */
  function bindEvents() {
    // Confirm Modal
    if (dom.confirmCancelBtn) dom.confirmCancelBtn.addEventListener('click', () => closeConfirmModal(false));
    if (dom.confirmOkBtn) dom.confirmOkBtn.addEventListener('click', () => closeConfirmModal(true));
    if (dom.confirmModal) {
      dom.confirmModal.addEventListener('click', (e) => {
        if (e.target === dom.confirmModal) closeConfirmModal(false);
      });
    }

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
    if (dom.popoverBackdrop) {
      dom.popoverBackdrop.addEventListener('click', closeAllPopovers);
    }

    // Sound Toggle
    dom.soundToggleBtn.addEventListener('click', () => {
      state.soundEnabled = !state.soundEnabled;
      dom.soundIconOn.classList.toggle('is-hidden', !state.soundEnabled);
      dom.soundIconOff.classList.toggle('is-hidden', state.soundEnabled);
      saveUserPrefs();
      if (state.soundEnabled) SoundFX.playBeep(false);
      showToast(state.soundEnabled ? 'booth sounds on' : 'booth sounds muted');
    });

    // Camera Utilities, Device Selector, Flash & Voice Mic
    if (dom.micToggleBtn) {
      dom.micToggleBtn.addEventListener('click', toggleVoiceMic);
    }
    if (dom.audioUnlockBtn) {
      dom.audioUnlockBtn.addEventListener('click', () => {
        SoundFX.unlock();
        tryPlayRemoteVoice();
      });
    }
    if (dom.cameraSelect) {
      dom.cameraSelect.addEventListener('change', (e) => {
        const devId = e.target.value;
        if (devId) startCamera(state.facingMode, devId);
      });
    }
    if (dom.flashToggle) {
      dom.flashToggle.addEventListener('change', (e) => {
        state.flashEnabled = e.target.checked;
        updateFlashUI();
        saveUserPrefs();
        showToast(state.flashEnabled ? 'screen flash on' : 'screen flash off');
      });
    }
    dom.flipCamBtn.addEventListener('click', () => {
      const isTouch = window.matchMedia && window.matchMedia('(hover: none)').matches;
      if (!isTouch && state.videoDevices.length > 1) {
        const curIdx = state.videoDevices.findIndex((d) => d.deviceId === state.selectedDeviceId);
        const nextDev = state.videoDevices[(curIdx + 1) % state.videoDevices.length];
        if (nextDev && nextDev.deviceId) {
          startCamera(state.facingMode, nextDev.deviceId);
          return;
        }
      }
      const next = state.facingMode === 'user' ? 'environment' : 'user';
      startCamera(next, '');
    });

    dom.mirrorToggleBtn.addEventListener('click', () => {
      state.mirror = !state.mirror;
      updateMirrorUI();
    });

    // Live Camera Pinch-to-Zoom (Hardware or GPU 1x–3x) & Stepper/Reset Controls
    if (dom.zoomResetBtn) {
      dom.zoomResetBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        setCameraZoom(1);
      });
    }
    if (dom.zoomOutBtn) {
      dom.zoomOutBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        setCameraZoom(Number((state.cameraZoom - 0.3).toFixed(2)));
      });
    }
    if (dom.zoomInBtn) {
      dom.zoomInBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        setCameraZoom(Number((state.cameraZoom + 0.3).toFixed(2)));
      });
    }
    if (dom.viewfinderWrap) {
      const getTouchDist = (touches) => {
        const dx = touches[1].clientX - touches[0].clientX;
        const dy = touches[1].clientY - touches[0].clientY;
        return Math.hypot(dx, dy);
      };

      const isBlockedPinchEvent = (e) => {
        if (!state.cameraReady) return true;
        if (e.target && e.target.closest('.camera-fallback, .waiting-overlay, .zoom-controls')) return true;
        if (state.mode === 'together' && dom.remotePane && e.touches && e.touches.length >= 2) {
          const t0Remote = dom.remotePane.contains(e.touches[0].target);
          const t1Remote = dom.remotePane.contains(e.touches[1].target);
          if (t0Remote && t1Remote) return true;
        }
        return false;
      };

      const startPinchAnchor = (touches) => {
        const rect = (dom.localPane || dom.viewfinderWrap).getBoundingClientRect();
        const refSpan = Math.max(150, Math.min(rect.width || 300, rect.height || 300) * 0.56);
        state.vfPinch = {
          startDist: getTouchDist(touches),
          startZoom: state.cameraZoomCurrent,
          refSpan
        };
      };

      dom.viewfinderWrap.addEventListener('touchstart', (e) => {
        if (e.touches.length > 2) {
          state.vfPinch = null;
          return;
        }
        if (e.touches.length !== 2) return;
        if (isBlockedPinchEvent(e)) return;
        e.preventDefault();
        startPinchAnchor(e.touches);
      }, { passive: false });

      dom.viewfinderWrap.addEventListener('touchmove', (e) => {
        if (e.touches.length !== 2) return;
        if (isBlockedPinchEvent(e)) return;
        e.preventDefault();
        if (!state.vfPinch) {
          startPinchAnchor(e.touches);
          return;
        }
        const deltaPx = getTouchDist(e.touches) - state.vfPinch.startDist;
        const nextTarget = state.vfPinch.startZoom * Math.pow(2, deltaPx / state.vfPinch.refSpan);
        setCameraZoom(nextTarget);
      }, { passive: false });

      const endPinch = (e) => {
        if (!e.touches || e.touches.length < 2) {
          const wasPinching = Boolean(state.vfPinch);
          state.vfPinch = null;
          if (wasPinching && state.cameraZoom > 1 && state.cameraZoom < 1.05) {
            setCameraZoom(1);
          }
        }
      };
      dom.viewfinderWrap.addEventListener('touchend', endPinch, { passive: true });
      dom.viewfinderWrap.addEventListener('touchcancel', endPinch, { passive: true });

      // Prevent Safari proprietary gesture zoom on the viewfinder
      dom.viewfinderWrap.addEventListener('gesturestart', (e) => {
        if (state.cameraReady) e.preventDefault();
      }, { passive: false });
      dom.viewfinderWrap.addEventListener('gesturechange', (e) => {
        if (state.cameraReady) e.preventDefault();
      }, { passive: false });

      // Trackpad pinch-zoom consistency on laptops
      dom.viewfinderWrap.addEventListener('wheel', (e) => {
        if (!e.ctrlKey || !state.cameraReady) return;
        e.preventDefault();
        const factor = Math.exp(-e.deltaY * 0.008);
        setCameraZoom(state.cameraZoom * factor);
      }, { passive: false });
    }

    dom.retryCameraBtn.addEventListener('click', () => startCamera(state.facingMode, state.selectedDeviceId));
    dom.fallbackUploadBtn.addEventListener('click', () => {
      if (state.isCapturing) return;
      state.uploadTargetSlotIndex = null;
      dom.photoFileInput.click();
    });

    // Shutter & Uploads
    dom.shutterBtn.addEventListener('click', () => executeCaptureSequence());
    dom.uploadPhotosBtn.addEventListener('click', () => {
      if (state.isCapturing) return;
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

    // Retake / Swap cancel, slot action bar & clear roll
    dom.cancelRetakeBtn.addEventListener('click', () => {
      const backToStudio = state.retakeReturnToStudio;
      clearRetakeMode();
      clearSwapMode();
      if (backToStudio) switchView('studio');
    });
    if (dom.slotBarRetakeBtn) {
      dom.slotBarRetakeBtn.addEventListener('click', () => {
        const idx = state.selectedSlotBarIndex;
        closeSlotActionBar();
        if (idx !== null) enterRetakeMode(idx);
      });
    }
    if (dom.slotBarReplaceBtn) {
      dom.slotBarReplaceBtn.addEventListener('click', () => {
        if (state.isCapturing) return;
        const idx = state.selectedSlotBarIndex;
        closeSlotActionBar();
        if (idx !== null) {
          state.uploadTargetSlotIndex = idx;
          dom.slotFileInput.click();
        }
      });
    }
    if (dom.slotBarSwapBtn) {
      dom.slotBarSwapBtn.addEventListener('click', () => {
        const idx = state.selectedSlotBarIndex;
        closeSlotActionBar();
        if (idx !== null) enterSwapMode(idx);
      });
    }
    if (dom.slotBarDeleteBtn) {
      dom.slotBarDeleteBtn.addEventListener('click', () => {
        const idx = state.selectedSlotBarIndex;
        if (idx !== null) deleteSlot(idx, true);
      });
    }
    if (dom.slotBarCloseBtn) {
      dom.slotBarCloseBtn.addEventListener('click', closeSlotActionBar);
    }

    dom.clearRollBtn.addEventListener('click', async () => {
      const hasWork = state.slots.some(Boolean) || state.stickers.length > 0 || state.doodles.length > 0;
      if (hasWork) {
        const ok = await showConfirmModal({
          title: 'clear film roll',
          message: 'remove all captured photos, stickers, and doodles from the current roll?',
          confirmLabel: 'clear roll',
          danger: true
        });
        if (!ok) return;
      }
      if (state.isCapturing) abortCapture(true);
      state.slots = [null, null, null, null];
      state.adjustSlotIndex = -1;
      state.slotBlobCache.clear();
      state.p2p.pendingRemoteFrames.clear();
      clearStripDecorations({ resetTab: true, resetView: true });
      state.hasExportedCurrentRoll = true;
      closeSlotActionBar();
      clearRetakeMode();
      clearSwapMode();
      markStripChanged();
      invalidateCanvasCache();
      renderFilmTray();
      if (state.mode === 'together' && state.p2p.connected) {
        sendPeerMessage({ type: 'clear_roll' });
      }
      showToast('film roll cleared');
    });

    dom.developStripBtn.addEventListener('click', () => openPrintRevealAndStudio());

    // Layout, Crop Guide, Timer, Pose Prompts & Burst Pace
    dom.layoutSelector.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-layout]');
      if (!btn || state.isCapturing) return;
      setLayout(btn.dataset.layout, true);
      closeAllPopovers();
    });

    if (dom.cropGuideToggle) {
      dom.cropGuideToggle.addEventListener('change', (e) => {
        state.showCropGuide = e.target.checked;
        if (dom.cropGuideState) dom.cropGuideState.textContent = state.showCropGuide ? 'on' : 'off';
        saveUserPrefs();
        updateCropGuides();
        showToast(state.showCropGuide ? 'crop guide enabled' : 'crop guide off');
      });
    }

    dom.timerSelector.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-timer]');
      if (!btn || state.isCapturing) return;
      state.timerMode = btn.dataset.timer;
      saveUserPrefs();
      updateTimerUI();
      closeAllPopovers();
    });

    if (dom.posePromptToggle) {
      dom.posePromptToggle.addEventListener('change', (e) => {
        state.posePromptsEnabled = e.target.checked;
        if (dom.posePromptState) dom.posePromptState.textContent = state.posePromptsEnabled ? 'on' : 'off';
        if (dom.rerollPosesBtn) dom.rerollPosesBtn.classList.toggle('is-hidden', !state.posePromptsEnabled);
        saveUserPrefs();
        if (state.posePromptsEnabled) rerollActivePoses();
        else updatePoseCueUI();
        showToast(state.posePromptsEnabled ? 'pose prompts enabled' : 'pose prompts off');
      });
    }

    if (dom.rerollPosesBtn) {
      dom.rerollPosesBtn.addEventListener('click', () => {
        rerollActivePoses();
        showToast('new pose ideas rolled');
      });
    }
    if (dom.poseCueRerollBtn) {
      dom.poseCueRerollBtn.addEventListener('click', () => rerollActivePoses());
    }

    if (dom.burstPaceBtn) {
      dom.burstPaceBtn.addEventListener('click', () => {
        state.burstDelayMs = state.burstDelayMs === 900 ? 1500 : 900;
        saveUserPrefs();
        updateBurstPaceUI();
        if (state.p2p.connected) broadcastBoothSettings();
        showToast(`burst pause: ${(state.burstDelayMs / 1000).toFixed(1)}s`);
      });
    }

    // Exposure Sliders & Reset Buttons (Booth + Studio + double-click reset)
    if (dom.boothExposureSlider) {
      dom.boothExposureSlider.addEventListener('input', (e) => setExposure(e.target.value, true));
      dom.boothExposureSlider.addEventListener('dblclick', () => setExposure(0, true));
    }
    if (dom.studioExposureSlider) {
      dom.studioExposureSlider.addEventListener('input', (e) => setExposure(e.target.value, true));
      dom.studioExposureSlider.addEventListener('dblclick', () => setExposure(0, true));
    }
    if (dom.boothExposureResetBtn) {
      dom.boothExposureResetBtn.addEventListener('click', () => {
        setExposure(0, true);
        showToast('exposure reset to 0');
      });
    }
    if (dom.studioExposureResetBtn) {
      dom.studioExposureResetBtn.addEventListener('click', () => {
        setExposure(0, true);
        showToast('exposure reset to 0');
      });
    }

    // Split style & Swap Sides (Booth & Studio)
    dom.splitStyleGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-split]');
      if (btn) {
        state.userChoseSplit = true;
        setSplitStyle(btn.dataset.split, true);
        closeAllPopovers();
      }
    });
    dom.studioSplitSelector.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-studio-split]');
      if (btn) {
        state.userChoseSplit = true;
        setSplitStyle(btn.dataset.studioSplit, true);
      }
    });
    if (dom.boothSwapSidesBtn) {
      dom.boothSwapSidesBtn.addEventListener('click', () => {
        toggleSwapSides(true);
        closeAllPopovers();
      });
    }
    if (dom.studioSwapSidesBtn) {
      dom.studioSwapSidesBtn.addEventListener('click', () => toggleSwapSides(true));
    }

    // Studio Navigation, Reset, Sync & Export
    dom.backToBoothBtn.addEventListener('click', () => {
      closeAllPopovers();
      switchView('booth');
    });
    dom.newSessionBtn.addEventListener('click', async () => {
      closeAllPopovers();
      if (state.slots.some(Boolean) || state.stickers.length > 0 || state.doodles.length > 0) {
        const ok = await showConfirmModal({
          title: 'start new roll',
          message: 'discard the current strip, stickers, and doodles?',
          confirmLabel: 'new roll',
          danger: true
        });
        if (!ok) return;
      }
      state.slots = [null, null, null, null];
      state.adjustSlotIndex = -1;
      state.slotBlobCache.clear();
      state.p2p.pendingRemoteFrames.clear();
      clearStripDecorations({ resetTab: true, resetView: true });
      state.hasExportedCurrentRoll = true;
      markStripChanged();
      invalidateCanvasCache();
      if (state.mode === 'together' && state.p2p.connected) {
        sendPeerMessage({ type: 'clear_roll' });
      }
      switchView('booth');
      showToast('fresh film roll loaded');
    });

    if (dom.resetStudioBtn) {
      dom.resetStudioBtn.addEventListener('click', async () => {
        closeAllPopovers();
        const ok = await showConfirmModal({
          title: 'reset studio edits',
          message: 'reset frame color, pattern, filter, exposure, and caption to defaults? your photos stay intact.',
          confirmLabel: 'reset edits',
          danger: false
        });
        if (ok) resetStudioEdits();
      });
    }

    if (dom.resyncFramesBtn) {
      dom.resyncFramesBtn.addEventListener('click', () => {
        closeAllPopovers();
        resyncAllFrames(true);
      });
    }
    if (dom.modalResyncFramesBtn) {
      dom.modalResyncFramesBtn.addEventListener('click', () => {
        resyncAllFrames(true);
        closeTogetherModal();
      });
    }

    // Hold-to-Compare Original Ungraded Photos
    if (dom.compareOrigBtn) {
      const startCompare = (e) => {
        e.preventDefault();
        state.comparingOriginal = true;
        dom.compareOrigBtn.classList.add('is-holding');
        renderStudioCanvas();
      };
      const endCompare = () => {
        if (!state.comparingOriginal) return;
        state.comparingOriginal = false;
        dom.compareOrigBtn.classList.remove('is-holding');
        renderStudioCanvas();
      };
      dom.compareOrigBtn.addEventListener('pointerdown', startCompare);
      dom.compareOrigBtn.addEventListener('pointerup', endCompare);
      dom.compareOrigBtn.addEventListener('pointerleave', endCompare);
      dom.compareOrigBtn.addEventListener('pointercancel', endCompare);
      dom.compareOrigBtn.addEventListener('keydown', (e) => {
        if (e.key === ' ' || e.key === 'Enter') startCompare(e);
      });
      dom.compareOrigBtn.addEventListener('keyup', endCompare);
      dom.compareOrigBtn.addEventListener('blur', endCompare);
    }

    if (dom.liveSyncStyleToggle) {
      dom.liveSyncStyleToggle.addEventListener('change', (e) => {
        state.p2p.liveStyleSync = e.target.checked;
        if (dom.liveSyncStyleState) dom.liveSyncStyleState.textContent = state.p2p.liveStyleSync ? 'on' : 'off';
        if (state.p2p.liveStyleSync && state.p2p.connected) {
          sendFullStyleSyncToPartner(false);
        }
        showToast(state.p2p.liveStyleSync ? '2p live style sync on' : '2p live style sync off');
      });
    }

    dom.syncStyleBtn.addEventListener('click', () => {
      closeAllPopovers();
      sendFullStyleSyncToPartner(true);
    });

    dom.downloadPngBtn.addEventListener('click', () => downloadCurrentStrip('png'));
    if (dom.downloadJpgBtn) dom.downloadJpgBtn.addEventListener('click', () => downloadCurrentStrip('jpg'));
    if (dom.exportStoryCardBtn) dom.exportStoryCardBtn.addEventListener('click', exportStoryCard9x16);
    if (dom.exportPrintSheetBtn) dom.exportPrintSheetBtn.addEventListener('click', exportPrintSheet4x6);
    if (dom.exportIndividualBtn) dom.exportIndividualBtn.addEventListener('click', exportIndividualPhotos);
    dom.shareStripBtn.addEventListener('click', shareCurrentStrip);
    dom.saveGalleryBtn.addEventListener('click', () => {
      saveCanvasToLocalGallery(createExportCanvas(), true, false);
    });

    // Studio Tabs
    document.querySelectorAll('[data-studio-tab]').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        setActiveStudioTab(tabBtn.dataset.studioTab);
      });
    });

    // Studio Frame, Custom Paper & Caption Controls
    dom.studioLayoutSelector.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-studio-layout]');
      if (!btn) return;
      const targetLayout = btn.dataset.studioLayout;
      const needed = LAYOUTS[targetLayout].count;
      const filled = getFilledCount(targetLayout);
      if (filled < needed) {
        showToast(`capture ${needed - filled} more shot${needed - filled > 1 ? 's' : ''} in booth for ${LAYOUTS[targetLayout].name.toLowerCase()}`);
      }
      setLayout(targetLayout, true);
    });

    if (dom.customFrameColorInput) {
      dom.customFrameColorInput.addEventListener('input', (e) => {
        state.customPaperHex = e.target.value;
        state.frameColorId = 'custom';
        syncLivePaperStripTheme();
        markStripChanged();
        invalidateCanvasCache();
        syncStudioControlsUI();
        renderStudioCanvas();
      });
    }

    // 2P Lighting Balance & Per-Frame Framing Controls
    if (dom.partnerBalanceSlider) {
      dom.partnerBalanceSlider.addEventListener('input', (e) => {
        state.partnerBalance = Math.max(-35, Math.min(35, Number(e.target.value) || 0));
        if (dom.partnerBalanceValue) dom.partnerBalanceValue.textContent = state.partnerBalance > 0 ? `+${state.partnerBalance}` : String(state.partnerBalance);
        if (dom.partnerBalanceResetBtn) dom.partnerBalanceResetBtn.classList.toggle('is-hidden', state.partnerBalance === 0);
        markStripChanged();
        invalidateCanvasCache();
        renderStudioCanvas();
      });
    }
    if (dom.partnerBalanceResetBtn) {
      dom.partnerBalanceResetBtn.addEventListener('click', () => {
        state.partnerBalance = 0;
        syncStudioControlsUI();
        markStripChanged();
        invalidateCanvasCache();
        renderStudioCanvas();
      });
    }

    const updateActiveSlotAdjust = (mutator) => {
      const slot = state.adjustSlotIndex >= 0 ? state.slots[state.adjustSlotIndex] : null;
      if (!slot) return;
      if (!slot.adjust) slot.adjust = { panX: 0, panY: 0, zoom: 1, rotation: 0, flipX: false };
      mutator(slot.adjust);
      renderFrameAdjustUI();
      markStripChanged();
      invalidateCanvasCache();
      renderStudioCanvas();
    };

    if (dom.slotZoomSlider) {
      dom.slotZoomSlider.addEventListener('input', (e) => {
        updateActiveSlotAdjust((a) => { a.zoom = Math.max(1, Math.min(2.5, Number(e.target.value) / 100)); });
      });
    }
    if (dom.slotPanXSlider) {
      dom.slotPanXSlider.addEventListener('input', (e) => {
        updateActiveSlotAdjust((a) => { a.panX = Number(e.target.value) || 0; });
      });
    }
    if (dom.slotPanYSlider) {
      dom.slotPanYSlider.addEventListener('input', (e) => {
        updateActiveSlotAdjust((a) => { a.panY = Number(e.target.value) || 0; });
      });
    }
    if (dom.slotFlipBtn) {
      dom.slotFlipBtn.addEventListener('click', () => {
        updateActiveSlotAdjust((a) => { a.flipX = !a.flipX; });
      });
    }
    if (dom.slotRotateBtn) {
      dom.slotRotateBtn.addEventListener('click', () => {
        updateActiveSlotAdjust((a) => { a.rotation = ((a.rotation || 0) + 90) % 360; });
      });
    }
    if (dom.frameAdjustResetBtn) {
      dom.frameAdjustResetBtn.addEventListener('click', () => {
        updateActiveSlotAdjust((a) => {
          a.panX = 0;
          a.panY = 0;
          a.zoom = 1;
          a.rotation = 0;
          a.flipX = false;
        });
        showToast(`frame #${state.adjustSlotIndex + 1} framing reset`);
      });
    }

    if (dom.cornerStyleSelector) {
      dom.cornerStyleSelector.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-corners]');
        if (!btn) return;
        state.cornerStyle = btn.dataset.corners === 'rounded' ? 'rounded' : 'sharp';
        markStripChanged();
        invalidateCanvasCache();
        syncStudioControlsUI();
        renderStudioCanvas();
      });
    }

    dom.captionInput.addEventListener('input', (e) => {
      state.caption = e.target.value;
      if (dom.liveStripCaption) {
        dom.liveStripCaption.textContent = (state.caption || "snapmatic '26").toLowerCase();
      }
      markStripChanged();
      invalidateCanvasCache();
      renderStudioCanvas();
    });

    dom.captionFontSelector.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-font]');
      if (!btn) return;
      state.captionFont = btn.dataset.font;
      markStripChanged();
      invalidateCanvasCache();
      syncStudioControlsUI();
      renderStudioCanvas();
    });

    dom.dateStampToggle.addEventListener('change', (e) => {
      state.showDateStamp = e.target.checked;
      if (dom.dateStampOptions) dom.dateStampOptions.classList.toggle('is-hidden', !state.showDateStamp);
      markStripChanged();
      invalidateCanvasCache();
      renderStudioCanvas();
    });
    if (dom.customDateInput) {
      dom.customDateInput.addEventListener('input', (e) => {
        state.customDateText = e.target.value;
        markStripChanged();
        invalidateCanvasCache();
        renderStudioCanvas();
      });
    }
    if (dom.dateFormatSelector) {
      dom.dateFormatSelector.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-date-fmt]');
        if (!btn) return;
        state.dateFormat = btn.dataset.dateFmt;
        markStripChanged();
        invalidateCanvasCache();
        syncStudioControlsUI();
        renderStudioCanvas();
      });
    }
    if (dom.datePlacementSelector) {
      dom.datePlacementSelector.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-date-place]');
        if (!btn) return;
        state.datePlacement = btn.dataset.datePlace === 'all' ? 'all' : 'last';
        markStripChanged();
        invalidateCanvasCache();
        syncStudioControlsUI();
        renderStudioCanvas();
      });
    }
    dom.grainToggle.addEventListener('change', (e) => {
      state.showGrain = e.target.checked;
      markStripChanged();
      invalidateCanvasCache();
      renderStudioCanvas();
    });
    dom.vignetteToggle.addEventListener('change', (e) => {
      state.showVignette = e.target.checked;
      markStripChanged();
      invalidateCanvasCache();
      renderStudioCanvas();
    });
    if (dom.lightLeakToggle) {
      dom.lightLeakToggle.addEventListener('change', (e) => {
        state.showLightLeaks = e.target.checked;
        markStripChanged();
        invalidateCanvasCache();
        renderStudioCanvas();
      });
    }
    if (dom.hallmarkToggle) {
      dom.hallmarkToggle.addEventListener('change', (e) => {
        state.showHallmark = e.target.checked;
        markStripChanged();
        invalidateCanvasCache();
        renderStudioCanvas();
      });
    }

    // Studio Filter Intensity + Fine Tone Sliders + Reset
    dom.filterStrengthSlider.addEventListener('input', (e) => setFilterStrength(e.target.value, true));
    dom.filterStrengthSlider.addEventListener('dblclick', () => setFilterStrength(100, true));
    if (dom.filterStrengthResetBtn) {
      dom.filterStrengthResetBtn.addEventListener('click', () => {
        setFilterStrength(100, true);
        showToast('filter intensity reset to 100%');
      });
    }

    const bindToneSlider = (el, prop) => {
      if (!el) return;
      el.addEventListener('input', (e) => {
        state[prop] = Number(e.target.value) || 0;
        updateToneSlidersUI();
        applyLiveVideoFilterCss();
        markStripChanged();
        invalidateCanvasCache();
        renderStudioCanvas();
      });
      el.addEventListener('dblclick', () => {
        state[prop] = 0;
        updateToneSlidersUI();
        applyLiveVideoFilterCss();
        markStripChanged();
        invalidateCanvasCache();
        renderStudioCanvas();
      });
    };
    bindToneSlider(dom.contrastSlider, 'contrast');
    bindToneSlider(dom.warmthSlider, 'warmth');
    bindToneSlider(dom.saturationSlider, 'saturation');
    bindToneSlider(dom.fadeSlider, 'fade');
    if (dom.resetToneBtn) {
      dom.resetToneBtn.addEventListener('click', () => {
        state.contrast = 0;
        state.warmth = 0;
        state.saturation = 0;
        state.fade = 0;
        updateToneSlidersUI();
        applyLiveVideoFilterCss();
        markStripChanged();
        invalidateCanvasCache();
        renderStudioCanvas();
        showToast('fine tone reset');
      });
    }

    // Studio Stickers, Freeform Text, Custom Image Upload + Clean Undo/Redo
    if (dom.textOverlayModeSelector) {
      dom.textOverlayModeSelector.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-text-mode]');
        if (!btn) return;
        state.textOverlayMode = btn.dataset.textMode === 'free' ? 'free' : 'stamp';
        syncStudioControlsUI();
      });
    }
    if (dom.stampFontSelector) {
      dom.stampFontSelector.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-stamp-font]');
        if (!btn) return;
        state.stampFont = btn.dataset.stampFont;
        const sel = state.stickers.find((s) => s.id === state.selectedStickerId);
        if (sel && sel.customText && sel.textMode === 'free') {
          pushStickerHistory();
          sel.stampFont = state.stampFont;
          const dims = measureFreeTextSize(sel.customText, sel.stampFont);
          sel.w = dims.w;
          sel.h = dims.h;
          markStripChanged();
          renderStudioCanvas();
        }
        syncStudioControlsUI();
      });
    }
    dom.addCustomStampBtn.addEventListener('click', () => {
      const raw = dom.customStampInput.value.trim();
      if (!raw) {
        showToast('type a short word or phrase');
        return;
      }
      const txt = state.textOverlayMode === 'stamp' ? raw.toUpperCase().slice(0, 18) : raw.slice(0, 28);
      addStickerToStrip('custom', txt);
      dom.customStampInput.value = '';
    });
    dom.customStampInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        dom.addCustomStampBtn.click();
      }
    });
    if (dom.editSelectedTextInput) {
      dom.editSelectedTextInput.addEventListener('focus', () => {
        state.sliderUndoArmed = true;
      });
      dom.editSelectedTextInput.addEventListener('input', (e) => {
        const sel = state.stickers.find((s) => s.id === state.selectedStickerId);
        if (!sel || !sel.customText) return;
        const val = e.target.value;
        if (!val.trim()) return;
        if (state.sliderUndoArmed) {
          pushStickerHistory();
          state.sliderUndoArmed = false;
        }
        sel.customText = sel.textMode === 'stamp' ? val.toUpperCase() : val;
        const dims = sel.textMode === 'free'
          ? measureFreeTextSize(sel.customText, sel.stampFont || 'typewriter')
          : measureCustomStampSize(sel.customText);
        sel.w = dims.w;
        sel.h = dims.h;
        markStripChanged();
        renderStudioCanvas();
      });
      dom.editSelectedTextInput.addEventListener('blur', () => {
        state.sliderUndoArmed = false;
      });
    }
    if (dom.uploadStickerBtn && dom.stickerFileInput) {
      dom.uploadStickerBtn.addEventListener('click', () => dom.stickerFileInput.click());
      dom.stickerFileInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (file) handleCustomStickerImageFile(file);
        e.target.value = '';
      });
    }

    if (dom.stickerUndoBtn) dom.stickerUndoBtn.addEventListener('click', undoSticker);
    if (dom.stickerRedoBtn) dom.stickerRedoBtn.addEventListener('click', redoSticker);
    if (dom.stickerResetTransformBtn) dom.stickerResetTransformBtn.addEventListener('click', resetSelectedStickerTransform);

    dom.stickerBringFrontBtn.addEventListener('click', () => {
      if (state.selectedStickerId) {
        bringStickerToFront(state.selectedStickerId, true);
        renderStudioCanvas();
      }
    });
    if (dom.stickerSendBackBtn) {
      dom.stickerSendBackBtn.addEventListener('click', () => {
        if (state.selectedStickerId) sendStickerToBack(state.selectedStickerId);
      });
    }
    if (dom.stickerFlipBtn) {
      dom.stickerFlipBtn.addEventListener('click', flipSelectedSticker);
    }
    dom.stickerDuplicateBtn.addEventListener('click', () => {
      const orig = state.stickers.find((s) => s.id === state.selectedStickerId);
      if (!orig) return;
      pushStickerHistory();
      const copy = {
        ...orig,
        id: uid(),
        nx: Math.min(0.94, orig.nx + 0.04),
        ny: Math.min(0.94, orig.ny + 0.025)
      };
      state.stickers.push(copy);
      state.selectedStickerId = copy.id;
      markStripChanged();
      renderStudioCanvas();
    });
    dom.stickerDeleteBtn.addEventListener('click', () => {
      if (state.selectedStickerId) deleteSticker(state.selectedStickerId);
    });

    // Accessible Sticker Size & Rotation Sliders (clean undo on actual change, supports keyboard arrows!)
    if (dom.stickerScaleSlider) {
      let scaleHistoryPushed = false;
      dom.stickerScaleSlider.addEventListener('input', (e) => {
        const sel = state.stickers.find((s) => s.id === state.selectedStickerId);
        if (!sel) return;
        if (!scaleHistoryPushed) {
          pushStickerHistory();
          scaleHistoryPushed = true;
        }
        sel.scale = Math.max(0.35, Math.min(3.0, Number(e.target.value) / 100));
        markStripChanged();
        renderStudioCanvas();
      });
      dom.stickerScaleSlider.addEventListener('change', () => { scaleHistoryPushed = false; });
      dom.stickerScaleSlider.addEventListener('blur', () => { scaleHistoryPushed = false; });
    }
    if (dom.stickerRotateSlider) {
      let rotHistoryPushed = false;
      dom.stickerRotateSlider.addEventListener('input', (e) => {
        const sel = state.stickers.find((s) => s.id === state.selectedStickerId);
        if (!sel) return;
        if (!rotHistoryPushed) {
          pushStickerHistory();
          rotHistoryPushed = true;
        }
        sel.rotation = (Number(e.target.value) * Math.PI) / 180;
        markStripChanged();
        renderStudioCanvas();
      });
      dom.stickerRotateSlider.addEventListener('change', () => { rotHistoryPushed = false; });
      dom.stickerRotateSlider.addEventListener('blur', () => { rotHistoryPushed = false; });
    }

    dom.clearStickersBtn.addEventListener('click', async () => {
      if (!state.stickers.length) return;
      const ok = await showConfirmModal({
        title: 'clear all stickers',
        message: 'remove every sticker from this photo strip?',
        confirmLabel: 'clear stickers',
        danger: true
      });
      if (!ok) return;
      pushStickerHistory();
      state.stickers = [];
      state.selectedStickerId = null;
      markStripChanged();
      renderStudioCanvas();
    });

    // Studio Doodle Controls (Marker / Highlighter / Neon / Eraser / Pan / Custom Ink / Undo / Redo / Clear)
    if (dom.doodleToolSelector) {
      dom.doodleToolSelector.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-doodle-tool]');
        if (!btn) return;
        setDoodleTool(btn.dataset.doodleTool);
        setDoodleMode(true);
      });
    }
    if (dom.customDoodleColorInput) {
      dom.customDoodleColorInput.addEventListener('input', (e) => {
        state.customDoodleHex = e.target.value;
        state.doodleColor = e.target.value;
        dom.doodleColorSwatches.querySelectorAll('.color-swatch').forEach((el) => {
          const isCust = el.dataset.doodleHex === 'custom';
          el.classList.toggle('is-active', isCust);
          if (isCust) el.style.background = state.customDoodleHex;
        });
        if (state.doodleTool === 'eraser' || state.doodleTool === 'pan') setDoodleTool('pen');
        else updateBrushPreview();
        setDoodleMode(true);
      });
    }
    dom.brushSizeSlider.addEventListener('input', (e) => {
      state.brushSize = Number(e.target.value);
      dom.brushSizeValue.textContent = `${state.brushSize}px`;
      updateBrushPreview();
    });
    dom.doodleUndoBtn.addEventListener('click', () => {
      if (!state.doodles.length) return;
      state.doodleRedoStack.push(state.doodles.pop());
      invalidateDoodleCache();
      markStripChanged();
      updateDoodleHistoryButtons();
      renderStudioCanvas();
    });
    if (dom.doodleRedoBtn) {
      dom.doodleRedoBtn.addEventListener('click', () => {
        if (!state.doodleRedoStack.length) return;
        state.doodles.push(state.doodleRedoStack.pop());
        invalidateDoodleCache();
        markStripChanged();
        updateDoodleHistoryButtons();
        renderStudioCanvas();
      });
    }
    dom.doodleClearBtn.addEventListener('click', async () => {
      if (!state.doodles.length) return;
      const ok = await showConfirmModal({
        title: 'clear doodles',
        message: 'erase all marker strokes from this strip?',
        confirmLabel: 'clear doodles',
        danger: true
      });
      if (!ok) return;
      state.doodles = [];
      state.doodleRedoStack = [];
      state.activeStroke = null;
      invalidateDoodleCache();
      markStripChanged();
      updateDoodleHistoryButtons();
      renderStudioCanvas();
    });

    // Studio Zoom Pill & Unified Stage Pointer / Gesture Events
    if (dom.studioZoomBtn) {
      dom.studioZoomBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleStudioZoom();
      });
    }
    const stageTarget = dom.canvasStageInner || dom.stripCanvas;
    stageTarget.addEventListener('pointerdown', handleCanvasPointerDown);
    stageTarget.addEventListener('pointermove', handleCanvasPointerMove);
    stageTarget.addEventListener('pointerup', handleCanvasPointerUp);
    stageTarget.addEventListener('pointercancel', handleCanvasPointerUp);
    stageTarget.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
    stageTarget.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });
    stageTarget.addEventListener('wheel', (e) => {
      if (!e.ctrlKey || state.view !== 'studio') return;
      e.preventDefault();
      const stageRect = stageTarget.getBoundingClientRect();
      const mx = e.clientX - (stageRect.left + stageRect.width / 2);
      const my = e.clientY - (stageRect.top + stageRect.height / 2);
      const factor = Math.exp(-e.deltaY * 0.008);
      const nextZoom = Math.max(1, Math.min(state.studioZoomMax, state.studioZoom * factor));
      const ratio = nextZoom / state.studioZoomCurrent;
      const nextPanX = mx - (mx - state.studioPanXCurrent) * ratio;
      const nextPanY = my - (my - state.studioPanYCurrent) * ratio;
      setStudioViewport(nextZoom, nextPanX, nextPanY, false);
    }, { passive: false });

    // Keyboard shortcuts (properly guarded against modals, drawers & focused controls)
    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'Escape') {
        if (!dom.confirmModal.classList.contains('is-hidden')) {
          closeConfirmModal(false);
          return;
        }
        if (!dom.printRevealOverlay.classList.contains('is-hidden')) {
          finishPrintReveal();
          return;
        }
        closeAllPopovers();
        closeSlotActionBar();
        clearSwapMode();
        closeTogetherModal();
        closeGalleryDrawer();
        closeLightbox();
        return;
      }

      if (isAnyOverlayOpen()) return;

      if (e.code === 'Space' && state.view === 'booth' && tag !== 'BUTTON') {
        e.preventDefault();
        executeCaptureSequence();
      } else if (e.code === 'Space' && state.view === 'studio' && !e.repeat && tag !== 'BUTTON') {
        if (state.studioZoomCurrent > 1.01) {
          e.preventDefault();
          state.spacePanActive = true;
          if (dom.stripCanvas) {
            dom.stripCanvas.classList.add('is-panning');
            dom.stripCanvas.classList.remove('is-drawing');
          }
        }
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && state.view === 'studio' && state.selectedStickerId) {
        e.preventDefault();
        deleteSticker(state.selectedStickerId);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && state.view === 'studio') {
        e.preventDefault();
        if (state.doodleMode) {
          if (e.shiftKey) dom.doodleRedoBtn && dom.doodleRedoBtn.click();
          else dom.doodleUndoBtn && dom.doodleUndoBtn.click();
        } else {
          if (e.shiftKey) redoSticker();
          else undoSticker();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && state.view === 'studio') {
        e.preventDefault();
        if (state.doodleMode) {
          dom.doodleRedoBtn && dom.doodleRedoBtn.click();
        } else {
          redoSticker();
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space' && state.spacePanActive) {
        state.spacePanActive = false;
        if (dom.stripCanvas) {
          const isPanTool = state.doodleMode && state.doodleTool === 'pan';
          dom.stripCanvas.classList.toggle('is-panning', isPanTool);
          dom.stripCanvas.classList.toggle('is-drawing', state.doodleMode && !isPanTool);
        }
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
      if (state.p2p.roomCode) copyText(state.p2p.roomCode, 'room code copied');
    });
    dom.copyInviteLinkBtn.addEventListener('click', () => {
      if (state.p2p.roomCode) copyText(getInviteLinkUrl(), 'invite link copied');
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
      copyText(url, 'invite link copied');
    });

    dom.joinRoomBtn.addEventListener('click', () => joinInstantRoom(dom.joinCodeInput.value));
    dom.joinCodeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') joinInstantRoom(dom.joinCodeInput.value);
    });
    if (dom.saveCustomIceBtn && dom.customIceInput) {
      dom.saveCustomIceBtn.addEventListener('click', () => {
        const raw = dom.customIceInput.value.trim();
        if (!raw) {
          localStorage.removeItem(CUSTOM_ICE_STORAGE_KEY);
          showToast('using default stun servers');
          return;
        }
        try {
          const parsed = JSON.parse(raw);
          if (!Array.isArray(parsed)) throw new Error('Must be JSON array');
          localStorage.setItem(CUSTOM_ICE_STORAGE_KEY, JSON.stringify(parsed));
          showToast('saved custom turn / ice servers');
        } catch (_) {
          showToast('invalid json — expected an array of ice server objects');
        }
      });
    }
    if (dom.resetCustomIceBtn && dom.customIceInput) {
      dom.resetCustomIceBtn.addEventListener('click', () => {
        localStorage.removeItem(CUSTOM_ICE_STORAGE_KEY);
        dom.customIceInput.value = '';
        showToast('reset to default stun servers');
      });
    }
    dom.disconnectPeerBtn.addEventListener('click', async () => {
      const ok = await showConfirmModal({
        title: 'leave 2p room',
        message: 'disconnect from your partner and end this live p2p session?',
        confirmLabel: 'leave room',
        danger: true
      });
      if (!ok) return;
      disconnectPeer(true, false);
      showToast('left private p2p room');
    });

    // Manual Zero-Server Handshake buttons
    dom.manualHostBtn.addEventListener('click', startManualHost);
    dom.copyManualOfferBtn.addEventListener('click', () => copyText(dom.manualOfferOutput.value, 'invite code copied'));
    dom.manualApplyAnswerBtn.addEventListener('click', applyManualAnswer);
    dom.manualCreateAnswerBtn.addEventListener('click', createManualAnswer);
    dom.copyManualAnswerBtn.addEventListener('click', () => copyText(dom.manualAnswerOutput.value, 'reply code copied'));

    // Local Gallery Drawer & Lightbox
    dom.galleryOpenBtn.addEventListener('click', openGalleryDrawer);
    dom.closeGalleryBtn.addEventListener('click', closeGalleryDrawer);
    dom.galleryBackdrop.addEventListener('click', closeGalleryDrawer);
    dom.clearGalleryBtn.addEventListener('click', async () => {
      if (!state.gallery.length) return;
      const ok = await showConfirmModal({
        title: 'clear local gallery',
        message: `permanently delete all ${state.gallery.length} saved strip${state.gallery.length > 1 ? 's' : ''} from this device?`,
        confirmLabel: 'delete all',
        danger: true
      });
      if (!ok) return;
      revokeGalleryUrls(state.gallery);
      state.gallery = [];
      state.lastSavedStripRevision = -1;
      state.lastSavedGalleryItemId = null;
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
      if (state.lastSavedGalleryItemId === targetId) {
        state.lastSavedStripRevision = -1;
        state.lastSavedGalleryItemId = null;
      }
      await LocalGalleryDB.delete(targetId).catch(() => {});
      renderGalleryUI();
      closeLightbox();
      showToast('removed from local gallery');
    });
    if (dom.lightboxEditBtn) {
      dom.lightboxEditBtn.addEventListener('click', async () => {
        const item = state.gallery.find((g) => g.id === state.lightboxItemId);
        if (!item || !item.projectSnapshot) return;
        const ok = await showConfirmModal({
          title: 'reopen strip in studio',
          message: 'load this saved strip into studio for editing? your current unsaved roll will be replaced.',
          confirmLabel: 'open in studio',
          danger: false
        });
        if (!ok) return;
        closeLightbox();
        closeGalleryDrawer();
        await applySavedProjectSnapshot(item.projectSnapshot, 'loaded strip into studio', true);
      });
    }
    dom.lightboxDownloadBtn.addEventListener('click', async () => {
      const item = state.gallery.find((g) => g.id === state.lightboxItemId);
      if (!item) return;
      const blob = item.blob || (await (await fetch(item.previewUrl || item.dataUrl)).blob());
      const ext = blob.type === 'image/jpeg' ? 'jpg' : 'png';
      triggerDownloadBlob(blob, `snapmatic-${item.id}.${ext}`);
      showToast('downloaded strip');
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
      if (navigator.clipboard && window.ClipboardItem) {
        try {
          let pngBlob = blob;
          if (blob.type !== 'image/png') {
            const c = await blobToCanvas(blob);
            if (c) pngBlob = await canvasToBlob(c, 'image/png');
          }
          if (pngBlob) {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
            showToast('strip copied to clipboard');
            return;
          }
        } catch (_) {}
      }
      triggerDownloadBlob(blob, `snapmatic-${item.id}.${ext}`);
      showToast('downloaded strip');
    });

    // Resize updates crop guides, Studio viewport pan bounds, and scaled gizmo handles
    window.addEventListener('resize', () => {
      updateCropGuides();
      if (state.view === 'studio') {
        if (state.studioZoom > 1.01) {
          setStudioViewport(state.studioZoom, state.studioPanX, state.studioPanY, true);
        }
        if (state.selectedStickerId) renderStudioCanvas();
      }
    });

    // Warn before leaving if unexported shots exist, and notify P2P partner
    window.addEventListener('beforeunload', (e) => {
      if (state.p2p.connected) sendPeerMessage({ type: 'bye' });
      if (state.slots.some(Boolean) && !state.hasExportedCurrentRoll) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  }

  async function waitForPeerJsScript(timeoutMs = 5000) {
    const start = Date.now();
    while (typeof window.Peer === 'undefined' && Date.now() - start < timeoutMs) {
      await sleep(100);
    }
    return typeof window.Peer !== 'undefined';
  }

  /* ==================== BOOTSTRAP ==================== */
  async function init() {
    IDS.forEach((id) => {
      dom[id] = document.getElementById(id);
    });

    populateDynamicControls();
    bindEvents();
    loadUserPrefs();
    await loadLocalGallery();

    // Apply initial defaults & restored user preferences cleanly (without triggering redundant saves)
    state.suppressPersist = true;
    setFilter(state.filterId, false);
    setExposure(state.exposure, false);
    setFilterStrength(state.filterStrength, false);
    updateFlashUI();
    updateBurstPaceUI();
    updateTimerUI();
    if (dom.soundIconOn) dom.soundIconOn.classList.toggle('is-hidden', !state.soundEnabled);
    if (dom.soundIconOff) dom.soundIconOff.classList.toggle('is-hidden', state.soundEnabled);
    if (dom.cropGuideToggle) dom.cropGuideToggle.checked = state.showCropGuide;
    if (dom.cropGuideState) dom.cropGuideState.textContent = state.showCropGuide ? 'on' : 'off';
    if (dom.posePromptToggle) dom.posePromptToggle.checked = state.posePromptsEnabled;
    if (dom.posePromptState) dom.posePromptState.textContent = state.posePromptsEnabled ? 'on' : 'off';
    if (dom.rerollPosesBtn) dom.rerollPosesBtn.classList.toggle('is-hidden', !state.posePromptsEnabled);
    if (dom.customIceInput) {
      try {
        dom.customIceInput.value = localStorage.getItem(CUSTOM_ICE_STORAGE_KEY) || '';
      } catch (_) {}
    }
    renderFilmTray();
    updateTogetherBadges();
    state.suppressPersist = false;

    // Restore any auto-saved work-in-progress roll from IndexedDB
    await restoreActiveSession();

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
    await startCamera('user', '');

    // Auto-join if opened with ?room=XXXXXX invite link
    const params = new URLSearchParams(window.location.search);
    const inviteRoom = params.get('room');
    if (inviteRoom) {
      const cleanCode = inviteRoom.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (cleanCode.length >= 4) {
        // Strip ?room= from address bar so future refreshes don't retry a dead room
        try {
          const cleanUrl = window.location.pathname + window.location.hash;
          window.history.replaceState({}, document.title, cleanUrl);
        } catch (_) {}

        setMode('together');
        dom.joinCodeInput.value = cleanCode;
        const peerReady = await waitForPeerJsScript(5000);
        if (peerReady) {
          joinInstantRoom(cleanCode);
        } else {
          dom.peerJsUnavailableNotice.classList.remove('is-hidden');
          showToast('room broker unavailable — try zero-server manual');
        }
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
