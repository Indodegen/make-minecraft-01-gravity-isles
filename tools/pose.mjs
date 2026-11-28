// Dev-only camera/terrain probe for the staged screenshots. Loads one staged
// scene, prints world data, then applies a list of poses to the live game and
// writes a PNG for each. Not part of game/.
//
//   node tools/pose.mjs ceiling poses.json
//   node tools/pose.mjs ceiling --data
//
// A pose: { "name", "x", "y", "z", "yaw", "pitch", "roll", "gravity" }
// x/y/z are the player's centre position.
//
// The browser comes from chrome.mjs, so this tool no longer keeps a second copy
// of the WebGL policy and the local-network override.
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { launchChromium, openPage, waitForShot, reportErrors } from './chrome.mjs';

const shot = process.argv[2] || 'ceiling';
const arg = process.argv[3] || '--data';
const seed = Number(process.argv[4] || 20261128);

const browser = await launchChromium();
try {
  const { page, errors } = await openPage(browser, `?shot=${shot}&seed=${seed}`);
  await waitForShot(page);

  if (arg === '--data') {
    const data = await page.evaluate(() => {
      const g = window.__gravity;
      const w = g.world;
      const row = [];
      for (let x = 20; x <= 80; x += 4) {
        row.push({ x, ground: w.groundSurface(x, 46), ceil: w.ceil[w.columnIndex(x, 46)] });
      }
      const col = [];
      for (let z = 20; z <= 80; z += 4) {
        col.push({ z, ground: w.groundSurface(51, z), ceil: w.ceil[w.columnIndex(51, z)] });
      }
      return {
        seed: w.seed,
        centers: { ground: w.groundCenter, sky: w.skyCenter },
        lake: w.lake,
        crystals: g.crystals.map((c) => ({ ...c.spot })),
        wells: w.wellSpots,
        rowX: row,
        colZ: col,
        player: { ...g.player.pos },
        centerCeil: w.ceil[w.columnIndex(51, 46)],
        standCeil: w.ceil[w.columnIndex(51, 54)],
        blocksAtStand: Array.from({ length: 14 }, (_, k) => {
          const y = 82 + k;
          return { y, id: w.getBlock(51, y, 54) };
        }),
        blocksAtCenter: Array.from({ length: 20 }, (_, k) => {
          const y = 82 + k;
          return { y, id: w.getBlock(51, y, 46) };
        }),
        camera: { x: g.camera.position.x, y: g.camera.position.y, z: g.camera.position.z },
      };
    });
    console.log(JSON.stringify(data, null, 2));
    if (reportErrors(errors)) process.exitCode = 1;
  } else {
    const poses = JSON.parse(readFileSync(arg, 'utf8'));
    if (!Array.isArray(poses) || poses.length === 0) {
      throw new Error(`${arg} must hold a non-empty array of poses`);
    }
    for (const pose of poses) {
      if (!pose || typeof pose.name !== 'string' || !Number.isFinite(pose.x)) {
        throw new Error(`pose ${JSON.stringify(pose)} needs a name and numeric x/y/z`);
      }
      await page.evaluate((p) => {
        const g = window.__gravity;
        g.player.pos = { x: p.x, y: p.y, z: p.z };
        g.player.vel = { x: 0, y: 0, z: 0 };
        g.player.gravitySign = p.gravity ?? -1;
        g.aim(p.yaw, p.pitch);
        g.setRoll(p.roll ?? 0);
        g.setPhase(p.phase ?? 'playing');
        g.refreshHud();
      }, pose);
      // Let the camera lerp and the HUD settle before the shutter.
      await new Promise((r) => setTimeout(r, 700));
      const out = `/tmp/pose-${pose.name}.png`;
      mkdirSync(dirname(out), { recursive: true });
      await page.screenshot({ path: out });
      console.log(JSON.stringify({ name: pose.name, out }));
    }
    if (reportErrors(errors)) process.exitCode = 1;
  }
} finally {
  await browser.close();
}
