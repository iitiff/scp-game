// =============================================================
// 程序化材質：以 Canvas 產生低解析度 PS1 風格貼圖（不使用任何外部圖片）
// =============================================================
import * as THREE from 'three';

let seed = 1337;
function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }

function canvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

export function toTex(c, repeat = 1, nearest = true) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (nearest) { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestMipmapNearestFilter; }
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  return t;
}

function noise(ctx, w, h, base, amp, n = 900, size = 2) {
  ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    const v = (rnd() - 0.5) * amp;
    ctx.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    ctx.fillRect((rnd() * w) | 0, (rnd() * h) | 0, size, size);
  }
}

// ---------------- 牆面 ----------------
export function makeWallTextures() {
  const S = 64;
  const out = {};
  {
    const [c, x] = canvas(S, S); noise(x, S, S, '#6b6b68', 0.35, 1100);
    x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(0, 31, S, 2); x.fillRect(0, 63, S, 1);
    for (let i = 0; i < 6; i++) { x.fillStyle = 'rgba(40,30,20,0.25)'; x.fillRect(rnd() * S, 40 + rnd() * 20, 2, 10 + rnd() * 14); }
    x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(0, 52, S, 12);
    out.concrete = toTex(c);
  }
  {
    const [c, x] = canvas(S, S); noise(x, S, S, '#5a6068', 0.2, 600);
    x.strokeStyle = 'rgba(0,0,0,0.5)'; x.lineWidth = 2;
    x.strokeRect(1, 1, 30, 62); x.strokeRect(33, 1, 30, 62);
    x.fillStyle = 'rgba(255,255,255,0.15)';
    for (const px of [4, 27, 36, 59]) for (const py of [4, 59]) x.fillRect(px, py, 2, 2);
    x.fillStyle = 'rgba(0,0,0,0.4)'; x.fillRect(0, 50, S, 14);
    x.fillStyle = '#c9a227'; for (let i = 0; i < S; i += 8) { x.fillRect(i, 50, 4, 3); }
    out.panel = toTex(c);
  }
  {
    const [c, x] = canvas(S, S); x.fillStyle = '#1d2530'; x.fillRect(0, 0, S, S);
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      const g = (i + j) % 2 ? '#273242' : '#151b24';
      x.fillStyle = g; x.beginPath(); x.moveTo(i * 8, j * 8 + 8); x.lineTo(i * 8 + 4, j * 8); x.lineTo(i * 8 + 8, j * 8 + 8); x.fill();
    }
    out.foam = toTex(c);
  }
  {
    const [c, x] = canvas(S, S); x.fillStyle = '#b8bdb6'; x.fillRect(0, 0, S, S);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      x.fillStyle = `rgb(${200 + rnd() * 20},${205 + rnd() * 20},${198 + rnd() * 20})`;
      x.fillRect(i * 16 + 1, j * 16 + 1, 14, 14);
    }
    for (let i = 0; i < 12; i++) { x.fillStyle = 'rgba(80,90,60,0.25)'; x.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 3, 6 + rnd() * 10); }
    out.tile = toTex(c);
  }
  {
    const [c, x] = canvas(S, S); noise(x, S, S, '#5a3f34', 0.4, 1300);
    for (let i = 0; i < 18; i++) { x.fillStyle = `rgba(${150 + rnd() * 60},${60 + rnd() * 30},20,0.35)`; x.fillRect(rnd() * S, rnd() * S, 3 + rnd() * 8, 3 + rnd() * 12); }
    x.fillStyle = 'rgba(0,0,0,0.35)'; for (let i = 0; i < S; i += 16) x.fillRect(i, 0, 2, S);
    out.rust = toTex(c);
  }
  {
    const [c, x] = canvas(S, S); noise(x, S, S, '#4c5056', 0.25, 700);
    x.fillStyle = 'rgba(0,0,0,0.5)';
    for (let i = 0; i < S; i += 16) { x.fillRect(0, i, S, 1); }
    x.fillStyle = 'rgba(160,30,30,0.6)'; x.fillRect(0, 44, S, 5);
    out.metal = toTex(c);
  }
  return out;
}

// ---------------- 地板與天花板 ----------------
export function makeFloorTextures() {
  const S = 64; const out = {};
  {
    const [c, x] = canvas(S, S); noise(x, S, S, '#4a4a47', 0.35, 1200);
    x.strokeStyle = 'rgba(0,0,0,0.35)'; x.strokeRect(0.5, 0.5, S - 1, S - 1);
    out.concrete = toTex(c);
  }
  {
    const [c, x] = canvas(S, S); x.fillStyle = '#25282b'; x.fillRect(0, 0, S, S);
    x.fillStyle = '#4a5056';
    for (let j = 0; j < S; j += 8) for (let i = 0; i < S; i += 8) { x.fillRect(i, j, 6, 2); x.fillRect(i, j, 2, 6); }
    out.metal = toTex(c);
  }
  {
    const [c, x] = canvas(S, S); x.fillStyle = '#20242c'; x.fillRect(0, 0, S, S);
    for (let i = 0; i < 300; i++) { x.fillStyle = `rgba(255,255,255,${rnd() * 0.06})`; x.fillRect(rnd() * S, rnd() * S, 2, 2); }
    x.fillStyle = 'rgba(0,0,0,0.4)'; x.fillRect(0, 0, S, 1); x.fillRect(0, 0, 1, S);
    out.foam = toTex(c);
  }
  {
    const [c, x] = canvas(S, S); x.fillStyle = '#9ea39c'; x.fillRect(0, 0, S, S);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      x.fillStyle = (i + j) % 2 ? '#c8ccc4' : '#b2b7ae'; x.fillRect(i * 16, j * 16, 15, 15);
    }
    out.tile = toTex(c);
  }
  {
    const [c, x] = canvas(S, S); noise(x, S, S, '#3d2d27', 0.4, 1300);
    x.fillStyle = 'rgba(0,0,0,0.4)'; x.fillRect(0, 31, S, 2); x.fillRect(31, 0, 2, S);
    out.rust = toTex(c);
  }
  {
    const [c, x] = canvas(S, S); noise(x, S, S, '#34373b', 0.25, 600);
    x.strokeStyle = 'rgba(120,140,150,0.35)'; x.strokeRect(2, 2, S - 4, S - 4);
    out.panel = toTex(c);
  }
  {
    const [c, x] = canvas(S, S); noise(x, S, S, '#2b2c2e', 0.2, 500);
    x.fillStyle = 'rgba(0,0,0,0.5)'; for (let i = 0; i < S; i += 16) { x.fillRect(i, 0, 1, S); x.fillRect(0, i, S, 1); }
    out.ceiling = toTex(c);
  }
  return out;
}

// ---------------- 危險條紋 / 收容圈 ----------------
export function makeHazardRing(color = '#e8c33a') {
  const S = 128; const [c, x] = canvas(S, S);
  x.clearRect(0, 0, S, S);
  x.save(); x.translate(S / 2, S / 2);
  for (let a = 0; a < 24; a++) {
    x.fillStyle = a % 2 ? color : '#111';
    x.beginPath(); x.arc(0, 0, 62, (a / 24) * Math.PI * 2, ((a + 1) / 24) * Math.PI * 2); x.arc(0, 0, 52, ((a + 1) / 24) * Math.PI * 2, (a / 24) * Math.PI * 2, true); x.fill();
  }
  x.strokeStyle = color; x.lineWidth = 2; x.beginPath(); x.arc(0, 0, 30, 0, Math.PI * 2); x.stroke();
  x.restore();
  const t = toTex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}

export function makeHazardStripe() {
  const [c, x] = canvas(32, 32);
  for (let i = -32; i < 64; i += 8) { x.fillStyle = '#e8c33a'; x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 4, 0); x.lineTo(i + 36, 32); x.lineTo(i + 32, 32); x.fill(); }
  return toTex(c);
}

// ---------------- 文字類（門牌、看板、紙張）----------------
export function makeTextCanvas(w, h) { return canvas(w, h); }

export function drawDoorTexture(ctx, w, h, label, sub, color, kind) {
  const base = kind === 'cell' ? '#3b3f44' : kind === 'vent' ? '#2a2c2e' : kind === 'heavy' ? '#4a4844' : '#3a3d40';
  ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) { ctx.fillStyle = `rgba(0,0,0,${rnd() * 0.25})`; ctx.fillRect(rnd() * w, rnd() * h, 2, 2); }
  if (kind === 'cell') {
    ctx.fillStyle = '#1a1c1e';
    for (let i = 6; i < w; i += 12) ctx.fillRect(i, 0, 4, h);
    ctx.fillRect(0, h * 0.45, w, 6);
  } else if (kind === 'vent') {
    ctx.fillStyle = '#111';
    for (let j = 10; j < h - 8; j += 8) ctx.fillRect(8, j, w - 16, 4);
    return;
  } else {
    ctx.fillStyle = color; ctx.fillRect(0, 0, w, 8); ctx.fillRect(0, h - 10, w, 10);
    if (kind === 'heavy') {
      ctx.fillStyle = '#e8c33a';
      for (let i = -h; i < w; i += 16) { ctx.save(); ctx.beginPath(); ctx.rect(0, h - 34, w, 22); ctx.clip(); ctx.beginPath(); ctx.moveTo(i, h - 12); ctx.lineTo(i + 8, h - 12); ctx.lineTo(i + 30, h - 34); ctx.lineTo(i + 22, h - 34); ctx.fill(); ctx.restore(); }
    }
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(w * 0.1, h * 0.18, w * 0.8, h * 0.26);
    ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `bold ${Math.floor(h * 0.08)}px sans-serif`;
    ctx.fillText(label, w / 2, h * 0.27);
    if (sub) { ctx.fillStyle = '#ddd'; ctx.font = `${Math.floor(h * 0.05)}px sans-serif`; ctx.fillText(sub, w / 2, h * 0.37); }
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(w / 2 - 1, h * 0.48, 2, h * 0.4);
  }
}

export function drawSign(ctx, w, h, text, opts = {}) {
  ctx.fillStyle = opts.bg || (opts.electronic ? '#06140c' : '#202224'); ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = opts.border || (opts.electronic ? '#2fa86a' : '#888'); ctx.lineWidth = 3; ctx.strokeRect(2, 2, w - 4, h - 4);
  ctx.fillStyle = opts.color || (opts.electronic ? '#6dffb0' : '#e8e8e0');
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  let fs = Math.floor(h * 0.5);
  ctx.font = `bold ${fs}px sans-serif`;
  while (ctx.measureText(text).width > w * 0.9 && fs > 8) { fs -= 2; ctx.font = `bold ${fs}px sans-serif`; }
  ctx.fillText(text, w / 2, h / 2 + 2);
  if (opts.glitch) {
    for (let i = 0; i < 6; i++) { ctx.fillStyle = `rgba(255,255,255,${0.2 + rnd() * 0.4})`; ctx.fillRect(rnd() * w, rnd() * h, rnd() * w * 0.4, 2); }
  }
}

export function makePaperTexture(seedText = '') {
  const [c, x] = canvas(32, 40);
  x.fillStyle = '#e8e2d0'; x.fillRect(0, 0, 32, 40);
  x.fillStyle = '#555';
  for (let j = 6; j < 36; j += 4) x.fillRect(4, j, 14 + rnd() * 10, 1);
  if (seedText) { x.fillStyle = '#a02020'; x.fillRect(22, 3, 7, 4); }
  return toTex(c);
}

export function makeCrossTexture() {
  const [c, x] = canvas(16, 16);
  x.fillStyle = '#eee'; x.fillRect(0, 0, 16, 16);
  x.fillStyle = '#d02020'; x.fillRect(6, 2, 4, 12); x.fillRect(2, 6, 12, 4);
  return toTex(c);
}

export function makeGlyphTexture(ch) {
  const [c, x] = canvas(32, 32);
  x.clearRect(0, 0, 32, 32);
  x.fillStyle = '#ffffff'; x.font = 'bold 26px monospace'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(ch, 16, 17);
  const t = toTex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}

export function makeGlowTexture(color = '#ffffff') {
  const [c, x] = canvas(32, 32);
  const g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, color); g.addColorStop(0.4, color + '88'); g.addColorStop(1, color + '00');
  x.fillStyle = g; x.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function makeSparkTexture() {
  const [c, x] = canvas(32, 32);
  x.strokeStyle = '#bfe6ff'; x.lineWidth = 2; x.beginPath();
  let px = 16, py = 2; x.moveTo(px, py);
  for (let i = 0; i < 6; i++) { px += (rnd() - 0.5) * 14; py += 5; x.lineTo(Math.max(2, Math.min(30, px)), py); }
  x.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function makeFloorStencil(text, color = '#e8e2d0') {
  const [c, x] = canvas(64, 32);
  x.clearRect(0, 0, 64, 32);
  x.fillStyle = color; x.globalAlpha = 0.8; x.font = 'bold 20px monospace'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, 32, 17);
  const t = toTex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}
