// Deterministic screenshot staging, reached with ?shot=...&seed=...
// Each scene uses the game's own world, blocks, physics and HUD; nothing is drawn
// by hand outside the engine. Captions are sticky: a capture can take longer than
// a toast lasts, and the pose is held so the body never drifts while capturing.

import { CFG } from './config.js';
import { AIR, AQUAREED, SLATE, BARKWOOD, LOAM, GLOWSHARD } from './blocks.js';

const HALF_Y = CFG.playerHalfY;

// One seed for every shipped scene. The capture tool passes it in the query,
// and this is the fallback when a scene is opened by hand.
export const SHOT_SEED = 20261128;

// Aim the player's view at a world point. Roll is set separately, because the
// ceiling scene needs the camera upside down and this only turns it.
function lookAt(game, eyeY, tx, ty, tz) {
  const p = game.player.pos;
  const dx = tx - p.x;
  const dz = tz - p.z;
  const flat = Math.hypot(dx, dz) || 1;
  game.aim(Math.atan2(-dx, -dz), Math.atan2(ty - eyeY, flat));
}

function openAbove(world, x, h, z, height) {
  for (let up = 1; up <= height; up++) {
    if (world.getBlock(x, h + up, z) !== AIR) return false;
  }
  return true;
}

// Show a plausible run in progress: collect the first N shards without running
// the flip animation, so the camera pose stays stageable.
function clearHarvest(game, count) {
  if (count <= 0) return;
  let taken = 0;
  for (const entity of game.crystals) {
    if (taken >= count) break;
    entity.collected = true;
    game.scene.remove(entity.mesh);
    taken++;
  }
  game.state.crystals = taken;
}

// Put a block only if that cell is empty, counting what the shot built so the
// HUD's BLOCKS SET number matches the world it is showing.
function makeBuilder(world) {
  const stats = { placed: 0 };
  const put = (x, y, z, id) => {
    if (world.getBlock(x, y, z) === id) return;
    if (world.setBlock(x, y, z, id)) stats.placed++;
  };
  return { put, stats };
}

// ---------- mining and building on the ground isle ----------

// A jetty only reads if it starts on dry shore and runs out over open water.
// Walk a ring just outside the lake and keep the driest, most open column whose
// inner neighbours are already under the waterline. The far shore is preferred:
// the deck then crosses the lake towards the island's own hills and trees, which
// gives the camera a backdrop instead of open sky.
function findPierSite(world) {
  const lake = world.lake;
  let ox = lake.x - world.groundCenter.x;
  let oz = lake.z - world.groundCenter.z;
  const olen = Math.hypot(ox, oz) || 1;
  ox /= olen;
  oz /= olen; // island centre -> lake, i.e. the near shore's outward normal
  let best = null;
  for (let a = 0; a < Math.PI * 2; a += 0.04) {
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    if (dx * ox + dz * oz < 0.35) continue; // far shore only
    for (let r = lake.r - 1; r <= lake.r + 8; r += 1) {
      const x = Math.round(lake.x + dx * r);
      const z = Math.round(lake.z + dz * r);
      const h = world.groundSurface(x, z);
      if (h !== CFG.sea + 2) continue; // the flat beach shelf
      if (!openAbove(world, x, h, z, 5)) continue;
      // Count the water the deck would actually cross, rather than trusting a
      // radial distance: the shoreline is warped by noise, so a column a few
      // steps inland can still be beach.
      let water = 0;
      for (let i = 2; i <= 8; i++) {
        const wx = Math.round(x - dx * i);
        const wz = Math.round(z - dz * i);
        if (world.getBlock(wx, CFG.sea, wz) === AQUAREED) water++;
      }
      if (water < 4) continue;
      if (!best || water > best.water) best = { x, z, h, ux: -dx, uz: -dz, water };
      break;
    }
  }
  return best;
}

function stageMine(game) {
  const world = game.world;
  game.startPlaying();
  game.hud.clearToast();
  game.hud.hideHint();

  const site = findPierSite(world) || (() => {
    const cx = Math.round(world.groundCenter.x);
    const cz = Math.round(world.groundCenter.z) - 10;
    return { x: cx, z: cz, h: world.groundSurface(cx, cz), ux: 0, uz: -1 };
  })();

  game.__site = site; // dev probe hook: the capture tool can print the chosen shore
  const { x: sx, z: sz, ux, uz } = site;
  // Right-hand vector across the jetty, so the deck has a width.
  const rx = -uz;
  const rz = ux;
  // The deck sits one course above the beach, which leaves a clear drop to the
  // water on both sides and a one-block step up from the sand.
  const deckY = site.h + 1;
  const deckTop = deckY + 1;
  const length = 12;
  // A two-cell gap in the middle of a twelve-cell deck: wide enough to read as
  // a missing span, narrow enough that both cut ends stay in frame.
  const gapStart = 4;
  const gapEnd = 5;
  const halfW = 1; // 3 blocks wide: broad enough to read as a deck, not a plank.
  const { put, stats } = makeBuilder(world);

  const at = (i, off) => ({
    x: Math.round(sx + ux * i + rx * off),
    z: Math.round(sz + uz * i + rz * off),
  });

  // The walkway: barkwood planks, with a two-column span mined clean out of the
  // middle so both cut ends are visible from the shore.
  for (let i = 1; i <= length; i++) {
    if (i >= gapStart && i <= gapEnd) continue;
    for (let off = -halfW; off <= halfW; off++) {
      const { x, z } = at(i, off);
      const here = world.getBlock(x, deckY, z);
      if (here === AIR || here === AQUAREED) put(x, deckY, z, BARKWOOD);
    }
  }

  // Posts under the deck, down to the lake bed, so it stands in the water.
  for (const i of [2, 8, 10, 12]) {
    for (const off of [-halfW, halfW]) {
      const { x, z } = at(i, off);
      for (let down = 1; down <= 6; down++) {
        const y = deckY - down;
        const under = world.getBlock(x, y, z);
        if (under !== AIR && under !== AQUAREED) break;
        put(x, y, z, BARKWOOD);
      }
    }
  }

  // A stone landing where the walkway ends, with its lamp standing on it.
  for (let i = length; i <= length + 1; i++) {
    for (let off = -halfW; off <= halfW; off++) {
      const { x, z } = at(i, off);
      if (world.getBlock(x, deckY, z) === AIR) put(x, deckY, z, SLATE);
    }
  }
  const lamp = at(length + 1, 0);
  put(lamp.x, deckY + 1, lamp.z, BARKWOOD);
  put(lamp.x, deckY + 2, lamp.z, BARKWOOD);
  put(lamp.x, deckY + 3, lamp.z, GLOWSHARD);

  // One stack of loam on the beach end reads as the material the player brought.
  const crate = at(0, 2);
  put(crate.x, site.h + 1, crate.z, LOAM);
  put(crate.x, site.h + 2, crate.z, LOAM);

  world.flush();

  // Stand on the deck's landward end and look down its length: the walkway runs
  // away underfoot towards the lamp, the mined span sits just ahead, and the
  // island's hills close the far side of the lake behind it.
  game.teleport(sx + ux * 0.8, deckTop + HALF_Y + 0.02, sz + uz * 0.8);
  const eyeY = game.player.pos.y + CFG.eyeAboveFeet;
  const ahead = at(5.4, 0);
  lookAt(game, eyeY, ahead.x, deckTop - 0.25, ahead.z);

  game.setPhase('playing');
  game.setRoll(0);
  game.holdView(true);
  game.selectBlock(3);

  clearHarvest(game, 2);
  game.state.placed = stats.placed;
  game.state.bonus = 0;
  game.refreshHud();
  game.hud.toast('Jetty on the lake — the middle span is mined out', 0, true);
  game.finishShot(24);
}

// ---------- standing upside down on the sky isle ----------

function stageCeiling(game) {
  const world = game.world;
  game.startPlaying();
  game.hud.clearToast();
  game.hud.hideHint();

  const cx = world.skyCenter.x;
  const cz = world.skyCenter.z;
  // Ask the world for its own underside instead of re-reading its column tables
  // here, so a scene cannot drift from the terrain it builds on.
  const ceilingOf = (x, z) => {
    const cb = world.skyCeiling(x, z);
    return cb > 0 ? cb : CFG.mirror - 30;
  };

  // The underside is not level, so a deck laid cell by cell would come out as
  // stairs. Pick the lowest ceiling over the footprint and hang one flat soffit
  // there, filling up to the ragged rock above it.
  const from = -5;
  const to = 5;
  const half = 3;
  let lowest = 999;
  for (let step = from; step <= to; step++) {
    for (let side = -half; side <= half; side++) {
      lowest = Math.min(lowest, ceilingOf(cx + side, cz + step));
    }
  }
  const deckY = lowest - 1;
  const holeX = cx + 1;
  const holeZ = cz - 1;
  const { put, stats } = makeBuilder(world);

  for (let step = from; step <= to; step++) {
    for (let side = -half; side <= half; side++) {
      const x = cx + side;
      const z = cz + step;
      if (x === holeX && z === holeZ) continue; // a block mined out of the deck
      const cb = ceilingOf(x, z);
      const edge = Math.abs(side) === half || step === from || step === to;
      const lamp = (side === -half && step === from) || (side === half && step === to);
      for (let y = deckY; y < cb; y++) {
        const id = lamp && y === deckY ? GLOWSHARD : edge && y === deckY ? SLATE : BARKWOOD;
        if (world.getBlock(x, y, z) !== AIR) continue;
        put(x, y, z, id);
      }
    }
  }

  // On this isle a build hangs instead of rising: a lamp bar slung under the far
  // end on two chains, so the underside has something to read by.
  const rigZ = cz + to - 2;
  for (const side of [-2, 2]) {
    for (let down = 1; down <= 2; down++) {
      if (world.getBlock(cx + side, deckY - down, rigZ) === AIR) {
        put(cx + side, deckY - down, rigZ, BARKWOOD);
      }
    }
  }
  for (let side = -2; side <= 2; side++) {
    if (world.getBlock(cx + side, deckY - 3, rigZ) === AIR) put(cx + side, deckY - 3, rigZ, SLATE);
  }
  for (const side of [-2, 0, 2]) {
    if (world.getBlock(cx + side, deckY - 4, rigZ) === AIR) put(cx + side, deckY - 4, rigZ, GLOWSHARD);
  }
  // Two more lamps hanging off the near rim, so the near end of the deck is lit.
  for (const side of [-half, half]) {
    if (world.getBlock(cx + side, deckY - 1, cz + from + 1) === AIR) {
      put(cx + side, deckY - 1, cz + from + 1, GLOWSHARD);
    }
  }
  world.flush();

  // Stand on the soffit at the near end, looking along the deck towards the
  // hanging lamp bar: the deck recedes underfoot and the green ground isle hangs
  // overhead, upside down.
  const standZ = cz + from + 2.5;
  game.teleport(cx + 0.5, deckY - HALF_Y - 0.02, standZ);
  game.player.gravitySign = 1;
  game.player.vel = { x: 0, y: 0, z: 0 };
  game.setRoll(Math.PI);
  game.aim(Math.PI, -0.36);
  game.setPhase('playing');
  game.holdView(true);
  game.selectBlock(3);
  clearHarvest(game, 5);
  game.state.placed = stats.placed + 9;
  game.state.bonus = (stats.placed + 9) * 2;
  game.refreshHud();
  // A wide lens: the deck underfoot and the ground isle overhead only fit
  // together at the two ends of a wide frame.
  game.camera.fov = 82;
  game.camera.updateProjectionMatrix();
  game.hud.toast('Upside down: the deck hangs under the sky isle', 0, true);
  game.finishShot(24);
}

// ---------- caught mid-flip in the air ----------

// The moment a shard takes hold and the fall turns into a loss: the body is out
// over the void with the world tilted, the gravity anchor reads UP, and the fall
// card is pinned to the bottom so the isles stay visible above it. One frame
// carries the twist, the drop and the restart path.
function stageFlip(game) {
  game.startPlaying();
  game.hud.clearToast();
  game.hud.hideHint();

  const camera = game.camera;
  camera.fov = 62;
  camera.updateProjectionMatrix();
  // Inside the ring of distant islets, off the isles' south-east corner: far
  // enough that both islands fit, close enough that the twist is legible. The
  // nearer decoration islets sit behind this line, not in front of it.
  camera.position.set(115, 60, -40);
  camera.up.set(0, 1, 0);
  // Aim below the isles' middle so they sit in the upper half of the frame, clear
  // of the fall card pinned to the bottom.
  camera.lookAt(48, 34, 48);
  // A little roll: the world is still turning over as the void takes hold.
  camera.rotateZ(0.26);

  // The body is the camera for the HUD's sake: POS reads where the shot is taken
  // from, and the gravity pill shows the flipped anchor.
  game.player.gravitySign = 1;
  game.player.vel = { x: 0, y: 0, z: 0 };
  game.teleport(115, 60, -40);
  game.setRoll(Math.PI);
  game.selectBlock(5);
  clearHarvest(game, 4);
  game.state.placed = 26;
  game.state.bonus = 12;
  game.refreshHud();
  game.setPhase('dead');
  game.holdView(true);
  game.freeCamera(true);
  game.hud.showDead(game.stats());
  game.hud.revealNow();
  game.finishShot(10);
}

// ---------- the fall ----------

// Caught falling off the isles: the camera looks back from out in the void, so
// both isles hang in the same tilted frame behind the "You fell" card.
function stageFlipFall(game) {
  game.startPlaying();
  game.hud.clearToast();
  game.hud.hideHint();
  clearHarvest(game, 4);

  game.player.gravitySign = 1; // flipped, then fell off the edge
  game.player.vel = { x: 0, y: 0, z: 0 };
  game.teleport(0, CFG.height - 12, 0);
  game.setRoll(0);
  game.aim(0, 0);
  game.state.placed = 26;
  game.state.bonus = 12;
  game.refreshHud();

  // A wide, low orbit from out in the void: the green ground isle sits under the
  // sky isle, and the fall card is pinned to the bottom of the frame so the world
  // that dropped the player stays in view above it.
  const camera = game.camera;
  camera.fov = 58;
  camera.updateProjectionMatrix();
  camera.position.set(168, 80, 150);
  camera.up.set(0, 1, 0);
  camera.lookAt(48, 34, 48);
  camera.rotateZ(0.12);

  game.setPhase('dead');
  game.holdView(true);
  game.hud.showDead(game.stats());
  game.hud.revealNow();
  game.finishShot(8);
}

// ---------- title ----------

function stageTitle(game) {
  game.hud.screen('title');
  game.setPhase('title');
  game.finishShot(26);
}

// The scenes the entry ships. Keeping the list here means the capture tool and
// the README describe exactly the scenes the game's own staging supports.
export const SCENES = [
  { name: '1-title.jpg', shot: 'title', caption: 'Title screen with the name and the how-to-play' },
  { name: '2-mine.jpg', shot: 'mine', caption: 'A jetty on the lake with its middle span mined out' },
  { name: '3-flip.jpg', shot: 'flip', caption: 'Caught mid-flip over the void: gravity anchor UP and the fall card' },
  { name: '4-ceiling.jpg', shot: 'ceiling', caption: 'Upside down on the sky isle, green ground isle overhead' },
];

export function stageShot(game, params, shot) {
  const seed = Number(params.get('seed')) || SHOT_SEED;
  game.hud.setSeed(seed);
  // An unknown shot still has to produce a frame (the smoke tool opens
  // ?shot=none), so it falls through to the title rather than a blank screen.
  if (shot === 'mine' || shot === 'play') stageMine(game);
  else if (shot === 'ceiling') stageCeiling(game);
  else if (shot === 'flip') stageFlip(game);
  else if (shot === 'fall' || shot === 'end') stageFlipFall(game);
  else {
    stageTitle(game);
    if (shot !== 'title') game.finishShot(10);
  }
}
