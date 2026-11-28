// Dev-only terrain map: prints an ASCII plan of both islands' solid columns
// (character = number of solid blocks in the column) so edge gaps are visible.
//
//   node tools/map.mjs [seed] [step]
//
// Legend: . = empty column, 1-9 = blocks in the column, + = ten or more.
import { launchChromium, openPage, reportErrors, flag } from './chrome.mjs';

const positional = process.argv.slice(2).filter((arg) => !arg.startsWith('-'));
const seed = Number(flag('seed', positional[0] || 7));
const step = Number(flag('step', positional[1] || 3));
if (!Number.isInteger(seed) || seed <= 0) {
  console.error(`bad seed ${seed}`);
  process.exit(2);
}
if (!Number.isInteger(step) || step < 1 || step > 12) {
  console.error(`bad step ${step}; use 1..12`);
  process.exit(2);
}

const browser = await launchChromium({ viewport: { width: 640, height: 360 } });
try {
  const { page, errors } = await openPage(browser, `?shot=none&seed=${seed}`, {
    viewport: { width: 640, height: 360 },
  });
  const out = await page.evaluate((stepSize) => {
    const w = window.__gravity.world;
    const rows = [];
    const thin = [];
    let solidColumns = 0;
    let groundColumns = 0;
    let skyColumns = 0;
    let deepest = 0;
    for (let z = 0; z < w.depth; z += stepSize) {
      let line = '';
      for (let x = 0; x < w.width; x += stepSize) {
        let count = 0;
        for (let y = 0; y < w.height; y++) if (w.solid(x, y, z)) count++;
        if (count > 0) solidColumns++;
        if (w.groundSurface(x, z) >= 0) groundColumns++;
        if (w.skyCeiling(x, z) >= 0) skyColumns++;
        if (count > deepest) deepest = count;
        line += count === 0 ? '.' : count < 10 ? String(count) : '+';
        // Ground columns the rim should have tapered but that sit as thin rims.
        if (w.groundField(x, z) > 0 && count < 3) thin.push({ x, z, count });
      }
      rows.push(line);
    }
    return {
      seed: w.seed, rows, thin: thin.slice(0, 20), thinCount: thin.length,
      solidColumns, groundColumns, skyColumns, deepest,
    };
  }, step);
  console.log(
    `seed=${out.seed} step=${step} solidColumns=${out.solidColumns} groundColumns=${out.groundColumns}`
    + ` skyColumns=${out.skyColumns} deepest=${out.deepest} thinColumns=${out.thinCount}`,
  );
  out.rows.forEach((row) => console.log(row));
  if (out.thinCount) console.log('thin sample', JSON.stringify(out.thin));
  if (reportErrors(errors)) process.exitCode = 1;
} finally {
  await browser.close();
}
