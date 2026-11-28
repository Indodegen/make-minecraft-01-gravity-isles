// First-person body: an axis-aligned box that walks, jumps, swims and falls
// toward whichever island currently owns its gravity. The physics is small on
// purpose: move on one axis, resolve against solid cells, repeat.

import { CFG } from './config.js';
import { clamp } from './noise.js';

const EPS = 0.001;
const HALF_X = CFG.playerHalfX;
const HALF_Y = CFG.playerHalfY;

export class Player {
  constructor(world) {
    this.world = world;
    this.pos = { x: 48, y: 48, z: 48 };
    this.vel = { x: 0, y: 0, z: 0 };
    // -1 falls down (the green isle), +1 falls up (the sky isle's underside).
    this.gravitySign = -1;
    this.grounded = false;
    this.inWater = false;
    this.yaw = 0.7;
    this.pitch = -0.08;
    this.onJump = null;
    this.onLand = null;
    this.onStep = null;
    // A jump is edge-triggered and survives a few frames of not being grounded,
    // so walking off a lip and tapping jump in the same moment still lifts you.
    // A press made just too early to land waits in jumpBuffer instead of
    // vanishing, which keeps the controls answering at once.
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.jumpHeld = false;
    // Distance walked since the last footstep, and the time since the body last
    // stood on something. Both are reset by a flip or a teleport so a HUD or a
    // check cannot read a stale run.
    this.step = 0;
    this.airTime = 0;
    this.landSpeed = 0;
  }

  reset(spawn) {
    this.pos = { x: spawn.x, y: spawn.y + HALF_Y + 0.02, z: spawn.z };
    this.vel = { x: 0, y: 0, z: 0 };
    this.gravitySign = -1;
    this.grounded = false;
    this.yaw = Math.PI * 0.72;
    this.pitch = -0.06;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.jumpHeld = false;
    this.step = 0;
    this.airTime = 0;
    this.landSpeed = 0;
  }

  flip() {
    this.gravitySign *= -1;
    this.grounded = false;
    this.vel.y = this.gravitySign * 3.2;
    this.step = 0;
    this.airTime = 0;
    this.coyote = 0;
    this.jumpBuffer = 0;
    // A well can sit under an overhang. The box the player occupied a moment
    // ago is still solid for the new direction, so nudge it into clear air
    // before physics starts pushing it deeper into the island.
    this.unstick();
  }

  // Lift the body along the current gravity in small steps until it no longer
  // overlaps rock; if that does not help, try the other way before giving up
  // and letting the solver find a face.
  unstick() {
    if (!this.collides(this.pos)) return;
    for (let i = 0; i < 4 && this.collides(this.pos); i++) {
      this.pos.y += this.gravitySign * 0.35;
    }
    for (let i = 0; i < 8 && this.collides(this.pos); i++) {
      this.pos.y -= this.gravitySign * 0.35;
    }
  }

  // The eye sits on the gravity side of the body's centre, so an upside-down
  // player still looks out of their head rather than their feet.
  eyePosition() {
    return {
      x: this.pos.x,
      y: this.pos.y - this.gravitySign * CFG.eyeAboveFeet,
      z: this.pos.z,
    };
  }

  boxAt(p) {
    return {
      minX: p.x - HALF_X, maxX: p.x + HALF_X,
      minY: p.y - HALF_Y, maxY: p.y + HALF_Y,
      minZ: p.z - HALF_X, maxZ: p.z + HALF_X,
    };
  }

  // Cell range a box overlaps. The epsilon keeps a body resting exactly on a
  // cell boundary from counting as inside the cell below it.
  cellsOf(box) {
    return {
      x0: Math.floor(box.minX + EPS), x1: Math.floor(box.maxX - EPS),
      y0: Math.floor(box.minY + EPS), y1: Math.floor(box.maxY - EPS),
      z0: Math.floor(box.minZ + EPS), z1: Math.floor(box.maxZ - EPS),
    };
  }

  collides(p) {
    const { x0, x1, y0, y1, z0, z1 } = this.cellsOf(this.boxAt(p));
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          if (this.world.solid(x, y, z)) return true;
        }
      }
    }
    return false;
  }

  // Move along one axis, then snap the body to the nearest blocking face. Only
  // the axis that moved is resolved, so sliding along a wall keeps the other
  // two components of the velocity.
  moveAxis(axis, amount) {
    if (!amount) return;
    const p = this.pos;
    p[axis] += amount;
    const { x0, x1, y0, y1, z0, z1 } = this.cellsOf(this.boxAt(p));
    let hit = null;
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          if (!this.world.solid(x, y, z)) continue;
          const v = axis === 'x' ? x : axis === 'y' ? y : z;
          // The nearest blocking cell on the side the body is moving towards:
          // the smallest coordinate going positive, the largest going negative.
          if (amount > 0) {
            if (hit === null || v < hit) hit = v;
          } else if (hit === null || v > hit) {
            hit = v;
          }
        }
      }
    }
    if (hit === null) return;
    if (axis === 'y') {
      p.y = amount > 0 ? hit - HALF_Y - EPS : hit + 1 + HALF_Y + EPS;
      this.vel.y = 0;
    } else {
      p[axis] = amount > 0 ? hit - HALF_X - EPS : hit + 1 + HALF_X + EPS;
      this.vel[axis] = 0;
    }
  }

  // The support surface is on the gravity side of the box: the feet when
  // gravity pulls down, the head when it pulls up. Probe one thin layer of cells
  // just past that face, over the body's own footprint.
  //
  // This used to test a whole box shifted along gravity, which overlapped the
  // floor for a few frames after a jump and reported the body as still standing.
  // A sole layer is exact: one cell beyond the face is floor, the next is air.
  groundProbe() {
    const feet = this.pos.y + this.gravitySign * HALF_Y;
    const soleY = Math.floor(feet + this.gravitySign * 0.06);
    const x0 = Math.floor(this.pos.x - HALF_X + EPS);
    const x1 = Math.floor(this.pos.x + HALF_X - EPS);
    const z0 = Math.floor(this.pos.z - HALF_X + EPS);
    const z1 = Math.floor(this.pos.z + HALF_X - EPS);
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        if (this.world.solid(x, soleY, z)) return true;
      }
    }
    return false;
  }

  // One fixed tick of the body. dt arrives already clamped by the loop, and is
  // split again so a slow frame cannot carry the box through a thin floor.
  update(dt, input) {
    dt = Math.min(dt, CFG.maxFrame);
    const sign = this.gravitySign;
    const world = this.world;

    this.inWater = world.inWater(
      Math.floor(this.pos.x), Math.floor(this.pos.y), Math.floor(this.pos.z),
    );

    // ---------- horizontal ----------
    const forward = (input.forward ? 1 : 0) - (input.back ? 1 : 0);
    const strafe = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    let tx = 0;
    let tz = 0;
    if (forward || strafe) {
      const sin = Math.sin(this.yaw);
      const cos = Math.cos(this.yaw);
      // The camera looks down -Z at yaw 0, so forward is (-sin, -cos).
      const fx = -sin;
      const fz = -cos;
      const rx = cos;
      const rz = -sin;
      let dx = forward * fx + strafe * rx;
      let dz = forward * fz + strafe * rz;
      const len = Math.hypot(dx, dz) || 1;
      const speed = (input.sprint ? CFG.sprint : CFG.walk) * (this.inWater ? 0.55 : 1);
      tx = (dx / len) * speed;
      tz = (dz / len) * speed;
    }
    // Air control is weaker than ground control, and water sits between them:
    // a jump keeps its momentum, but the isles are not ice either.
    const control = this.grounded ? 13 : this.inWater ? 7 : 5.5;
    const blend = Math.min(1, control * dt);
    this.vel.x += (tx - this.vel.x) * blend;
    this.vel.z += (tz - this.vel.z) * blend;

    // ---------- vertical ----------
    const gravScale = this.inWater ? 0.26 : 1;
    this.vel.y += sign * CFG.gravity * gravScale * dt;
    this.vel.y = clamp(this.vel.y, -CFG.terminal, CFG.terminal);

    // Coyote time: the timer is refilled every frame the body stands on rock
    // and only starts running down once it does not. Refilling it on the ground
    // instead of decaying it there is what makes the value a real grace window.
    if (this.grounded) {
      this.coyote = CFG.coyote;
      this.airTime = 0;
    } else {
      this.coyote = Math.max(0, this.coyote - dt);
      this.airTime += dt;
    }

    const jumpPressed = input.jump && !this.jumpHeld;
    this.jumpHeld = Boolean(input.jump);
    if (this.inWater) {
      // Swimming rewards holding the key: each frame in the water is a stroke
      // toward the surface, so the lake is a place to cross, not to sink in.
      this.jumpBuffer = 0;
      if (input.jump) this.vel.y = -sign * 3.8;
    } else if (jumpPressed) {
      this.jumpBuffer = CFG.jumpBuffer;
    }
    if (this.jumpBuffer > 0 && (this.grounded || this.coyote > 0)) {
      this.vel.y = -sign * CFG.jump;
      this.grounded = false;
      this.coyote = 0;
      this.jumpBuffer = 0;
      if (this.onJump) this.onJump();
    }
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt);

    // Remember the impact before the solver zeroes it: moveAxis clears vel.y on
    // contact, so a landing sound that read vel.y afterwards always heard zero.
    const fallSpeed = Math.abs(this.vel.y);
    const steps = clamp(Math.ceil(dt / 0.016), 1, 4);
    const sdt = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.moveAxis('x', this.vel.x * sdt);
      this.moveAxis('z', this.vel.z * sdt);
      this.moveAxis('y', this.vel.y * sdt);
    }

    const landed = this.groundProbe();
    if (landed && !this.grounded) {
      this.landSpeed = +fallSpeed.toFixed(3);
      if (this.onLand) this.onLand(fallSpeed, this.inWater);
    }
    this.grounded = landed;
    // Standing on rock with no push away from it: hold the body still instead of
    // letting gravity accumulate a velocity that the next probe has to undo.
    if (this.grounded && sign * this.vel.y < 0) this.vel.y = 0;

    // Water drags the fall: a drop into the lake is a landing, not a splat.
    if (this.inWater) this.vel.y *= Math.max(0, 1 - 2.2 * dt);

    // ---------- footsteps ----------
    // Paced by distance, not time, so running strides faster than walking and
    // standing still is silent.
    const speed = Math.hypot(this.vel.x, this.vel.z);
    if (this.grounded && speed > 0.7) {
      this.step += speed * dt;
      if (this.step >= CFG.stepStride) {
        this.step -= CFG.stepStride;
        if (this.onStep) this.onStep(this.inWater, speed);
      }
    } else if (!this.grounded) {
      this.step = 0;
    }
  }
}
