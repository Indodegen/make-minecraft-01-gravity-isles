// Dev-only physics probe: a flat floor and ceiling, then check that the player
// reports grounded on the floor, can jump, and grounds on the ceiling when
// gravity is flipped. Runs the game's own Player against a tiny fake world, so no
// browser is needed.
//
//   node tools/phys.mjs
import { Player } from '../game/src/player.js';

class SlabWorld {
  constructor() {
    this.floorTop = 40;
    this.ceilBottom = 50;
    // The floor stops at this column, which gives the coyote test a real ledge
    // to walk off instead of a wall to bump into.
    this.floorEdge = 60;
  }
  solid(x, y, z) {
    if (x < 0 || z < 0 || x > 90 || z > 90) return true;
    if (y <= this.floorTop) return x <= this.floorEdge;
    return y >= this.ceilBottom;
  }
  inWater() { return false; }
}

const world = new SlabWorld();
const player = new Player(world);
const input = { forward: false, back: false, left: false, right: false, jump: false };
const failures = [];
const REST = world.floorTop + 1 + 0.85;

function settle(frames = 90) {
  for (let i = 0; i < frames; i++) player.update(1 / 60, input);
}

player.pos = { x: 20.5, y: world.floorTop + 1 + 0.85 + 0.02, z: 20.5 };
player.vel = { x: 0, y: 0, z: 0 };
settle();
console.log('after fall: y=', player.pos.y.toFixed(3), 'grounded=', player.grounded);
if (!player.grounded) failures.push('the body did not ground on the floor');
if (Math.abs(player.pos.y - REST) > 0.02) {
  failures.push(`the floor rest height drifted (${player.pos.y.toFixed(3)})`);
}

// One frame of a jump must leave the ground on that same frame: a body still
// reporting grounded while rising is what made the old sole test lie.
input.jump = true;
player.update(1 / 60, input);
input.jump = false;
console.log('jump vel.y=', player.vel.y.toFixed(2), 'grounded=', player.grounded, 'expect rising and airborne');
if (!(player.vel.y > 1)) failures.push('a jump did not lift the body');
if (player.grounded) failures.push('the body still reported grounded one frame into a jump');

// Flip gravity and let the player fall up onto the ceiling.
settle(30);
player.flip();
settle(180);
console.log('after flip: y=', player.pos.y.toFixed(3), 'grounded=', player.grounded, 'expect y≈', (world.ceilBottom - 0.85).toFixed(2));
if (player.gravitySign !== 1) failures.push('flip did not invert the gravity sign');
if (!player.grounded) failures.push('the body did not ground on the ceiling');
if (Math.abs(player.pos.y - (world.ceilBottom - 0.85)) > 0.02) {
  failures.push(`the ceiling rest height is ${player.pos.y.toFixed(3)}`);
}

// Coyote time: walk off the floor's edge, wait two frames, then jump. The press
// comes after the body is already falling, so only the grace window can lift it.
player.gravitySign = -1;
settle(120);
player.pos = { x: world.floorEdge - 0.4, y: REST, z: 20.5 };
player.vel = { x: 0, y: 0, z: 0 };
player.grounded = true;
player.coyote = 0;
const step = { forward: false, back: false, left: false, right: false, jump: false };
step.right = true;
let leftLedge = false;
for (let i = 0; i < 40 && !leftLedge; i++) {
  player.update(1 / 60, step);
  leftLedge = !player.grounded;
}
step.right = false;
if (!leftLedge) {
  failures.push('the body never walked off the slab edge for the coyote test');
} else {
  player.update(1 / 60, step); // one more airborne frame
  const coyoteBefore = player.coyote;
  step.jump = true;
  player.update(1 / 60, step);
  console.log('coyote: window=', coyoteBefore.toFixed(3), 'vy=', player.vel.y.toFixed(2), 'expect a lift');
  if (coyoteBefore <= 0) failures.push('coyote time was already closed two frames after stepping off');
  if (!(player.vel.y > 1)) failures.push('a jump inside the coyote window did not fire');
}

if (failures.length) {
  console.error('FAIL', failures.join('; '));
  process.exitCode = 1;
} else {
  console.log('PASS floor, jump, ceiling rest and coyote window');
}
