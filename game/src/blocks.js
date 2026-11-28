// Block registry. Every block here is the game's own kind, with its own name and
// its own procedurally drawn tiles. Ids are small so a chunk stays a flat byte
// array and a block lookup is an array index.

export const AIR = 0;
export const MOSSWEED = 1;
export const LOAM = 2;
export const SLATE = 3;
export const BARKWOOD = 4;
export const FANLEAF = 5;
export const GLOWSHARD = 6;
export const NIGHTSOIL = 7;
export const AQUAREED = 8;

// tiles: [top, side, bottom], each an index into the texture atlas. The hotbar
// draws its cube icon from the top and side tiles, so a block describes its
// look once, here, and the icon follows without a second table.
export const BLOCKS = [
  { id: AIR, name: 'Air', solid: false, liquid: false, tiles: [0, 0, 0], glow: 0 },
  { id: MOSSWEED, name: 'Mossweed', solid: true, liquid: false, tiles: [0, 1, 2], glow: 0 },
  { id: LOAM, name: 'Loam', solid: true, liquid: false, tiles: [2, 2, 2], glow: 0 },
  { id: SLATE, name: 'Slate', solid: true, liquid: false, tiles: [3, 3, 3], glow: 0 },
  { id: BARKWOOD, name: 'Barkwood', solid: true, liquid: false, tiles: [5, 4, 5], glow: 0 },
  { id: FANLEAF, name: 'Fanleaf', solid: true, liquid: false, tiles: [6, 6, 6], glow: 0 },
  { id: GLOWSHARD, name: 'Glowshard', solid: true, liquid: false, tiles: [7, 7, 7], glow: 0.75 },
  { id: NIGHTSOIL, name: 'Nightsoil', solid: true, liquid: false, tiles: [8, 9, 8], glow: 0.1 },
  { id: AQUAREED, name: 'Aquareed', solid: false, liquid: true, tiles: [10, 10, 10], glow: 0 },
];

// Ids are dense today, but a lookup keeps blockDef honest if a block is ever
// removed or inserted without renumbering the rest.
const BY_ID = new Map(BLOCKS.map((def) => [def.id, def]));

export function blockDef(id) {
  return BY_ID.get(id) || BLOCKS[0];
}

// Small predicates so the world, the mesher and the interaction code agree on
// what a block is without each of them poking at the registry's shape.
export function isSolid(id) {
  return blockDef(id).solid;
}

export function isLiquid(id) {
  return blockDef(id).liquid;
}

export function blockName(id) {
  return blockDef(id).name;
}

// Seven slots: the six ground blocks plus the sky isle's own nightsoil, so a
// build on the ceiling can be made of the material that island is made of.
export const HOTBAR = [MOSSWEED, LOAM, SLATE, BARKWOOD, FANLEAF, GLOWSHARD, NIGHTSOIL];

// [top, side, bottom] slot for each of the six face indices the mesher emits.
// The +y face reads the top tile and the -y face the bottom tile; all four
// sides share the side tile.
export const FACE_TILE_SLOT = [1, 1, 0, 2, 1, 1];

// Which voice a block answers in when it breaks. The registry owns this answer
// too, so a new block is described in one place and the audio layer needs no
// list of its own.
export function soundOf(id) {
  if (id === SLATE || id === NIGHTSOIL || id === GLOWSHARD) return 'stone';
  if (id === BARKWOOD) return 'wood';
  if (id === FANLEAF) return 'leaf';
  return 'loam';
}
