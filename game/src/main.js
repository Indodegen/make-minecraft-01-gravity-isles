// GRAVITY ISLES — bootstrap and game loop. Two islands float in a starry void;
// gravity follows whichever shard or well you last touched, and the run is over
// when the void takes you.

import { CFG, TOTAL_CRYSTALS, SKY_BONUS } from './config.js';
import { AIR, HOTBAR, soundOf } from './blocks.js';
import { World } from './world.js';
import { Player } from './player.js';
import { pickBlock } from './raycast.js';
import { Sfx } from './audio.js';
import { Hud } from './hud.js';
import { buildSky, buildFarIsles, buildCrystal, buildWell, Debris } from './scenery.js';
import { clamp, wrapAngle, dist3d } from './noise.js';
import { stageShot } from './shots.js';

const THREE = window.THREE;
const DEFAULT_SEED = 20261128;

const params = new URLSearchParams(location.search);
const shotName = params.get('shot');
const parsedSeed = Number(params.get('seed'));
const seed = Number.isFinite(parsedSeed) && parsedSeed > 0 ? Math.floor(parsedSeed) : DEFAULT_SEED;
const inShot = Boolean(shotName);
// A restart reloads with a fresh seed and this flag, so the new world opens
// straight in play instead of parking the player on the title screen again.
const autoPlay = params.get('play') === '1' && !inShot;

// ---------- renderer, scene, light ----------

const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.setClearColor(0x080b14, 1);

const scene = new THREE.Scene();
// Exponential fog sinks the far islets into the sky instead of ending the world
// at a hard clip plane.
scene.fog = new THREE.FogExp2(0x1a2c44, 0.0026);

const camera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.05, 700);
camera.rotation.order = 'YXZ';
scene.add(camera);

scene.add(new THREE.HemisphereLight(0xb4f4ff, 0x233052, 0.9));
const sunLight = new THREE.DirectionalLight(0xffeccb, 1.25);
sunLight.position.set(90, 150, 50);
scene.add(sunLight);
// A cool second light from below keeps the sky island's underside readable.
const fill = new THREE.DirectionalLight(0x9fb4ff, 0.55);
fill.position.set(-80, -60, -40);
scene.add(fill);
scene.add(new THREE.AmbientLight(0x2a3352, 0.6));

const sky = buildSky(THREE, scene, seed);
const farIsles = buildFarIsles(THREE, scene, seed);

// ---------- world, player, props ----------

const world = new World(scene, seed, THREE);
const player = new Player(world);
player.reset(world.findSpawn());

const hud = new Hud();
const sfx = new Sfx();
const debris = new Debris(THREE, scene, {
  1: new THREE.MeshLambertMaterial({ color: 0x4fa663 }),
  2: new THREE.MeshLambertMaterial({ color: 0x7d5439 }),
  3: new THREE.MeshLambertMaterial({ color: 0x6c7482 }),
  4: new THREE.MeshLambertMaterial({ color: 0x6d4828 }),
  5: new THREE.MeshLambertMaterial({ color: 0x2e7d5b }),
  6: new THREE.MeshLambertMaterial({ color: 0x4fe0cf }),
  7: new THREE.MeshLambertMaterial({ color: 0x3c3260 }),
});

const crystals = world.crystalSpots.map((spot) => ({
  spot,
  mesh: buildCrystal(THREE, spot),
  collected: false,
}));
crystals.forEach((c) => scene.add(c.mesh));

const wells = world.wellSpots.map((spot) => ({
  spot,
  mesh: buildWell(THREE, spot),
  armed: true,
}));
wells.forEach((w) => scene.add(w.mesh));

const state = {
  phase: 'title',
  crystals: 0,
  placed: 0,
  bonus: 0,
  mined: 0,
  selected: 0,
  roll: 0,
  shake: 0,
  hudTick: 0,
  // Held mouse buttons act at once and then on a cadence, so a bridge or a
  // trench is one gesture instead of a stream of clicks.
  mineHeld: false,
  placeHeld: false,
  nextMine: 0,
  nextPlace: 0,
  readyFrames: -1,
  // Set by a staged scene: physics stops so the camera cannot drift out of the
  // pose between staging and capture. freeCam lets a scene place the camera by
  // hand (mid-air shots) while the HUD keeps reporting the held pose.
  shotHold: false,
  freeCam: false,
};

// ---------- targeting marker ----------

const marker = new THREE.LineSegments(
  new THREE.EdgesGeometry(new THREE.BoxGeometry(1.004, 1.004, 1.004)),
  new THREE.LineBasicMaterial({ color: 0xf4fff9, transparent: true, opacity: 0.9 }),
);
marker.visible = false;
scene.add(marker);

// ---------- score and actions ----------

function score() {
  return state.crystals + state.placed + state.bonus;
}

function stats() {
  return {
    crystals: state.crystals,
    score: score(),
    placed: state.placed,
    bonus: state.bonus,
    mined: state.mined,
  };
}

function crystalCount(island) {
  return crystals.filter((c) => c.spot.island === island && !c.collected).length;
}

// The nearest unclaimed shard, as a heading the HUD can point at. The angle is
// relative to the direction the player is facing: 0 is straight ahead, +PI/2 is
// to the right. Without it the last shard on an isle is a scavenger hunt.
function shardHint() {
  let best = null;
  let bestDist = Infinity;
  for (const entity of crystals) {
    if (entity.collected) continue;
    const dx = entity.spot.x - player.pos.x;
    const dy = entity.spot.y - player.pos.y;
    const dz = entity.spot.z - player.pos.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDist) {
      bestDist = d2;
      best = { dx, dy, dz, island: entity.spot.island };
    }
  }
  if (!best) return null;
  const sin = Math.sin(player.yaw);
  const cos = Math.cos(player.yaw);
  const forwards = best.dx * -sin + best.dz * -cos;
  const sideways = best.dx * cos + best.dz * -sin;
  return {
    angle: wrapAngle(Math.atan2(sideways, forwards)),
    dist: Math.sqrt(bestDist + best.dy * best.dy),
    dy: best.dy,
    island: best.island,
  };
}

let target = null;

function refreshHud() {
  hud.update({
    crystals: state.crystals,
    groundLeft: crystalCount('ground'),
    skyLeft: crystalCount('sky'),
    score: score(),
    placed: state.placed,
    bonus: state.bonus,
    gravitySign: player.gravitySign,
    coords: {
      x: Math.floor(player.pos.x),
      // The feet's height, not the box centre's: a flipped player reads a cell
      // count on the ceiling instead of a number halfway into it.
      y: Math.floor(player.pos.y + CFG.playerHalfY * player.gravitySign),
      z: Math.floor(player.pos.z),
    },
    selected: state.selected,
    shard: shardHint(),
  });
}

function flipGravity(quiet = false) {
  player.flip();
  state.shake = 0.45;
  hud.flash();
  if (!quiet) {
    sfx.flip();
    hud.toast(
      player.gravitySign > 0 ? 'Gravity inverted — falling UP' : 'Gravity restored — falling DOWN',
      2.1,
    );
  }
  refreshHud();
}

function selectBlock(index) {
  state.selected = ((index % HOTBAR.length) + HOTBAR.length) % HOTBAR.length;
  hud.setSelected(state.selected);
  if (state.phase === 'playing') sfx.click();
}

function breakTarget() {
  if (!target) return;
  const id = world.getBlock(target.x, target.y, target.z);
  if (id === AIR) return;
  if (world.setBlock(target.x, target.y, target.z, AIR)) {
    world.flush();
    state.mined++;
    debris.burst(target.x, target.y, target.z, id, player.gravitySign);
    sfx.breakBlock(soundOf(id));
    marker.visible = false;
    target = null;
    refreshHud();
  }
}

function placeTarget() {
  if (!target) return;
  const [fx, fy, fz] = target.face;
  const x = target.x + fx;
  const y = target.y + fy;
  const z = target.z + fz;
  if (y < 0 || y >= CFG.height || x < 0 || z < 0 || x >= CFG.width || z >= CFG.depth) return;
  if (!world.isAir(x, y, z)) return;
  // A block set in the cell the body occupies would trap the player inside it,
  // so the near-plane is checked with a small margin of mercy.
  const box = player.boxAt(player.pos);
  const overlaps = (
    x < box.maxX + 0.02 && x + 1 > box.minX - 0.02 &&
    y < box.maxY + 0.02 && y + 1 > box.minY - 0.02 &&
    z < box.maxZ + 0.02 && z + 1 > box.minZ - 0.02
  );
  if (overlaps) {
    hud.toast('Too close — step back to set that block', 1.4);
    return;
  }
  const id = HOTBAR[state.selected];
  if (world.setBlock(x, y, z, id)) {
    world.flush();
    state.placed++;
    // Anything set up in the sky isles' half of the world pays the bonus.
    if (y > CFG.skyBonusY) {
      state.bonus += SKY_BONUS;
      hud.toast('Sky island placement +' + SKY_BONUS + ' bonus', 1.5);
    }
    sfx.placeBlock();
    refreshHud();
    hud.hideHint();
  }
}

function clearHeldButtons() {
  state.mineHeld = false;
  state.placeHeld = false;
}

function collectCrystal(entity) {
  if (entity.collected) return;
  entity.collected = true;
  scene.remove(entity.mesh);
  state.crystals++;
  sfx.collect();
  hud.flash();
  const left = TOTAL_CRYSTALS - state.crystals;
  const skyLeft = crystalCount('sky');
  let line = `Crystal ${state.crystals} / ${TOTAL_CRYSTALS} — gravity flips!`;
  if (left === 0) line = 'The last crystal!';
  else if (skyLeft === 4) line = 'Ground isle cleared — the sky isle holds the other 4';
  else if (skyLeft === 0) line = 'Sky isle cleared — 4 still wait on the ground';
  hud.toast(line, 2.4);
  // Taking a shard always inverts gravity: that is the twist paying for itself
  // and the reason the last four shards are always a trip.
  flipGravity(true);
  refreshHud();
  if (state.crystals >= TOTAL_CRYSTALS) win();
}

function endRun(phase) {
  if (state.phase !== 'playing') return;
  state.phase = phase;
  clearHeldButtons();
  if (document.pointerLockElement === canvas) document.exitPointerLock();
}

function die() {
  if (state.phase !== 'playing') return;
  player.vel = { x: 0, y: 0, z: 0 };
  endRun('dead');
  sfx.fell();
  hud.showDead(stats());
}

function win() {
  if (state.phase !== 'playing') return;
  endRun('won');
  sfx.win();
  hud.showWin(stats());
}

// ---------- input ----------

const input = { forward: false, back: false, left: false, right: false, jump: false, sprint: false };
const keyBinds = {
  KeyW: 'forward', ArrowUp: 'forward',
  KeyS: 'back', ArrowDown: 'back',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'sprint', ShiftRight: 'sprint',
};

document.addEventListener('keydown', (event) => {
  // Keyboard paths through the screens: start from the title, and a fresh run
  // from the fall or the win without hunting for the button with the mouse.
  if (state.phase === 'title' && (event.code === 'Enter' || event.code === 'Space')) {
    event.preventDefault();
    startPlaying();
    return;
  }
  if ((state.phase === 'dead' || state.phase === 'won') && event.code === 'KeyR') {
    restart();
    return;
  }
  if (keyBinds[event.code]) input[keyBinds[event.code]] = true;
  if (event.code === 'Space') {
    input.jump = true;
    if (state.phase === 'playing') event.preventDefault();
  }
  if (/^Digit[1-7]$/.test(event.code)) {
    selectBlock(Number(event.code.slice(5)) - 1);
  }
});
document.addEventListener('keyup', (event) => {
  if (keyBinds[event.code]) input[keyBinds[event.code]] = false;
  if (event.code === 'Space') input.jump = false;
});
window.addEventListener('blur', () => {
  input.forward = input.back = input.left = input.right = input.jump = input.sprint = false;
  clearHeldButtons();
});

player.onJump = () => sfx.jump();
player.onLand = (speed, inWater) => {
  if (inWater) sfx.splash(speed);
  else if (speed > 6) sfx.land(speed);
};
player.onStep = (inWater, speed) => sfx.step(inWater, speed);

canvas.addEventListener('contextmenu', (event) => event.preventDefault());
canvas.addEventListener('mousedown', (event) => {
  if (state.phase !== 'playing' || inShot) return;
  // The frame loop performs the action on its next tick and then repeats while
  // the button stays down, which keeps clicking and holding on one code path.
  if (event.button === 0) {
    state.mineHeld = true;
    state.nextMine = 0;
  } else if (event.button === 2) {
    state.placeHeld = true;
    state.nextPlace = 0;
  }
});
window.addEventListener('mouseup', (event) => {
  if (event.button === 0) state.mineHeld = false;
  if (event.button === 2) state.placeHeld = false;
});
canvas.addEventListener('click', () => {
  if (state.phase === 'playing' && !inShot && document.pointerLockElement !== canvas) {
    canvas.requestPointerLock();
  } else if (state.phase === 'paused' && !inShot) {
    resume();
  }
});

document.addEventListener('mousemove', (event) => {
  if (state.phase !== 'playing' || inShot) return;
  if (document.pointerLockElement !== canvas) return;
  const sens = 0.0022;
  // Upside down, "up" on the screen is away from the ground isle, which is the
  // opposite world direction. Inverting the mouse keeps looking up meaning the
  // same thing to the player on both isles.
  const invert = player.gravitySign > 0 ? -1 : 1;
  player.yaw -= event.movementX * sens * invert;
  player.pitch -= event.movementY * sens * invert;
  player.pitch = clamp(player.pitch, -1.52, 1.52);
});

// A player who tabs away should not come back to a body that fell into the void
// while they were gone; park the isles on the pause card instead.
document.addEventListener('visibilitychange', () => {
  if (inShot || !document.hidden || state.phase !== 'playing') return;
  state.phase = 'paused';
  clearHeldButtons();
  hud.screen('pause');
  if (document.pointerLockElement === canvas) document.exitPointerLock();
});

document.addEventListener('pointerlockchange', () => {
  if (inShot) return;
  const locked = document.pointerLockElement === canvas;
  if (locked && state.phase === 'paused') {
    state.phase = 'playing';
    hud.screen(null);
  } else if (!locked && state.phase === 'playing') {
    state.phase = 'paused';
    clearHeldButtons();
    hud.screen('pause');
  }
});

// ---------- screens ----------

function startPlaying() {
  sfx.ensure();
  sfx.click();
  state.phase = 'playing';
  hud.screen(null);
  hud.revealNow();
  refreshHud();
  hud.toast('Walk into a glowing well or take a shard to flip gravity', 3);
  if (!inShot) {
    const promise = canvas.requestPointerLock();
    if (promise && promise.catch) promise.catch(() => {});
  }
}

function resume() {
  if (state.phase !== 'paused') return;
  state.phase = 'playing';
  hud.screen(null);
  const promise = canvas.requestPointerLock();
  if (promise && promise.catch) promise.catch(() => {});
}

function restart() {
  sfx.click();
  const next = 100000 + Math.floor(Math.random() * 899999);
  location.href = `${location.pathname}?seed=${next}&play=1`;
}

document.getElementById('playBtn').addEventListener('click', startPlaying);
document.getElementById('resumeBtn').addEventListener('click', resume);
document.getElementById('restartBtn').addEventListener('click', restart);
document.getElementById('againBtn').addEventListener('click', restart);
hud.buildHotbar(selectBlock);
hud.setSeed(seed);
hud.screen('title');

// ---------- shot hooks ----------

// The staged screenshot scenes and the dev tools drive the game through this
// object, using the same actions a player's input reaches.
const game = {
  THREE, scene, camera, renderer, world, player, hud, sfx, state, input, crystals, wells,
  startPlaying, flipGravity, refreshHud, selectBlock, breakTarget, placeTarget, stats,
  setPhase(phase) { state.phase = phase; },
  setRoll(value) { state.roll = value; },
  holdView(on = true) { state.shotHold = on; },
  freeCamera(on = true) { state.freeCam = on; },
  teleport(x, y, z) {
    player.pos.x = x;
    player.pos.y = y;
    player.pos.z = z;
    player.vel = { x: 0, y: 0, z: 0 };
  },
  aim(yaw, pitch) { player.yaw = yaw; player.pitch = pitch; },
  surface(x, z) { return world.groundSurface(Math.floor(x), Math.floor(z)); },
  finishShot(frames = 3) { state.readyFrames = frames; },
  renderOnce() { renderer.render(scene, camera); },
};
window.__gravity = game;

if (inShot) stageShot(game, params, shotName);
else if (autoPlay) startPlaying();

// ---------- camera helpers ----------

let orbit = 0.6;

// The title camera drifts around both isles so the name's two islands are the
// first thing a player sees, rather than a dot behind the play button.
function orbitCamera(dt) {
  orbit += dt * 0.06;
  camera.up.set(0, 1, 0);
  camera.position.set(
    48 + Math.cos(orbit) * 118,
    78 + Math.sin(orbit * 0.7) * 4,
    49 + Math.sin(orbit) * 118,
  );
  camera.lookAt(48, 76, 49);
}

function updatePlayCamera(dt) {
  const eye = player.eyePosition();
  // Rolling the camera through PI is what makes the sky isle read as a ceiling
  // to stand on instead of open sky the player is hanging under.
  const targetRoll = player.gravitySign > 0 ? Math.PI : 0;
  state.roll += (targetRoll - state.roll) * Math.min(1, dt * 8);
  if (Math.abs(targetRoll - state.roll) < 0.002) state.roll = targetRoll;
  camera.up.set(0, 1, 0);
  camera.position.set(eye.x, eye.y, eye.z);
  camera.rotation.set(player.pitch, player.yaw, state.roll, 'YXZ');
  if (state.shake > 0) {
    const s = state.shake * state.shake * 0.12;
    camera.position.x += Math.sin(performance.now() * 0.07) * s;
    camera.position.y += Math.cos(performance.now() * 0.09) * s;
    state.shake = Math.max(0, state.shake - dt * 2.4);
  }
}

// ---------- interaction and simulation ----------

function nearestCrystal() {
  let best = null;
  let bestDist = CFG.crystalReach;
  for (const entity of crystals) {
    if (entity.collected) continue;
    const dist = dist3d(
      player.pos.x, player.pos.y, player.pos.z,
      entity.spot.x, entity.spot.y, entity.spot.z,
    );
    if (dist < bestDist) {
      bestDist = dist;
      best = entity;
    }
  }
  return best;
}

// A well arms when the body is outside its ring and fires once on entry, so
// standing on one cannot ping-pong the player between two gravities.
function checkWells() {
  for (const well of wells) {
    const dist = dist3d(
      player.pos.x, player.pos.y, player.pos.z,
      well.spot.x, well.spot.y, well.spot.z,
    );
    if (dist > CFG.wellResetReach) {
      if (!well.armed) well.mesh.userData.setArmed(true);
      well.armed = true;
    } else if (well.armed && dist < CFG.wellTriggerReach) {
      well.armed = false;
      well.mesh.userData.setArmed(false);
      flipGravity();
    }
  }
}

function updateEntities(time) {
  for (const entity of crystals) {
    if (entity.collected) continue;
    entity.mesh.position.y = entity.spot.y + Math.sin(time * 1.6 + entity.spot.x) * 0.12;
    entity.mesh.rotation.y = time * 0.9;
    entity.mesh.children[0].rotation.y = time * 1.4;
    for (const chip of entity.mesh.userData.chips) {
      const a = time * 1.3 + chip.userData.phase;
      chip.position.x = Math.cos(a) * 0.62;
      chip.position.z = Math.sin(a) * 0.62;
      chip.position.y = chip.userData.baseY + Math.sin(time * 2.2 + chip.userData.phase) * 0.05;
    }
  }
  for (const well of wells) {
    const data = well.mesh.userData;
    const pulse = 1 + Math.sin(time * 2.4 + data.phase) * 0.08;
    data.ring.rotation.z = time * 0.7;
    data.ring2.rotation.z = -time * 1.1;
    data.core.rotation.y = time * 1.8;
    data.core.position.y = 1.35 + Math.sin(time * 2 + data.phase) * 0.09;
    data.halo.scale.set(4.2 * pulse, 4.2 * pulse, 1);
    data.beam.material.opacity = 0.11 + Math.sin(time * 2.4 + data.phase) * 0.035;
  }
}

// Out of the slab in either direction is the void: the one fail state, and the
// reason a bridge over open sky is a risk worth taking.
function checkBounds() {
  if (player.pos.y < CFG.voidBelow || player.pos.y > CFG.height + CFG.voidAbove) {
    die();
    return true;
  }
  return false;
}

function updateTargeting() {
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  target = pickBlock(world, camera.position, dir, CFG.reach);
  if (!target) {
    marker.visible = false;
  } else {
    marker.position.set(target.x + 0.5, target.y + 0.5, target.z + 0.5);
    // Near blocks get the full outline, far ones a fainter one: the reach limit
    // is visible before a click simply does nothing.
    const near = clamp((CFG.reach - target.dist) / CFG.markerNear, 0, 1);
    marker.material.opacity = 0.32 + near * 0.58;
    marker.visible = true;
  }
  hud.setCrosshair(Boolean(target));
}

// ---------- loop ----------

let last = performance.now();

function frame(now) {
  // The first rAF timestamp can predate the module's own performance.now() on a
  // slow load, so a raw difference may be negative: never step backwards.
  const dt = Math.min(CFG.maxFrame, Math.max(0, (now - last) / 1000));
  last = now;
  const time = now / 1000;

  if (world.dirty.size) world.flush();
  updateEntities(time);
  debris.update(dt, player.gravitySign);
  // The far islets turn almost imperceptibly: enough that the void reads as
  // somewhere with its own slow weather, not a painted backdrop.
  farIsles.rotation.y = time * 0.0045;

  if (state.phase === 'playing') {
    if (!state.shotHold) {
      player.update(dt, input);
      updatePlayCamera(dt);
    } else if (!state.freeCam) {
      updatePlayCamera(0);
    }
    // A free-camera scene owns the camera outright; everything else re-targets
    // from wherever the camera ended up.
    if (!state.freeCam) updateTargeting();

    if (!inShot) {
      if (state.mineHeld && time >= state.nextMine) {
        breakTarget();
        state.nextMine = time + CFG.repeatMine;
      }
      if (state.placeHeld && time >= state.nextPlace) {
        placeTarget();
        state.nextPlace = time + CFG.repeatPlace;
      }
    }

    if (!checkBounds()) {
      const near = nearestCrystal();
      if (near) collectCrystal(near);
      checkWells();
    }

    state.hudTick += dt;
    if (state.hudTick > CFG.hudInterval) {
      state.hudTick = 0;
      refreshHud();
    }
  } else if (state.phase === 'title') {
    orbitCamera(dt);
    marker.visible = false;
  } else {
    // Paused, fallen or won: hold the last view but keep the world breathing.
    if (state.phase === 'paused') updatePlayCamera(dt);
    marker.visible = false;
  }

  if (state.readyFrames > 0) {
    state.readyFrames--;
    if (state.readyFrames === 0) window.__shotReady = true;
  }

  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Turn the first frame's loading veil off.
requestAnimationFrame(() => {
  const loading = document.getElementById('loading');
  loading.classList.add('gone');
  setTimeout(() => { loading.style.display = 'none'; }, 600);
});

requestAnimationFrame(frame);
