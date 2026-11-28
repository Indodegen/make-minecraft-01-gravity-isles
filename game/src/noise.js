// Deterministic randomness and smooth noise. Everything either isle generates
// comes from here, so one seed always rebuilds exactly the same place, and the
// staged screenshots can be captured again on any machine.

// Mulberry32: a small, fast, seedable PRNG. The whole tree budget of the ground
// isle is decided by one of these, so it needs to be portable and boring.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Position-hash noise: no state, so any lattice point can be asked for its value
// in any order. That is what lets the terrain be sampled in columns while the
// trees and spires use a separate seeded stream.
export function hash2(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function hash3(x, y, z, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 1103515245) ^ Math.imul(z | 0, 668265263) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Value noise on an integer lattice, smoothly interpolated: cheap hills with no
// grid lines at the cell size.
export function noise2(x, y, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const tx = smooth(x - xi);
  const ty = smooth(y - yi);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  const top = lerp(a, b, tx);
  const bottom = lerp(c, d, tx);
  return lerp(top, bottom, ty);
}

// Layered noise in 0..1, good for soft hills that still have a far shape.
export function fbm2(x, y, seed, octaves = 4, lacunarity = 2.03, gain = 0.5) {
  let amp = 1;
  let sum = 0;
  let norm = 0;
  let fx = x;
  let fy = y;
  for (let i = 0; i < octaves; i++) {
    sum += noise2(fx, fy, seed + i * 97) * amp;
    norm += amp;
    amp *= gain;
    fx *= lacunarity;
    fy *= lacunarity;
  }
  return sum / norm;
}

// Ridged noise: the noise folded about its middle, so crests become thin lines
// instead of round bumps. It gives the ground isle a spine to walk along.
export function ridge2(x, y, seed, octaves = 3) {
  let amp = 1;
  let sum = 0;
  let norm = 0;
  let fx = x;
  let fy = y;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise2(fx, fy, seed + i * 131) * 2 - 1);
    sum += n * n * amp;
    norm += amp;
    amp *= 0.55;
    fx *= 2.1;
    fy *= 2.1;
  }
  return sum / norm;
}

// Domain warp: push the point around by smooth noise before measuring distance
// to it. A perfect circle of a lake reads as a stamped hole; a warped shoreline
// reads as water that found its own edge.
export function warp2(x, z, seed, amount = 2) {
  return {
    x: x + (noise2(x * 0.07, z * 0.07, seed) - 0.5) * amount,
    z: z + (noise2(x * 0.07 + 37, z * 0.07 - 19, seed + 11) - 0.5) * amount,
  };
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Shortest signed angle between two headings, in (-PI, PI]. The HUD uses it to
// point at a shard relative to the way the player is looking.
export function wrapAngle(angle) {
  let a = (angle + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}

// Squared horizontal distance. Every proximity check that only compares squares
// avoids a square root on the hot path.
export function sqDist2d(ax, az, bx, bz) {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

// Full 3D distance for the checks that need the real number: the shard reach and
// the well trigger. Kept beside its 2D sibling so the game loop does not
// open-code the same subtraction four times.
export function dist3d(ax, ay, az, bx, by, bz) {
  const dx = ax - bx;
  const dy = ay - by;
  const dz = az - bz;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

// Hermite step with clamped ends: the terrain's inland mask and the marker fade
// both want a ramp that starts and finishes flat.
export function smoothstep(a, b, v) {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
