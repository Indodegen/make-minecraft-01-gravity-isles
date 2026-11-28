// GRAVITY ISLES — shared tuning. One file holds every number that decides how
// the isles feel: the slab the world lives in, how hard gravity pulls, how long
// a jump is forgiven, and how close the body must come to a shard or a well.
//
// The world is a fixed slab of voxels with a green ground isle low down and a
// mirrored sky isle hanging above it, so a flip always lands on something.

export const CFG = {
  // ---------- the slab ----------
  width: 96,
  depth: 96,
  height: 128,
  chunk: 16,
  sea: 40,
  // The sky isle's walkable underside sits at mirror minus its own height
  // field, so a lower mirror pulls both isles into one frame without crowding
  // them. 112 leaves a ~20 block gap: one wide shot holds both isles, and the
  // ground wells stay visible from the sky isle's rim.
  mirror: 112,
  groundRadius: 37,
  skyRadius: 31,

  // ---------- motion ----------
  gravity: 25,
  jump: 8.6,
  walk: 5.3,
  sprint: 7.1,
  terminal: 27,
  reach: 6,
  // A frame longer than this is a stall (tab switch, first paint), not a step
  // of physics. Both the loop and the body clamp to it so a hitch cannot teleport
  // the player through a wall.
  maxFrame: 0.05,
  // How long after stepping off a ledge a jump still counts, and how long a jump
  // pressed just before landing is remembered. Kept here so the feel of the
  // controls is tuned in one place.
  coyote: 0.12,
  jumpBuffer: 0.14,

  // ---------- hands ----------
  // Holding a mouse button keeps working at this cadence. A single click still
  // acts on the first frame; the repeat only saves a player from click-spamming
  // a whole bridge or a whole trench.
  repeatMine: 0.19,
  repeatPlace: 0.22,
  // How close the body's centre must come to a shard and to a well, and how far
  // up a placed block starts earning the sky bonus. A well fires inside
  // wellTriggerReach and re-arms only after wellResetReach, so standing on one
  // flips gravity once instead of every frame.
  crystalReach: 1.9,
  wellTriggerReach: 2.0,
  wellResetReach: 2.7,
  skyBonusY: 56,
  // The target marker fades out towards the edge of the reach, so a block at
  // the limit of the arm reads as far away rather than as certain.
  markerNear: 1.4,

  // ---------- the void ----------
  // Y bounds of empty sky. Falling past either one ends the run; the margin
  // above the slab is generous so a flipped player can arc over the sky isle.
  voidBelow: -8,
  voidAbove: 12,

  // ---------- feel ----------
  // Blocks walked between footstep voices, and how often the HUD is refreshed.
  stepStride: 2.25,
  hudInterval: 0.1,
  playerHalfX: 0.3,
  playerHalfY: 0.85,
  eyeAboveFeet: 0.62,
};

export const TOTAL_CRYSTALS = 8;
export const CRYSTALS_PER_ISLAND = 4;
// Every block set above skyBonusY pays this on top of the one point a block is
// worth, which is what makes a build that spans both isles the better build.
export const SKY_BONUS = 2;

// Directional shading per face index used by the mesher, in the order
// +x, -x, +y, -y, +z, -z. The underside of an overhang is darkest, which is
// what gives the sky isle's ceiling its weight.
export const FACE_SHADE = [0.72, 0.58, 1.0, 0.5, 0.84, 0.78];
