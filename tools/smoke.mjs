// Dev-only smoke tool. Loads one staged ?shot= scene in headless Chromium,
// waits for window.__shotReady, reports console/page/request errors, prints a
// small state summary and writes a PNG plus its JSON beside it.
//
//   node tools/smoke.mjs <shot> <out.png> [width] [height] [seed]
//
// Exits nonzero when the scene fails to become ready or logs any error.
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { launchChromium, openPage, waitForShot, reportErrors, flag } from './chrome.mjs';

const shot = process.argv[2] || 'mine';
const out = process.argv[3] || `/tmp/preview-${shot}.png`;
const width = Number(flag('width', process.argv[4] || 1280));
const height = Number(flag('height', process.argv[5] || 720));
// Keep the positional seed working beside --seed, so old habits and the flag
// style the other tools use both land on the same value.
const seed = Number(flag('seed', process.argv[6] || 20261128));
if (![width, height, seed].every((n) => Number.isInteger(n) && n > 0)) {
  console.error('width, height and seed must be positive integers');
  process.exit(2);
}

const browser = await launchChromium({ viewport: { width, height } });
try {
  const t0 = Date.now();
  const { page, errors } = await openPage(browser, `?shot=${shot}&seed=${seed}`, {
    viewport: { width, height },
  });
  page.on('requestfailed', (request) => {
    errors.push(`[requestfailed] ${request.url()} ${request.failure()?.errorText}`);
  });
  try {
    await waitForShot(page);
  } catch (error) {
    errors.push(`[timeout] __shotReady never set (${error.message})`);
  }
  // Let the staged frame settle and the toast animations finish.
  await new Promise((resolve) => setTimeout(resolve, 500));

  const info = await page.evaluate(() => {
    const g = window.__gravity;
    if (!g) return { missing: true };
    const dir = new g.THREE.Vector3();
    g.camera.getWorldDirection(dir);
    const canvas = document.getElementById('view');
    const gl = g.renderer.getContext();
    return {
      three: g.THREE.REVISION,
      phase: g.state.phase,
      seed: g.world.seed,
      player: { x: +g.player.pos.x.toFixed(2), y: +g.player.pos.y.toFixed(2), z: +g.player.pos.z.toFixed(2) },
      gravity: g.player.gravitySign,
      grounded: g.player.grounded,
      chunks: g.world.meshes.size,
      crystals: g.state.crystals,
      placed: g.state.placed,
      score: g.stats().score,
      camera: { x: +g.camera.position.x.toFixed(2), y: +g.camera.position.y.toFixed(2), z: +g.camera.position.z.toFixed(2) },
      camDir: { x: +dir.x.toFixed(2), y: +dir.y.toFixed(2), z: +dir.z.toFixed(2) },
      canvas: { w: canvas.width, h: canvas.height },
      gl: { vendor: gl.getParameter(gl.VENDOR), renderer: gl.getParameter(gl.RENDERER) },
      draws: g.renderer.info.render.calls,
      triangles: g.renderer.info.render.triangles,
    };
  });

  mkdirSync(dirname(out), { recursive: true });
  await page.screenshot({ path: out });
  const bytes = statSync(out).size;
  writeFileSync(
    out.replace(/\.png$/, '.json'),
    JSON.stringify({ shot, seed, size: { width, height }, ms: Date.now() - t0, bytes, info, errors }, null, 2),
  );
  console.log(JSON.stringify({ shot, out, bytes, ms: Date.now() - t0, info, errors }, null, 2));
  if (reportErrors(errors) || info.missing) process.exitCode = 1;
} finally {
  await browser.close();
}
