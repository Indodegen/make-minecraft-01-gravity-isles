// Low-level chunk probe: proves a raw block write lands at the expected index in
// the chunk's byte array, and that a chunk is created on demand.
//
//   node tools/_dbg.mjs [seed]
import { launchChromium, openPage, reportErrors } from './chrome.mjs';

const seed = Number(process.argv[2] || 7);
const browser = await launchChromium({ viewport: { width: 800, height: 450 } });
try {
  const { page, errors } = await openPage(browser, `?shot=none&seed=${seed}`, {
    viewport: { width: 800, height: 450 },
  });
  const result = await page.evaluate(() => {
    const w = window.__gravity.world;
    const size = w.chunkSize;
    // One probe per island: a ground chunk (y=100 is between the isles and air
    // on every seed) and the sky isle's own chunk at the top of the slab.
    const probes = [
      { x: 44, y: 100, z: 20, id: 1 },
      { x: 52, y: 118, z: 52, id: 7 },
    ];
    const rows = probes.map(({ x, y, z, id }) => {
      const before = w.getBlock(x, y, z);
      w.rawSet(x, y, z, id);
      const after = w.getBlock(x, y, z);
      const cx = Math.floor(x / size);
      const cz = Math.floor(z / size);
      const data = w.chunks.get(`${cx},${cz}`);
      const lx = x - cx * size;
      const lz = z - cz * size;
      const index = (y * size + lz) * size + lx;
      return {
        x, y, z, id, before, after,
        dataAt: data ? data[index] : null,
        ok: before === 0 && after === id && Boolean(data) && data[index] === id,
      };
    });
    return {
      probes: rows,
      chunks: w.chunks.size,
      // Off the slab, a read is air rather than an exception.
      outside: w.getBlock(-1, 0, 0) === 0 && w.getBlock(w.width, 0, 0) === 0,
      ok: rows.every((row) => row.ok),
    };
  });
  console.log(JSON.stringify({ seed, ...result, errors }, null, 2));
  if (!result.ok || reportErrors(errors)) process.exitCode = 1;
} finally {
  await browser.close();
}
