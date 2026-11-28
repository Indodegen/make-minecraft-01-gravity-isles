// Capture the entry's screenshots: one real render per scene in shots.json,
// written as JPEG under screenshots/. Enforces the gate caps while capturing
// (1280x720, each file <= 256 KiB) and fails the run if a scene logs an error.
//
//   node tools/capture.mjs            # all scenes
//   node tools/capture.mjs 3-flip     # one scene by name
//
// Serve the game with `node serve.ts` first. GI_URL overrides the origin.
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { launchChromium, openPage, waitForShot, reportErrors, flag } from './chrome.mjs';

const WIDTH = 1280;
const HEIGHT = 720;
const MAX_BYTES = 256 * 1024;
const START_QUALITY = Number(flag('quality', 92));
const MIN_QUALITY = Number(flag('min-quality', 55));
// An optional positional filter, so one scene can be re-shot without touching
// the rest of the set.
const only = process.argv[2] || null;

const scenes = JSON.parse(readFileSync(new URL('../shots.json', import.meta.url), 'utf8'))
  .filter((scene) => !only || scene.name.startsWith(only) || scene.name.includes(only));
if (!scenes.length) {
  console.error(`no scene matching ${only}`);
  process.exit(2);
}
if (!only && (scenes.length < 3 || scenes.length > 4)) {
  console.error(`shots.json lists ${scenes.length} scenes; the gate takes 3 or 4`);
  process.exit(2);
}

const outDir = new URL('../screenshots/', import.meta.url);
mkdirSync(outDir, { recursive: true });

const browser = await launchChromium({ viewport: { width: WIDTH, height: HEIGHT } });
let total = 0;
let failed = false;
try {
  for (const scene of scenes) {
    const { page, errors } = await openPage(browser, scene.query);
    try {
      await waitForShot(page);
      // Let the staging caption and the last fade settle before the shutter. A
      // scene may ask for longer (the title's camera keeps orbiting), and a hold
      // per scene in shots.json keeps that choice beside the query.
      await new Promise((resolve) => setTimeout(resolve, scene.holdMs ?? 350));

      const viewport = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
      if (viewport.w !== WIDTH || viewport.h !== HEIGHT) {
        errors.push(`[viewport] ${viewport.w}x${viewport.h}, expected ${WIDTH}x${HEIGHT}`);
      }

      const path = new URL(scene.name, outDir).pathname;
      let quality = START_QUALITY;
      let bytes = Infinity;
      // Re-encode at lower quality until the file fits the gate's cap. The last
      // encode wins, so the loop must end on one that fits, not on q=MIN_QUALITY.
      while (quality >= MIN_QUALITY) {
        await page.screenshot({ path, type: 'jpeg', quality });
        bytes = statSync(path).size;
        if (bytes <= MAX_BYTES) break;
        quality -= 6;
      }
      total += bytes;
      if (bytes > MAX_BYTES) {
        errors.push(`[size] ${scene.name} still ${bytes} bytes at q${quality}`);
      }
      if (reportErrors(errors, `ERRORS in ${scene.name}`)) failed = true;
      console.log(`${scene.name}  ${bytes} B  q${quality}  ${viewport.w}x${viewport.h}  — ${scene.caption ?? ''}`);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}

console.log(`${scenes.length} screenshot(s), ${(total / 1024).toFixed(1)} KiB total, cap ${MAX_BYTES / 1024} KiB each`);
if (failed) process.exitCode = 1;
