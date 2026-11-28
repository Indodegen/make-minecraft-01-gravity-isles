// Dev-only pose tuner: load one staged scene, then re-shoot it from a list of
// candidate poses and write a PNG for each. Not part of game/.
//
//   node tools/tune.mjs ceiling poses.json
//
// A pose is one of:
//   { "name", "fov", "player": { "x","y","z","yaw","pitch","roll","gravity" } }
//   { "name", "fov", "camera": { "x","y","z","lookAt":[x,y,z], "roll" }, "hideUi": true }
//
// Launch details are shared with the other tools through chrome.mjs.
import { existsSync, readFileSync } from 'node:fs';
import { launchChromium, openPage, waitForShot, reportErrors } from './chrome.mjs';

const shot = process.argv[2] || 'ceiling';
const file = process.argv[3];
const seed = Number(process.argv[4] || 7);

if (!file || !existsSync(file)) {
  console.error(`usage: node tools/tune.mjs <shot> <poses.json> [seed] (missing ${file ?? 'pose file'})`);
  process.exit(2);
}

const browser = await launchChromium();
try {
  const { page, errors } = await openPage(browser, `?shot=${shot}&seed=${seed}`);
  await waitForShot(page);

  const poses = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(poses) || poses.length === 0) {
    throw new Error(`${file} must hold a non-empty array of poses`);
  }
  for (const pose of poses) {
    await page.evaluate((p) => {
      const g = window.__gravity;
      g.camera.fov = p.fov ?? 74;
      g.camera.updateProjectionMatrix();
      if (p.player) {
        const pl = p.player;
        g.player.pos = { x: pl.x, y: pl.y, z: pl.z };
        g.player.vel = { x: 0, y: 0, z: 0 };
        g.player.gravitySign = pl.gravity ?? -1;
        g.aim(pl.yaw ?? 0, pl.pitch ?? 0);
        g.setRoll(pl.roll ?? 0);
        g.setPhase(p.phase ?? 'playing');
      }
      if (p.camera) {
        const c = p.camera;
        g.camera.position.set(c.x, c.y, c.z);
        g.camera.up.set(0, 1, 0);
        g.camera.lookAt(c.lookAt[0], c.lookAt[1], c.lookAt[2]);
        if (c.roll) g.camera.rotateZ(c.roll);
        // A free camera is the shot's whole point, so the body must not drive
        // the view back to its own eye on the next frame.
        g.freeCamera(true);
        g.setPhase(p.phase ?? 'dead');
      }
      // A raw survey pose wants the world, not a card over it.
      if (p.hideUi) {
        g.hud.screen(null);
        g.hud.show(false);
      }
      g.refreshHud();
    }, pose);
    await new Promise((r) => setTimeout(r, 700));
    const out = `/tmp/tune-${pose.name}.png`;
    await page.screenshot({ path: out });
    console.log(JSON.stringify({ name: pose.name, out }));
  }
  if (reportErrors(errors)) process.exitCode = 1;
} finally {
  await browser.close();
}
