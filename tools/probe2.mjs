// Dev-only terrain probe: loads the unstaged title scene (so no shot staging has
// changed the world) and prints the numbers a capture pose has to fit: lake rim
// columns for the pier, the sky isle's underside grid for the deck.
//
//   node tools/probe2.mjs [seed]
//
// Launch and page handling come from chrome.mjs: this probe used to carry its own
// copy of the WebGL policy and the local-network override, which drifted every
// time the browser flags changed.
import { launchChromium, openPage, reportErrors, flag } from './chrome.mjs';

const positional = process.argv.slice(2).filter((arg) => !arg.startsWith('-'));
const seed = Number(flag('seed', positional[0] || 20261128));
if (!Number.isInteger(seed) || seed <= 0) {
  console.error(`bad seed ${seed}`);
  process.exit(2);
}

const browser = await launchChromium({ viewport: { width: 800, height: 450 } });
try {
  const { page, errors } = await openPage(browser, `?shot=none&seed=${seed}`, {
    viewport: { width: 800, height: 450 },
  });
  const out = await page.evaluate(() => {
    const g = window.__gravity;
    const w = g.world;
    const sea = 40;
    // Every dry column on the lake rim: the pier has to start from one of these.
    const rim = [];
    for (let z = 16; z <= 60; z++) {
      for (let x = 44; x <= 82; x++) {
        const h = w.groundSurface(x, z);
        if (h < sea || h > sea + 1) continue;
        const wet = [[1, 0], [-1, 0], [0, 1], [0, -1]]
          .filter(([dx, dz]) => w.groundSurface(x + dx, z + dz) < sea).length;
        if (wet >= 2 && w.isAir(x, h + 1, z) && w.isAir(x, h + 2, z)) {
          rim.push({ x, z, h, wet });
        }
      }
    }
    // The sky isle's underside over a grid, so a deck can sit flush in its hollows.
    const ceil = [];
    for (let z = 34; z <= 58; z += 1) {
      const row = [];
      for (let x = 40; x <= 62; x += 1) row.push(w.ceil[w.columnIndex(x, z)]);
      ceil.push({ z, row });
    }
    const groundRow = [];
    for (let z = 38; z <= 56; z += 2) {
      const row = [];
      for (let x = 38; x <= 64; x += 2) row.push(w.groundSurface(x, z));
      groundRow.push({ z, row });
    }
    return {
      seed: w.seed,
      centers: { ground: w.groundCenter, sky: w.skyCenter },
      lake: w.lake,
      crystals: g.crystals.map((c) => ({ ...c.spot })),
      wells: g.wells.map((c) => ({ ...c.spot })),
      rimCount: rim.length,
      rim: rim.slice(0, 24),
      ceil,
      groundRow,
    };
  });
  console.log(JSON.stringify(out, null, 1));
  if (reportErrors(errors)) process.exitCode = 1;
} finally {
  await browser.close();
}
