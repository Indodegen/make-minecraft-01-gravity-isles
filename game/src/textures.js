// Every texture in GRAVITY ISLES is drawn here, pixel by pixel, on an offscreen
// canvas. No image file is loaded, so the whole look of the game ships as code
// and the entry carries no borrowed art.

import { mulberry32 } from './noise.js';

const TILE = 32;
const COLS = 4;

// Tint a hex colour by a signed amount, clamped per channel. Every painter uses
// it so no two pixels of a texture are quite the same flat colour.
function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, ((n >> 16) & 255) + amount));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amount));
  const b = Math.max(0, Math.min(255, (n & 255) + amount));
  return `rgb(${r},${g},${b})`;
}

// Paint one tile with a per-pixel function. Returning null skips the pixel, which
// is how a painter leaves the edge treatment to a later pass.
function fillPixels(ctx, x0, y0, fn) {
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const c = fn(x, y);
      if (!c) continue;
      ctx.fillStyle = c;
      ctx.fillRect(x0 + x, y0 + y, 1, 1);
    }
  }
}

// ---------- the ground isle ----------

function mossTop(ctx, ox, oy, rand) {
  const base = '#4fa663';
  const dark = '#347a4b';
  const light = '#78c982';
  fillPixels(ctx, ox, oy, (x, y) => {
    const n = rand();
    const edge = x === 0 || y === 0 || x === TILE - 1 || y === TILE - 1;
    if (edge) return shade(base, -24);
    if (n < 0.045) return light;
    if (n < 0.14) return dark;
    return shade(base, Math.floor((n - 0.5) * 16));
  });
  // Two pale blossoms, so the ground reads as alive and not as static.
  for (let i = 0; i < 2; i++) {
    const x = 5 + Math.floor(rand() * 22);
    const y = 5 + Math.floor(rand() * 22);
    ctx.fillStyle = i % 2 ? '#e8dc94' : '#cdeee2';
    ctx.fillRect(ox + x, oy + y, 1, 1);
    ctx.fillStyle = '#2f6f45';
    ctx.fillRect(ox + x, oy + y + 1, 1, 1);
  }
}

// Gross side: a few rows of green spilling unevenly over the soil, so a ledge
// reads as a cut through the ground rather than as two stacked materials.
function mossSide(ctx, ox, oy, rand) {
  const soil = '#7a5238';
  fillPixels(ctx, ox, oy, (x, y) => {
    const n = rand();
    if (y < 7) {
      const drip = y > 4 && rand() < 0.35;
      if (drip) return shade(soil, Math.floor((n - 0.5) * 18));
      return shade('#4fa663', Math.floor((n - 0.5) * 26));
    }
    if (n < 0.12) return '#5d3b27';
    if (n < 0.22) return '#8e6544';
    return shade(soil, Math.floor((n - 0.5) * 20));
  });
}

function loam(ctx, ox, oy, rand) {
  const base = '#7d5439';
  fillPixels(ctx, ox, oy, (x, y) => {
    const n = rand();
    if (n < 0.06) return '#a57a55';
    if (n < 0.12) return '#5b3a26';
    return shade(base, Math.floor((n - 0.5) * 20));
  });
  // Short grit strokes give the soil a grain direction.
  for (let i = 0; i < 6; i++) {
    const x = Math.floor(rand() * 30);
    const y = Math.floor(rand() * 30);
    ctx.fillStyle = '#8f7059';
    ctx.fillRect(ox + x, oy + y, 2, 1);
    ctx.fillStyle = '#4c3222';
    ctx.fillRect(ox + x, oy + y + 1, 2, 1);
  }
}

function slate(ctx, ox, oy, rand) {
  const base = '#69717f';
  fillPixels(ctx, ox, oy, (x, y) => {
    const n = rand();
    if (n < 0.05) return '#88919f';
    if (n < 0.13) return '#515865';
    return shade(base, Math.floor((n - 0.5) * 14));
  });
  // Diagonal seams make the stone feel fractured rather than merely noisy.
  for (let i = 0; i < 4; i++) {
    let x = Math.floor(rand() * TILE);
    let y = Math.floor(rand() * 12);
    const len = 6 + Math.floor(rand() * 14);
    for (let s = 0; s < len; s++) {
      ctx.fillStyle = '#464c58';
      ctx.fillRect(ox + ((x + s) % TILE), oy + ((y + Math.floor(s / 3)) % TILE), 1, 1);
    }
  }
}

// ---------- trees ----------

function barkSide(ctx, ox, oy, rand) {
  const base = '#6d4828';
  fillPixels(ctx, ox, oy, (x, y) => {
    const stripe = Math.sin(x * 0.9) * 0.5 + rand() * 0.5;
    if (x % 7 === 0) return '#4b2f18';
    if (stripe > 0.68) return '#875c35';
    return shade(base, Math.floor((rand() - 0.5) * 22));
  });
  ctx.fillStyle = '#3f2714';
  ctx.fillRect(ox + 9, oy + 11, 3, 4);
  ctx.fillRect(ox + 22, oy + 22, 2, 3);
}

// A cut trunk: concentric rings with a slight wobble, so a stump or a plank end
// is recognisably the same wood as the bark.
function barkTop(ctx, ox, oy, rand) {
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const d = Math.hypot(x - 15.5, y - 15.5);
      const ring = Math.sin(d * 1.5) > 0.15;
      const n = rand();
      ctx.fillStyle = ring
        ? shade('#a67a45', Math.floor((n - 0.5) * 15))
        : shade('#7c5730', Math.floor((n - 0.5) * 15));
      ctx.fillRect(ox + x, oy + y, 1, 1);
    }
  }
}

function fanleaf(ctx, ox, oy, rand) {
  const base = '#2e7d5b';
  fillPixels(ctx, ox, oy, (x, y) => {
    const n = rand();
    if (n < 0.16) return '#1d5a41';
    if (n < 0.34) return '#47a273';
    if (n < 0.4) return '#6fc48c';
    return shade(base, Math.floor((n - 0.5) * 22));
  });
  for (let i = 0; i < 7; i++) {
    const x = Math.floor(rand() * 28) + 2;
    const y = Math.floor(rand() * 28) + 2;
    ctx.fillStyle = '#8ad59c';
    ctx.fillRect(ox + x, oy + y, 4, 1);
    ctx.fillRect(ox + x + 1, oy + y + 1, 2, 1);
  }
}

// ---------- the sky isle's own materials ----------

function glowshard(ctx, ox, oy, rand) {
  const base = '#3fcfc2';
  fillPixels(ctx, ox, oy, (x, y) => {
    const cx = x - 15.5;
    const cy = y - 15.5;
    // Facets radiate from the centre: bright edges, darker wedges between them.
    const facet = Math.abs(((Math.atan2(cy, cx) / Math.PI) * 4) % 1 - 0.5);
    const n = rand();
    if (facet < 0.14) return '#d8fff8';
    if (facet > 0.4) return shade('#2a8f96', Math.floor((n - 0.5) * 16));
    if (n < 0.1) return '#ffffff';
    return shade(base, Math.floor((n - 0.5) * 30));
  });
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(ox + 10, oy + 8, 2, 6);
  ctx.fillRect(ox + 20, oy + 18, 1, 5);
}

function nightsoil(ctx, ox, oy, rand) {
  const base = '#3c3260';
  fillPixels(ctx, ox, oy, (x, y) => {
    const n = rand();
    if (n < 0.05) return '#b9ffe9';
    if (n < 0.1) return '#6f5aa6';
    if (n < 0.16) return '#271f42';
    return shade(base, Math.floor((n - 0.5) * 18));
  });
  // Slow glowing seams wander across the sky isle's underside.
  for (let i = 0; i < 3; i++) {
    let x = Math.floor(rand() * TILE);
    let y = Math.floor(rand() * TILE);
    for (let s = 0; s < 18; s++) {
      ctx.fillStyle = s % 3 === 0 ? '#7ce7cf' : '#4d8f86';
      ctx.fillRect(ox + x, oy + y, 1, 1);
      x = (x + (rand() < 0.5 ? 1 : 0)) % TILE;
      y = (y + (rand() < 0.6 ? 1 : 0)) % TILE;
    }
  }
}

function nightRock(ctx, ox, oy, rand) {
  const base = '#403a52';
  fillPixels(ctx, ox, oy, (x, y) => {
    const n = rand();
    if (n < 0.07) return '#5d5478';
    if (n < 0.14) return '#2b2639';
    return shade(base, Math.floor((n - 0.5) * 18));
  });
}

// ---------- water and the deep ----------

function aquareed(ctx, ox, oy, rand) {
  const base = '#2a8aa4';
  fillPixels(ctx, ox, oy, (x, y) => {
    const wave = Math.sin((x + y * 0.6) * 0.55) * 0.5 + 0.5;
    const n = rand();
    if (wave > 0.72) return '#59c2cf';
    if (n < 0.08) return '#1d6a83';
    return shade(base, Math.floor((n - 0.5) * 14));
  });
  ctx.fillStyle = 'rgba(200,255,250,0.5)';
  for (let i = 0; i < 4; i++) ctx.fillRect(ox + 2 + i * 7, oy + 9 + (i % 3) * 5, 5, 1);
}

// The keel material: a darker rock than the slate surface, used deep in the body
// of both isles where no light reaches.
function deepstone(ctx, ox, oy, rand) {
  const base = '#4c4a60';
  fillPixels(ctx, ox, oy, (x, y) => {
    const n = rand();
    if (n < 0.1) return '#6b6885';
    if (n < 0.2) return '#353347';
    return shade(base, Math.floor((n - 0.5) * 16));
  });
}

// The 4x4 atlas. Two spare cells repeat a moss top and a slate face so the grid
// is exactly full and no painter writes past the canvas.
const PAINTERS = [
  mossTop, mossSide, loam, slate,
  barkSide, barkTop, fanleaf, glowshard,
  nightsoil, nightRock, aquareed, deepstone,
  mossTop, slate, glowshard, nightRock,
];

let atlasCanvas = null;

// Build the atlas once: 16 tiles of 32px, painted with a fixed per-tile seed so
// the same block looks the same on every run.
export function buildAtlasCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = TILE * COLS;
  canvas.height = TILE * COLS;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  PAINTERS.forEach((paint, i) => {
    const ox = (i % COLS) * TILE;
    const oy = Math.floor(i / COLS) * TILE;
    ctx.fillStyle = '#000';
    ctx.fillRect(ox, oy, TILE, TILE);
    paint(ctx, ox, oy, mulberry32(7331 + i * 977));
  });

  // A hairline of shade around every tile keeps neighbouring blocks apart even
  // where their colours sit close (loam beside mossweed, slate beside nightsoil),
  // so a wall of mixed blocks still reads block by block up close.
  ctx.fillStyle = 'rgba(6, 10, 14, 0.16)';
  for (let i = 0; i < PAINTERS.length; i++) {
    const ox = (i % COLS) * TILE;
    const oy = Math.floor(i / COLS) * TILE;
    ctx.fillRect(ox, oy, TILE, 1);
    ctx.fillRect(ox, oy + TILE - 1, TILE, 1);
    ctx.fillRect(ox, oy, 1, TILE);
    ctx.fillRect(ox + TILE - 1, oy, 1, TILE);
  }
  return canvas;
}

export function atlasSource() {
  if (!atlasCanvas) atlasCanvas = buildAtlasCanvas();
  return atlasCanvas;
}

export function buildAtlasTexture(THREE) {
  const texture = new THREE.CanvasTexture(atlasSource());
  // Nearest filtering, no mipmaps: the blocks are meant to look pixel-drawn,
  // not photographed, and a 4x4 atlas mip would bleed tiles into each other.
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.encoding = THREE.sRGBEncoding;
  texture.needsUpdate = true;
  return texture;
}

// Pixel rectangle of one tile in the atlas. The UV window, the hotbar cube and
// the flat swatch all read it here, so a tile has one definition.
export function tileRect(index) {
  const col = index % COLS;
  const row = Math.floor(index / COLS);
  return { x: col * TILE, y: row * TILE, size: TILE, col, row };
}

// UV window for one tile, inset a hair so neighbouring tiles never bleed in at
// the seams of a chunk.
export function tileUV(index, pad = 0.002) {
  const { col, row } = tileRect(index);
  const u0 = col / COLS + pad;
  const u1 = (col + 1) / COLS - pad;
  const v0 = 1 - (row + 1) / COLS + pad;
  const v1 = 1 - row / COLS - pad;
  return { u0, u1, v0, v1 };
}

// Draw a small isometric cube for the hotbar: its top tile plus its side tile on
// two shaded faces. A flat tile read as a coloured square; a cube reads as the
// thing you are about to place.
export function blockIcon(topIndex, sideIndex, scale = 2) {
  const size = TILE * scale;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const atlas = atlasSource();

  const A = { x: size * 0.06, y: size * 0.28 }; // top-left
  const B = { x: size * 0.5, y: size * 0.06 };  // top
  const C = { x: size * 0.94, y: size * 0.28 }; // top-right
  const D = { x: size * 0.5, y: size * 0.5 };   // centre
  const E = { x: size * 0.06, y: size * 0.72 }; // bottom-left
  const F = { x: size * 0.5, y: size * 0.94 };  // bottom
  const G = { x: size * 0.94, y: size * 0.72 }; // bottom-right

  // Map the unit tile onto the parallelogram p0 -> p1 -> (p1+p2-p0) -> p2, clip
  // to it, draw the tile, then lay a translucent shade over the same shape.
  const face = (index, p0, p1, p2, shadeAmount) => {
    const sx = tileRect(index).x;
    const sy = tileRect(index).y;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p1.x + p2.x - p0.x, p1.y + p2.y - p0.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.closePath();
    ctx.clip();
    ctx.setTransform(
      (p1.x - p0.x) / TILE, (p1.y - p0.y) / TILE,
      (p2.x - p0.x) / TILE, (p2.y - p0.y) / TILE,
      p0.x, p0.y,
    );
    ctx.drawImage(atlas, sx, sy, TILE, TILE, 0, 0, TILE, TILE);
    ctx.restore();
    if (shadeAmount) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.lineTo(p1.x + p2.x - p0.x, p1.y + p2.y - p0.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.closePath();
      ctx.fillStyle = `rgba(4, 8, 14, ${shadeAmount})`;
      ctx.fill();
      ctx.restore();
    }
  };

  face(topIndex, A, B, D, 0);
  face(sideIndex, A, D, E, 0.16);
  face(sideIndex, D, C, F, 0.34);
  return canvas;
}

// A soft radial glow used behind shards, wells and the distant sun. There are
// only a handful of colours in use, so each texture is built once and shared
// instead of allocating a canvas per crystal and per well.
const glowCache = new Map();

export function glowSprite(THREE, color = '#7df5e2') {
  const cached = glowCache.get(color);
  if (cached) return cached;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.2, color);
  g.addColorStop(0.55, 'rgba(80,220,200,0.28)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.encoding = THREE.sRGBEncoding;
  glowCache.set(color, texture);
  return texture;
}
