// Voxel ray casting. Walk the grid cell by cell from the eye until a solid block
// is hit, and remember which face the ray came through: that face decides where
// a placed block goes.

// The cell the eye sits in has no entry face. This picks the axis the ray points
// down hardest, and returns the side of that block the eye is on, so a block
// placed against an overhanging cell lands outside the body rather than in it.
function insideFace(dir) {
  const ax = Math.abs(dir.x);
  const ay = Math.abs(dir.y);
  const az = Math.abs(dir.z);
  if (ax >= ay && ax >= az) return [dir.x > 0 ? -1 : 1, 0, 0];
  if (ay >= az) return [0, dir.y > 0 ? -1 : 1, 0];
  return [0, 0, dir.z > 0 ? -1 : 1];
}

// Distance along the ray to the next boundary on one axis, normalised so that a
// step of one cell is a step of one unit of t.
function firstBoundary(cell, step, pos) {
  if (step > 0) return cell + 1 - pos;
  if (step < 0) return pos - cell;
  return Infinity;
}

export function pickBlock(world, origin, direction, maxDist) {
  const dir = direction;
  // A zero-length ray has no direction to step in; report nothing rather than
  // walking the grid on infinities.
  if (dir.x * dir.x + dir.y * dir.y + dir.z * dir.z < 1e-12) return null;

  let x = Math.floor(origin.x);
  let y = Math.floor(origin.y);
  let z = Math.floor(origin.z);

  const stepX = dir.x > 0 ? 1 : dir.x < 0 ? -1 : 0;
  const stepY = dir.y > 0 ? 1 : dir.y < 0 ? -1 : 0;
  const stepZ = dir.z > 0 ? 1 : dir.z < 0 ? -1 : 0;

  const tDeltaX = stepX === 0 ? Infinity : Math.abs(1 / dir.x);
  const tDeltaY = stepY === 0 ? Infinity : Math.abs(1 / dir.y);
  const tDeltaZ = stepZ === 0 ? Infinity : Math.abs(1 / dir.z);

  let tMaxX = firstBoundary(x, stepX, origin.x) * tDeltaX;
  let tMaxY = firstBoundary(y, stepY, origin.y) * tDeltaY;
  let tMaxZ = firstBoundary(z, stepZ, origin.z) * tDeltaZ;

  // A block the eye is already inside still counts (rare, but kind to players).
  if (world.targetable(x, y, z)) {
    return { x, y, z, face: insideFace(dir), dist: 0 };
  }

  let nx = 0;
  let ny = 0;
  let nz = 0;
  let t = 0;
  let steps = 0;
  // A hard cap on cell visits, so a degenerate ray can never spin here even if
  // a direction arrives with a NaN component.
  const stepLimit = Math.ceil(maxDist * 3) + 8;

  while (t <= maxDist && steps++ < stepLimit) {
    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      x += stepX;
      t = tMaxX;
      tMaxX += tDeltaX;
      nx = -stepX; ny = 0; nz = 0;
    } else if (tMaxY < tMaxZ) {
      y += stepY;
      t = tMaxY;
      tMaxY += tDeltaY;
      nx = 0; ny = -stepY; nz = 0;
    } else {
      z += stepZ;
      t = tMaxZ;
      tMaxZ += tDeltaZ;
      nx = 0; ny = 0; nz = -stepZ;
    }
    if (t > maxDist) break;
    if (world.targetable(x, y, z)) {
      // The distance lets the HUD fade the highlight at the edge of the arm, so
      // a block barely in reach does not look the same as one at your feet.
      return { x, y, z, face: [nx, ny, nz], dist: Math.max(0, t) };
    }
  }
  return null;
}
