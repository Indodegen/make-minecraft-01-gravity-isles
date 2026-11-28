// Dev-only terrain probe for one staged scene: prints the surface heights
// around the lake so a pose can be chosen from real numbers instead of a guess.
//
//   node tools/probe-tmp.mjs [shot] [seed]
//
// This was a scratch file with its own browser launch; it now shares chrome.mjs
// like the other tools, which keeps the WebGL policy in one place.
import { launchChromium, openPage, waitForShot, reportErrors } from './chrome.mjs';

const shot = process.argv[2] || 'play';
const seed = Number(process.argv[3] || 7);

const browser = await launchChromium({ viewport: { width: 1280, height: 720 } });
try {
  const { page, errors } = await openPage(browser, `?shot=${shot}&seed=${seed}`);
  await waitForShot(page);
  const data = await page.evaluate(() => {
    const g = window.__gravity;
    const w = g.world;
    const rows = [];
    for (let z = 30; z <= 48; z += 1) {
      const row = [];
      for (let x = 50; x <= 70; x += 1) row.push(w.groundSurface(x, z));
      rows.push({ z, row });
    }
    return {
      lake: w.lake,
      ground: w.groundCenter,
      sky: w.skyCenter,
      player: { ...g.player.pos },
      yaw: g.player.yaw,
      pitch: g.player.pitch,
      ceilAtCenter: w.ceil[w.columnIndex(51, 46)],
      surfaceCenter: w.groundSurface(48, 48),
      crystals: g.crystals.map((c) => c.spot),
      rows,
    };
  });
  console.log(JSON.stringify(data, null, 1));
  if (reportErrors(errors)) process.exitCode = 1;
} finally {
  await browser.close();
}
