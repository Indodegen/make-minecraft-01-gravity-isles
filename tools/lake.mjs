// Dev probe: where the lake's water actually is, and which staged jetty site
// the mine scene picked. Prints an ASCII water map so a bad shore search is
// obvious at once, and fails if the scene could not place a site.
//
//   node tools/lake.mjs [--seed 20261128]
import { launchChromium, openPage, waitForShot, reportErrors, flag } from './chrome.mjs';

const seed = Number(flag('seed', 20261128));
const browser = await launchChromium({ viewport: { width: 1280, height: 720 } });
try {
  const { page, errors } = await openPage(browser, `?shot=mine&seed=${seed}`);
  await waitForShot(page);
  const data = await page.evaluate(() => {
    const g = window.__gravity;
    const w = g.world;
    const rows = [];
    for (let z = 16; z <= 68; z += 2) {
      let row = '';
      for (let x = 28; x <= 84; x += 2) {
        const b = w.getBlock(x, 40, z);
        row += b === 8 ? '~' : w.groundSurface(x, z) >= 42 ? '#' : '.';
      }
      rows.push(row);
    }
    const site = g.__site;
    let deck = null;
    const gap = [];
    let deckBlocks = 0;
    let waterCols = 0;
    for (let x = 30; x < 82; x++) {
      for (let z = 20; z < 70; z++) if (w.getBlock(x, 40, z) === 8) waterCols++;
    }
    if (site) {
      deck = [];
      for (let i = 0; i <= 13; i++) {
        const x = Math.round(site.x + site.ux * i);
        const z = Math.round(site.z + site.uz * i);
        const block = w.getBlock(x, site.h + 1, z);
        if (i >= 1 && i <= 12) {
          if (block === 0) gap.push(i);
          else deckBlocks++;
        }
        deck.push({ i, x, z, surf: w.groundSurface(x, z), deck: block });
      }
    }
    return { site, deck, gap, deckBlocks, rows, waterCols, player: { ...g.player.pos } };
  });
  console.log(
    `seed=${seed} waterCols=${data.waterCols} deckBlocks=${data.deckBlocks}`
    + ` gap=${JSON.stringify(data.gap)} site=${JSON.stringify(data.site)}`,
  );
  console.log(data.rows.join('\n'));
  if (data.deck) {
    console.log(data.deck.map((c) => `${c.i}:${c.x},${c.z} surf=${c.surf} blk=${c.deck}`).join('\n'));
  }
  // The shot's whole point is a middle span cut clean out: exactly two missing
  // cells at i=4 and i=5, with solid deck on both sides.
  const gapOk = data.gap.length === 2 && data.gap[0] === 4 && data.gap[1] === 5;
  if (!gapOk) {
    console.error(`the mined span is ${JSON.stringify(data.gap)}; expected [4, 5]`);
    process.exitCode = 1;
  }
  if (!data.site) {
    console.error('the mine scene found no jetty site');
    process.exitCode = 1;
  }
  if (reportErrors(errors)) process.exitCode = 1;
} finally {
  await browser.close();
}
