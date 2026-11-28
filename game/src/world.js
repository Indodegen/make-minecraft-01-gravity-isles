// The isles themselves: a chunked voxel grid, deterministic terrain, trees, a
// lake, the mirrored sky isle, and face-culled chunk meshes.
//
// Storage is one flat byte array per 16x16 chunk column, indexed
// (y * 16 + lz) * 16 + lx, so a block lookup is arithmetic and an array read.
// Geometry is rebuilt per chunk, and only when a block inside it changes.

import { CFG, FACE_SHADE } from './config.js';
import {
  AIR, BLOCKS, blockDef, isLiquid, MOSSWEED, LOAM, SLATE, BARKWOOD, FANLEAF,
  GLOWSHARD, NIGHTSOIL, AQUAREED, FACE_TILE_SLOT,
} from './blocks.js';
import { mulberry32, fbm2, ridge2, clamp, smoothstep, warp2 } from './noise.js';
import { buildAtlasTexture, tileUV } from './textures.js';

// Six faces in the order +x, -x, +y, -y, +z, -z. Each corner list is wound so
// the two triangles face out of the block.
const FACES = [
  { dir: [1, 0, 0], corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], normal: [1, 0, 0] },
  { dir: [-1, 0, 0], corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], normal: [-1, 0, 0] },
  { dir: [0, 1, 0], corners: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]], normal: [0, 1, 0] },
  { dir: [0, -1, 0], corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], normal: [0, -1, 0] },
  { dir: [0, 0, 1], corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], normal: [0, 0, 1] },
  { dir: [0, 0, -1], corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], normal: [0, 0, -1] },
];

const FACE_UV = [[0, 0], [1, 0], [1, 1], [0, 1]];

function chunkKey(cx, cz) {
  return `${cx},${cz}`;
}

// A stable per-block value in 0..99, used only to jitter the face colour so a
// large wall of one material still has a visible grain.
function hashBlock(x, y, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 1103515245) ^ Math.imul(z, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

export class World {
  constructor(scene, seed, THREE) {
    this.scene = scene;
    this.THREE = THREE;
    this.seed = seed;
    this.group = new THREE.Group();
    this.group.name = 'isles';
    scene.add(this.group);

    this.chunks = new Map();
    this.meshes = new Map();
    this.dirty = new Set();
    this.width = CFG.width;
    this.depth = CFG.depth;
    this.height = CFG.height;
    this.chunkSize = CFG.chunk;
    this.cxCount = Math.ceil(this.width / this.chunkSize);
    this.czCount = Math.ceil(this.depth / this.chunkSize);
    // Per-column height tables, filled while the terrain is generated: the top
    // solid cell of the ground isle and the lowest solid cell of the sky isle.
    this.surface = new Int16Array(this.width * this.depth).fill(-1);
    this.ceil = new Int16Array(this.width * this.depth).fill(-1);

    const atlas = buildAtlasTexture(THREE);
    this.atlas = atlas;
    // One texture, vertex colours for shading, so every chunk shares a material
    // and Three has one program to compile.
    this.matSolid = new THREE.MeshLambertMaterial({ map: atlas, vertexColors: true });
    this.matWater = new THREE.MeshLambertMaterial({
      map: atlas, color: 0x8ff2ea, transparent: true, opacity: 0.66,
      depthWrite: false, side: THREE.DoubleSide,
    });

    this.groundCenter = { x: 48, z: 50 };
    this.skyCenter = { x: 51, z: 46 };
    this.lake = { x: 62, z: 37, r: 13 };

    this.crystalSpots = [];
    this.wellSpots = [];

    // Order matters: terrain first, then the props read its height tables, then
    // one mesh build for the finished world.
    this.generate();
    this.pickShardSpots();
    this.pickWellSpots();
    this.buildAllMeshes();
  }

  // ---------- terrain shape ----------

  // Two radial masks with a noisy edge: 1 at the centre, 0 at the rim, minus a
  // wobble so the island's silhouette is ragged instead of a drawn circle.
  groundField(x, z) {
    const dx = (x - this.groundCenter.x) / CFG.groundRadius;
    const dz = (z - this.groundCenter.z) / CFG.groundRadius;
    const wobble = (fbm2(x * 0.06, z * 0.06, this.seed + 3, 3) - 0.5) * 0.34;
    return 1 - Math.hypot(dx, dz) + wobble;
  }

  skyField(x, z) {
    const dx = (x - this.skyCenter.x) / CFG.skyRadius;
    const dz = (z - this.skyCenter.z) / CFG.skyRadius;
    const wobble = (fbm2(x * 0.07 + 13, z * 0.07 - 9, this.seed + 57, 3) - 0.5) * 0.4;
    return 1 - Math.hypot(dx, dz) + wobble;
  }

  // Distance to the lake centre, measured through the warped shore. Terrain and
  // water fill both use it, so the basin and the waterline always agree.
  lakeDistAt(x, z) {
    const w = warp2(x, z, this.seed + 71, 5.5);
    return Math.hypot(w.x - this.lake.x, w.z - this.lake.z);
  }

  groundHeightAt(x, z) {
    const field = this.groundField(x, z);
    // The rim rolls down a little before the cliff starts, so the island top
    // meets its edge as a shoulder instead of a table saw cut.
    const inland = smoothstep(0.04, 0.5, field);
    let h = 41.5
      + fbm2(x * 0.045, z * 0.045, this.seed + 5, 4) * 6.5
      + fbm2(x * 0.13, z * 0.13, this.seed + 13, 2) * 1.8
      // A few soft ridges inland give the isle a spine to walk along and a
      // reason to build a stair, without raising the shore above the sea.
      + ridge2(x * 0.032, z * 0.032, this.seed + 101, 2) * inland * 2.6
      + inland * 2.2;
    const lakeDist = this.lakeDistAt(x, z);
    if (lakeDist < this.lake.r) {
      // A wide bowl, not a cone: the whole basin sits below the waterline so the
      // lake is water you can see across, and the rim meets the beach.
      const t = 1 - lakeDist / this.lake.r;
      const floor = CFG.sea - 1 - Math.round(t * 6);
      h = Math.min(h, floor);
    }
    h -= (1 - inland) * 1.8;
    h = Math.round(h);
    // A flat shelf two courses above the waterline rings the lake: the shore is
    // a beach you can walk and build a jetty from, not a noise slope that steps
    // straight from dry land into deep water.
    if (lakeDist >= this.lake.r && lakeDist < this.lake.r + 8) h = CFG.sea + 2;
    return h;
  }

  // How far an island's body hangs below its walkable top. A floating isle is a
  // lens: a deep keel inland that pinches to a few blocks at the rim. A constant
  // thickness reads as a cut cylinder floating in the sky.
  keelDepth(field, x, z, salt) {
    const inland = smoothstep(0.0, 0.62, field);
    const body = 3 + Math.pow(inland, 1.7) * 15;
    const lump = fbm2(x * 0.17 + salt, z * 0.17, this.seed + salt, 2) * 6 * inland;
    return Math.round(body + lump);
  }

  // The sky isle is its own height field mirrored through CFG.mirror, not a copy
  // of the ground one: it has different noise, so the two silhouettes differ.
  skyBottomAt(x, z) {
    const field = this.skyField(x, z);
    const inland = smoothstep(0.04, 0.5, field);
    let h = 34.5
      + fbm2(x * 0.05 - 7, z * 0.05 + 4, this.seed + 31, 4) * 6.5
      + fbm2(x * 0.11, z * 0.11, this.seed + 43, 2) * 2.0
      + inland * 2.0;
    h += (1 - inland) * 1.6;
    return CFG.mirror - Math.round(h);
  }

  columnIndex(x, z) {
    return x + z * this.width;
  }

  groundSurface(x, z) {
    const i = this.columnIndex(x, z);
    return i >= 0 && i < this.surface.length ? this.surface[i] : -1;
  }

  // The underside of the sky isle is its own kind of floor: the lowest solid
  // cell of a column, which is where a flipped player lands.
  skyCeiling(x, z) {
    const i = this.columnIndex(x, z);
    return i >= 0 && i < this.ceil.length ? this.ceil[i] : -1;
  }

  // ---------- storage ----------

  ensureChunk(cx, cz) {
    const key = chunkKey(cx, cz);
    let data = this.chunks.get(key);
    if (!data) {
      data = new Uint8Array(this.chunkSize * this.chunkSize * this.height);
      this.chunks.set(key, data);
    }
    return data;
  }

  getBlock(x, y, z) {
    if (y < 0 || y >= this.height || x < 0 || z < 0 || x >= this.width || z >= this.depth) return AIR;
    const cx = Math.floor(x / this.chunkSize);
    const cz = Math.floor(z / this.chunkSize);
    const data = this.chunks.get(chunkKey(cx, cz));
    if (!data) return AIR;
    const lx = x - cx * this.chunkSize;
    const lz = z - cz * this.chunkSize;
    return data[(y * this.chunkSize + lz) * this.chunkSize + lx];
  }

  rawSet(x, y, z, id) {
    if (y < 0 || y >= this.height || x < 0 || z < 0 || x >= this.width || z >= this.depth) return;
    const cx = Math.floor(x / this.chunkSize);
    const cz = Math.floor(z / this.chunkSize);
    const data = this.ensureChunk(cx, cz);
    const lx = x - cx * this.chunkSize;
    const lz = z - cz * this.chunkSize;
    data[(y * this.chunkSize + lz) * this.chunkSize + lx] = id;
  }

  // A player edit: writes the block and queues every chunk whose visible faces
  // can change, including a neighbour when the cell sits on a chunk seam.
  setBlock(x, y, z, id) {
    if (y < 0 || y >= this.height || x < 0 || z < 0 || x >= this.width || z >= this.depth) return false;
    if (this.getBlock(x, y, z) === id) return false;
    const cx = Math.floor(x / this.chunkSize);
    const cz = Math.floor(z / this.chunkSize);
    this.rawSet(x, y, z, id);
    this.markDirty(cx, cz);
    const lx = x - cx * this.chunkSize;
    const lz = z - cz * this.chunkSize;
    if (lx === 0) this.markDirty(cx - 1, cz);
    if (lx === this.chunkSize - 1) this.markDirty(cx + 1, cz);
    if (lz === 0) this.markDirty(cx, cz - 1);
    if (lz === this.chunkSize - 1) this.markDirty(cx, cz + 1);
    return true;
  }

  markDirty(cx, cz) {
    if (cx < 0 || cz < 0 || cx >= this.cxCount || cz >= this.czCount) return;
    this.dirty.add(chunkKey(cx, cz));
  }

  flush() {
    // Drain one key at a time: a rebuild may mark another chunk, and the frame
    // should still end with every dirty chunk built.
    while (this.dirty.size) {
      const key = this.dirty.values().next().value;
      this.dirty.delete(key);
      const [cx, cz] = key.split(',').map(Number);
      this.buildChunk(cx, cz);
    }
  }

  solid(x, y, z) {
    return blockDef(this.getBlock(x, y, z)).solid;
  }

  // What a mining ray may hit: solid rock, never water.
  targetable(x, y, z) {
    const def = blockDef(this.getBlock(x, y, z));
    return def.solid && !def.liquid;
  }

  inWater(x, y, z) {
    return isLiquid(this.getBlock(x, y, z));
  }

  isAir(x, y, z) {
    return this.getBlock(x, y, z) === AIR;
  }

  // ---------- generation ----------

  generate() {
    const rng = mulberry32(this.seed ^ 0x51ed270b);

    for (let z = 0; z < this.depth; z++) {
      for (let x = 0; x < this.width; x++) {
        const i = this.columnIndex(x, z);

        // The ground isle: a moss-and-soil cap over a slate keel, with water
        // only in the lake basin.
        const field = this.groundField(x, z);
        if (field > 0) {
          const h = clamp(this.groundHeightAt(x, z), 8, CFG.height - 2);
          this.surface[i] = h;
          const bottom = Math.max(1, h - this.keelDepth(field, x, z, 71));
          for (let y = bottom; y <= h; y++) {
            let id = SLATE;
            if (y === h) id = h <= CFG.sea - 1 ? LOAM : MOSSWEED;
            else if (y > h - 4) id = LOAM;
            this.rawSet(x, y, z, id);
          }
          // Water belongs to the lake basin only. Filling every rim column that
          // dips below sea level rings the whole isle in a swimming-pool moat.
          if (h < CFG.sea && this.lakeDistAt(x, z) < this.lake.r + 1.5) {
            for (let y = h + 1; y <= CFG.sea; y++) this.rawSet(x, y, z, AQUAREED);
          }
        }

        // The sky isle: the same lens mirrored, so its body swells upward from
        // the walkable underside, thin at the rim and deep at the heart.
        const sfield = this.skyField(x, z);
        if (sfield > 0) {
          const cb = clamp(this.skyBottomAt(x, z), 6, CFG.height - 2);
          this.ceil[i] = cb;
          const top = Math.min(CFG.height - 1, cb + this.keelDepth(sfield, x, z, 83));
          for (let y = cb; y <= top; y++) {
            let id = SLATE;
            // Two courses of Nightsoil make the sky isle's underside its own
            // place: purple, seam-lit, unmistakably not the ground island.
            if (y < cb + 2) id = NIGHTSOIL;
            else if (y < cb + 4) id = LOAM;
            this.rawSet(x, y, z, id);
          }
        }
      }
    }

    this.growTrees(rng);
    this.seedCrystalSpires(rng);
  }

  growTrees(rng) {
    let planted = 0;
    for (let attempt = 0; attempt < 420 && planted < 30; attempt++) {
      const x = 8 + Math.floor(rng() * (this.width - 16));
      const z = 8 + Math.floor(rng() * (this.depth - 16));
      if (this.groundField(x, z) < 0.34) continue;
      const h = this.groundSurface(x, z);
      if (h < CFG.sea + 2) continue;
      if (Math.hypot(x - this.lake.x, z - this.lake.z) < this.lake.r + 2) continue;
      if (this.getBlock(x, h + 1, z) !== AIR) continue;

      // Keep trunks apart: two trees grown through each other read as one
      // shapeless canopy and hide the trunk that the player wants barkwood from.
      let clear = true;
      for (let dx = -2; dx <= 2 && clear; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          if (this.getBlock(x + dx, h + 1, z + dz) === BARKWOOD) { clear = false; break; }
        }
      }
      if (!clear) continue;

      const trunk = 4 + Math.floor(rng() * 3);
      for (let k = 1; k <= trunk; k++) this.rawSet(x, h + k, z, BARKWOOD);
      const topY = h + trunk;
      for (let dy = -1; dy <= 2; dy++) {
        const r = dy === 2 ? 1 : 2;
        for (let dx = -r; dx <= r; dx++) {
          for (let dz = -r; dz <= r; dz++) {
            // Clip the corners of the widest layers so the canopy is a blob,
            // not a cube, without needing a second shape.
            if (Math.abs(dx) === r && Math.abs(dz) === r && rng() < 0.55) continue;
            const bx = x + dx;
            const by = topY + dy;
            const bz = z + dz;
            if (this.getBlock(bx, by, bz) === AIR) this.rawSet(bx, by, bz, FANLEAF);
          }
        }
      }
      planted++;
    }
  }

  // Small embedded glowshard outcrops on both isles make the collectible shards
  // feel like they belong to the world rather than like objects dropped on it.
  seedCrystalSpires(rng) {
    for (let attempt = 0; attempt < 160; attempt++) {
      const x = 8 + Math.floor(rng() * (this.width - 16));
      const z = 8 + Math.floor(rng() * (this.depth - 16));
      if (this.groundField(x, z) < 0.2) continue;
      const h = this.groundSurface(x, z);
      if (h < CFG.sea + 1 || this.getBlock(x, h + 1, z) !== AIR) continue;
      if (rng() < 0.5) continue;
      this.rawSet(x, h + 1, z, GLOWSHARD);
      if (rng() < 0.45) this.rawSet(x, h + 2, z, GLOWSHARD);
    }
    for (let attempt = 0; attempt < 120; attempt++) {
      const x = 8 + Math.floor(rng() * (this.width - 16));
      const z = 8 + Math.floor(rng() * (this.depth - 16));
      if (this.skyField(x, z) < 0.2) continue;
      const cb = this.ceil[this.columnIndex(x, z)];
      if (cb < 1) continue;
      if (rng() < 0.55) continue;
      this.rawSet(x, cb, z, GLOWSHARD);
      if (rng() < 0.3) this.rawSet(x, cb - 1, z, GLOWSHARD);
    }
  }

  // Carve headroom above a point on the ground isle, so a shard or a well is
  // never buried inside a tree that grew after the terrain.
  clearAbove(x, y, z, radius = 1, height = 3) {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dy = 1; dy <= height; dy++) {
          const b = this.getBlock(x + dx, y + dy, z + dz);
          if (b !== AIR && b !== AQUAREED) this.rawSet(x + dx, y + dy, z + dz, AIR);
        }
      }
    }
  }

  // The sky isle's mirror of clearAbove: clear the air *below* its floor.
  clearBelow(x, y, z, radius = 1, height = 3) {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dy = 1; dy <= height; dy++) {
          const b = this.getBlock(x + dx, y - dy, z + dz);
          if (b !== AIR && b !== AQUAREED) this.rawSet(x + dx, y - dy, z + dz, AIR);
        }
      }
    }
  }

  // Four shards on each isle, on opposite quadrants, each with headroom. The
  // fallback ring means a seed with a short isle still has all eight.
  pickShardSpots() {
    const ground = [];
    for (let q = 0; q < 4; q++) {
      const angle = q * (Math.PI / 2) + 0.55;
      let found = null;
      for (let r = 14; r <= 27; r += 1) {
        const x = Math.round(this.groundCenter.x + Math.cos(angle) * r);
        const z = Math.round(this.groundCenter.z + Math.sin(angle) * r);
        if (x < 4 || z < 4 || x >= this.width - 4 || z >= this.depth - 4) continue;
        if (this.groundField(x, z) < 0.3) continue;
        const h = this.groundSurface(x, z);
        if (h < CFG.sea + 1) continue;
        if (this.getBlock(x, h + 1, z) !== AIR) continue;
        if (this.getBlock(x, h + 2, z) !== AIR) continue;
        found = { x, y: h + 1.45, z };
        break;
      }
      if (found) ground.push(found);
    }
    while (ground.length < 4) {
      const a = ground.length * 1.7;
      const x = Math.round(this.groundCenter.x + Math.cos(a) * 10);
      const z = Math.round(this.groundCenter.z + Math.sin(a) * 10);
      const h = this.groundSurface(x, z);
      ground.push({ x, y: (h > 0 ? h : CFG.sea) + 1.45, z });
    }
    ground.forEach((p, i) => {
      this.clearAbove(p.x, Math.floor(p.y - 1), p.z, 0, 3);
      this.crystalSpots.push({ ...p, island: 'ground', idx: i });
    });

    const sky = [];
    for (let q = 0; q < 4; q++) {
      const angle = q * (Math.PI / 2) + 1.15;
      let found = null;
      for (let r = 9; r <= 24; r += 1) {
        const x = Math.round(this.skyCenter.x + Math.cos(angle) * r);
        const z = Math.round(this.skyCenter.z + Math.sin(angle) * r);
        if (x < 4 || z < 4 || x >= this.width - 4 || z >= this.depth - 4) continue;
        if (this.skyField(x, z) < 0.28) continue;
        const cb = this.ceil[this.columnIndex(x, z)];
        if (cb < 8) continue;
        if (this.getBlock(x, cb - 1, z) !== AIR) continue;
        if (this.getBlock(x, cb - 2, z) !== AIR) continue;
        found = { x, y: cb - 1.45, z };
        break;
      }
      if (found) sky.push(found);
    }
    while (sky.length < 4) {
      const a = sky.length * 1.6 + 0.4;
      const x = Math.round(this.skyCenter.x + Math.cos(a) * 8);
      const z = Math.round(this.skyCenter.z + Math.sin(a) * 8);
      const cb = this.ceil[this.columnIndex(x, z)] > 0 ? this.ceil[this.columnIndex(x, z)] : 88;
      sky.push({ x, y: cb - 1.45, z });
    }
    sky.forEach((p, i) => {
      this.clearBelow(p.x, Math.ceil(p.y + 1), p.z, 0, 3);
      this.crystalSpots.push({ ...p, island: 'sky', idx: i });
    });
  }

  // Two wells per isle, near the middle where the player will cross them, each
  // on flat ground with the air above (or below) it cleared.
  pickWellSpots() {
    for (const angle of [0.35, 2.55]) {
      let px = Math.round(this.groundCenter.x + Math.cos(angle) * 8);
      let pz = Math.round(this.groundCenter.z + Math.sin(angle) * 8);
      let h = this.groundSurface(px, pz);
      if (h < CFG.sea) {
        px = this.groundCenter.x;
        pz = this.groundCenter.z;
        h = this.groundSurface(px, pz);
      }
      this.clearAbove(px, h, pz, 1, 4);
      this.wellSpots.push({ x: px + 0.5, y: h + 1.02, z: pz + 0.5, island: 'ground' });
    }
    for (const angle of [1.9, 4.4]) {
      let px = Math.round(this.skyCenter.x + Math.cos(angle) * 8);
      let pz = Math.round(this.skyCenter.z + Math.sin(angle) * 8);
      let cb = this.ceil[this.columnIndex(px, pz)];
      if (cb < 8) {
        px = this.skyCenter.x;
        pz = this.skyCenter.z;
        cb = this.ceil[this.columnIndex(px, pz)] || 88;
      }
      this.clearBelow(px, cb, pz, 1, 4);
      this.wellSpots.push({ x: px + 0.5, y: cb - 0.02, z: pz + 0.5, island: 'sky' });
    }
  }

  // The player starts on the ground isle, at the nearest dry column to its
  // centre with two cells of headroom.
  findSpawn() {
    const c = this.groundCenter;
    const fallbackHeight = this.groundSurface(c.x, c.z);
    for (let r = 0; r < 16; r++) {
      for (let a = 0; a < 8; a++) {
        const x = Math.round(c.x + Math.cos(a * 0.785) * r);
        const z = Math.round(c.z + Math.sin(a * 0.785) * r);
        const h = this.groundSurface(x, z);
        if (h > CFG.sea + 1 && this.getBlock(x, h + 1, z) === AIR && this.getBlock(x, h + 2, z) === AIR) {
          return { x: x + 0.5, y: h + 1.02, z: z + 0.5 };
        }
      }
    }
    return { x: c.x + 0.5, y: (fallbackHeight > 0 ? fallbackHeight : CFG.sea) + 2, z: c.z + 0.5 };
  }

  // ---------- meshing ----------

  buildAllMeshes() {
    for (let cz = 0; cz < this.czCount; cz++) {
      for (let cx = 0; cx < this.cxCount; cx++) this.buildChunk(cx, cz);
    }
  }

  buildChunk(cx, cz) {
    const key = chunkKey(cx, cz);
    const data = this.chunks.get(key);
    const old = this.meshes.get(key);
    if (old) {
      for (const mesh of [old.solid, old.water]) {
        if (!mesh) continue;
        this.group.remove(mesh);
        mesh.geometry.dispose();
      }
      this.meshes.delete(key);
    }
    if (!data) return;

    const entry = { solid: null, water: null };
    const solid = this.buildGeometry(cx, cz, data, false);
    const water = this.buildGeometry(cx, cz, data, true);
    if (solid) {
      const mesh = new this.THREE.Mesh(solid, this.matSolid);
      mesh.position.set(cx * this.chunkSize, 0, cz * this.chunkSize);
      // A chunk never moves, so its matrix is built once.
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.group.add(mesh);
      entry.solid = mesh;
    }
    if (water) {
      const mesh = new this.THREE.Mesh(water, this.matWater);
      mesh.position.set(cx * this.chunkSize, 0, cz * this.chunkSize);
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      mesh.renderOrder = 2;
      this.group.add(mesh);
      entry.water = mesh;
    }
    if (entry.solid || entry.water) this.meshes.set(key, entry);
  }

  buildGeometry(cx, cz, data, liquidPass) {
    const THREE = this.THREE;
    const size = this.chunkSize;
    const baseX = cx * size;
    const baseZ = cz * size;
    // Most neighbour lookups land inside this chunk, where the raw byte array
    // answers without a Map lookup and a string key. Only the rim cells pay for
    // the general getBlock path.
    const sample = (lx, ly, lz) => (
      ly >= 0 && ly < this.height && lx >= 0 && lx < size && lz >= 0 && lz < size
        ? data[(ly * size + lz) * size + lx]
        : this.getBlock(baseX + lx, ly, baseZ + lz)
    );
    const positions = [];
    const normals = [];
    const uvs = [];
    const colors = [];
    const indices = [];
    let vertexCount = 0;

    for (let y = 0; y < this.height; y++) {
      for (let z = 0; z < size; z++) {
        for (let x = 0; x < size; x++) {
          const id = data[(y * size + z) * size + x];
          if (id === AIR) continue;
          const def = BLOCKS[id];
          if (!def || def.liquid !== liquidPass) continue;
          const wx = baseX + x;
          const wz = baseZ + z;

          for (let f = 0; f < 6; f++) {
            const face = FACES[f];
            const neighbor = sample(x + face.dir[0], y + face.dir[1], z + face.dir[2]);
            // Rock hides its face against rock and water; water draws only
            // where it touches air, so a lake is a surface, not a solid body.
            if (liquidPass) {
              if (neighbor !== AIR) continue;
            } else if (neighbor !== AIR && neighbor !== AQUAREED) {
              continue;
            }
            const uv = tileUV(def.tiles[FACE_TILE_SLOT[f]]);
            const jitter = 0.93 + (hashBlock(wx, y, wz) % 100) / 100 * 0.1;
            let r = jitter * FACE_SHADE[f];
            let g = r;
            let b = r;
            if (def.glow > 0) {
              // A glowing block is lifted towards its own colour: the shard's
              // cyan and the nightsoil's violet, not a flat grey boost.
              const boost = 1 + def.glow * 0.55;
              r *= boost * 0.92;
              g *= boost;
              b *= boost;
            }
            for (let v = 0; v < 4; v++) {
              const c = face.corners[v];
              positions.push(x + c[0], y + c[1], z + c[2]);
              normals.push(face.normal[0], face.normal[1], face.normal[2]);
              const u = FACE_UV[v][0];
              const vv = FACE_UV[v][1];
              uvs.push(u === 0 ? uv.u0 : uv.u1, vv === 0 ? uv.v0 : uv.v1);
              colors.push(r, g, b);
            }
            indices.push(vertexCount, vertexCount + 1, vertexCount + 2, vertexCount, vertexCount + 2, vertexCount + 3);
            vertexCount += 4;
          }
        }
      }
    }

    if (!vertexCount) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeBoundingSphere();
    return geo;
  }

  dispose() {
    for (const entry of this.meshes.values()) {
      for (const mesh of [entry.solid, entry.water]) {
        if (!mesh) continue;
        this.group.remove(mesh);
        mesh.geometry.dispose();
      }
    }
    this.meshes.clear();
    this.scene.remove(this.group);
    this.matSolid.dispose();
    this.matWater.dispose();
    this.atlas.dispose();
  }
}
