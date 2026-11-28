// Dev probe: print the terrain heights along the line from the lake centre
// towards the island centre, so the jetty site can be chosen from real numbers.
//
//   node tools/shore.mjs [--seed 20261128]
//
// Uses the shared Chromium helpers; the earlier copy of the launch policy here
// was the reason a browser-flag change had to be edited in three places.
import { launchChromium, openPage, waitForShot, reportErrors, flag } from './chrome.mjs';

const seed = Number(flag('seed', 20261128));
const browser = await launchChromium({ viewport: { width: 800, height: 450 } });
try {
  const { page, errors } = await openPage(browser, `?shot=title&seed=${seed}`, {
    viewport: { width: 800, height: 450 },
  });
  await waitForShot(page);
  const data = await page.evaluate(() => {
    const w = window.__gravity.world;
    const lake = w.lake;
    const c = w.groundCenter;
    // A unit heading from the lake back towards the island centre.
    let bx = c.x - lake.x;
    let bz = c.z - lake.z;
    const len = Math.hypot(bx, bz) || 1;
    bx /= len;
    bz /= len;
    const line = [];
    for (let r = 0; r <= 24; r++) {
      const x = Math.round(lake.x + bx * r);
      const z = Math.round(lake.z + bz * r);
      line.push({ r, x, z, h: w.groundSurface(x, z) });
    }
    // Also a wide sample: every dry column at the beach shelf near the water,
    // with its distance from the lake centre.
    const shore = [];
    for (let x = 30; x < 85; x += 2) {
      for (let z = 20; z < 70; z += 2) {
        const h = w.groundSurface(x, z);
        if (h !== 41) continue;
        const dl = Math.hypot(x - lake.x, z - lake.z);
        if (Math.abs(dl - lake.r) > 3) continue;
        shore.push({ x, z, h, dl: +dl.toFixed(1) });
      }
    }
    return { lake, center: c, line, shore: shore.slice(0, 40), shoreCount: shore.length };
  });
  console.log(JSON.stringify(data, null, 2));
  if (reportErrors(errors)) process.exitCode = 1;
} finally {
  await browser.close();
}
