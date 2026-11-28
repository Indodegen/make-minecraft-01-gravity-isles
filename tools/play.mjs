// Dev-only play check: no staged shot. Starts the game the way a player does,
// picks a block, jumps, mines and places through the real input handlers,
// collects a crystal (which must flip gravity), falls into the void and
// restarts. Then a second page collects all eight and checks the win card.
// Watches for page errors throughout.
//
//   node tools/play.mjs [--seed 20261128]
import { launchChromium, openPage, reportErrors, flag } from './chrome.mjs';

const seed = Number(flag('seed', 20261128));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const browser = await launchChromium();
let result = null;
const failures = [];
const check = (ok, reason) => {
  if (!ok) failures.push(reason);
  return ok;
};

// Dispatch a real DOM mouse event on the canvas: the game's own listeners, not a
// shortcut into the action functions.
const mouse = (page, type, button, target = '#view') => page.evaluate((kind, btn, sel) => {
  const el = sel === '#view' ? document.getElementById('view') : window;
  el.dispatchEvent(new MouseEvent(kind, { button: btn, bubbles: true }));
}, type, button, target);

// Move the body onto a shard and wait for the frame loop to score it.
const standOnShard = (page, island) => page.evaluate((side) => {
  const g = window.__gravity;
  const entity = g.crystals.find((c) => !c.collected && (side ? c.spot.island === side : true));
  if (!entity) return null;
  const spot = entity.spot;
  const up = spot.island === 'ground' ? -1 : 1;
  g.player.gravitySign = up;
  // Stand on the gravity side that owns the shard: landing inside its cell can
  // put the box inside the isle, and a body that falls through the rim never
  // gets within reach of the next shard.
  g.player.pos = { x: spot.x, y: spot.y - up * 0.45, z: spot.z };
  g.player.vel = { x: 0, y: 0, z: 0 };
  return spot;
}, island);

try {
  const { page, errors } = await openPage(browser, `?seed=${seed}`);
  await sleep(900);

  const before = await page.evaluate(() => ({
    slots: document.querySelectorAll('#hotbar .slot').length,
    phase: window.__gravity.state.phase,
    seed: window.__gravity.world.seed,
  }));
  check(before.slots === 7 && before.phase === 'title', `title screen: ${before.slots} slots, phase ${before.phase}`);
  check(before.seed === seed, `world seed ${before.seed}, expected ${seed}`);

  // Enter starts the run; 7 picks nightsoil; a held Space leaves the ground.
  await page.keyboard.press('Enter');
  await page.waitForFunction('window.__gravity.state.phase === "playing"', { timeout: 10000 });
  await page.keyboard.press('Digit7');
  const jumpStart = await page.evaluate(() => window.__gravity.player.pos.y);
  await page.keyboard.down('Space');
  // Hold until the body actually rises: a software-rendered frame can be longer
  // than any fixed press, and a press released between frames is lost.
  await page.waitForFunction(
    `window.__gravity.player.pos.y > ${jumpStart + 0.05}`,
    { timeout: 15000 },
  ).catch(() => {});
  await page.keyboard.up('Space');
  await sleep(100);
  const playing = await page.evaluate(() => {
    const g = window.__gravity;
    return {
      phase: g.state.phase,
      selected: g.state.selected,
      slot: document.querySelectorAll('#hotbar .slot')[g.state.selected]?.querySelector('.label')?.textContent,
      y: +g.player.pos.y.toFixed(2),
      grounded: g.player.grounded,
      hudOn: document.getElementById('hud').classList.contains('on'),
    };
  });
  check(playing.selected === 6 && playing.slot === 'NIGHTSOIL', `digit key selected ${playing.selected} (${playing.slot})`);
  check(playing.hudOn, 'the HUD did not show after the run started');
  check(playing.y > jumpStart + 0.05, `jump did not lift the body: ${jumpStart.toFixed(2)} -> ${playing.y.toFixed(2)}`);

  // Mine through the canvas mousedown path, looking straight down at the isle.
  await page.evaluate(() => window.__gravity.aim(window.__gravity.player.yaw, -1.45));
  await sleep(300);
  const minedBefore = await page.evaluate(() => window.__gravity.state.mined);
  await mouse(page, 'mousedown', 0);
  await page.waitForFunction(
    `window.__gravity.state.mined > ${minedBefore}`,
    { timeout: 15000 },
  ).catch(() => {});
  await mouse(page, 'mouseup', 0, 'window');
  const minedAfter = await page.evaluate(() => window.__gravity.state.mined);

  // Place on flat ground four blocks ahead, well clear of the player's box.
  const site = await page.evaluate(() => {
    const g = window.__gravity;
    const w = g.world;
    for (let z = 40; z <= 56; z++) {
      for (let x = 40; x <= 56; x++) {
        const h = w.groundSurface(x, z);
        if (h < 43) continue;
        let flat = true;
        for (let dz = -1; dz <= 1 && flat; dz++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (w.groundSurface(x + dx, z + dz) !== h) { flat = false; break; }
          }
        }
        if (!flat) continue;
        if (w.solid(x, h + 1, z) || w.solid(x, h + 2, z)) continue;
        g.player.pos = { x: x + 0.5, y: h + 1 + 0.87 + 0.02, z: z + 4.5 };
        g.player.vel = { x: 0, y: 0, z: 0 };
        g.player.gravitySign = -1;
        g.aim(0, -0.36);
        return { x, z, h };
      }
    }
    return null;
  });
  await sleep(350);
  const placedBefore = await page.evaluate(() => window.__gravity.state.placed);
  if (site) {
    await mouse(page, 'mousedown', 2);
    await page.waitForFunction(
      `window.__gravity.state.placed > ${placedBefore}`,
      { timeout: 15000 },
    ).catch(() => {});
    await mouse(page, 'mouseup', 2, 'window');
  }
  const placedAfter = await page.evaluate(() => window.__gravity.state.placed);

  // Collect a shard: proximity must score it and flip gravity upward.
  const crystalsBefore = await page.evaluate(() => window.__gravity.state.crystals);
  const collected = await standOnShard(page, 'ground');
  if (collected) {
    await page.waitForFunction(
      `window.__gravity.state.crystals > ${crystalsBefore}`,
      { timeout: 15000 },
    ).catch(() => {});
  }
  const afterCollect = await page.evaluate(() => ({
    crystals: window.__gravity.state.crystals,
    gravity: window.__gravity.player.gravitySign,
    crystalText: document.getElementById('crystalText').textContent,
  }));

  // The void ends the run; R reloads a fresh seed straight into play.
  await page.evaluate(() => { window.__gravity.player.pos.y = -40; });
  await page.waitForFunction('window.__gravity.state.phase === "dead"', { timeout: 10000 });
  const dead = await page.evaluate(() => ({
    phase: window.__gravity.state.phase,
    card: document.getElementById('dead').classList.contains('on'),
  }));

  await page.keyboard.press('KeyR');
  await page.waitForFunction('window.__gravity && window.__gravity.state.phase === "playing"', { timeout: 60000 });
  const after = await page.evaluate(() => ({
    phase: window.__gravity.state.phase,
    seed: window.__gravity.world.seed,
    url: location.search,
  }));

  check(minedAfter > minedBefore, `mining did not remove a block (${minedBefore} -> ${minedAfter})`);
  check(Boolean(site) && placedAfter > placedBefore, `placing did not set a block (site ${JSON.stringify(site)}, ${placedBefore} -> ${placedAfter})`);
  check(Boolean(collected) && afterCollect.crystals >= 1, 'a ground shard was not collected');
  check(afterCollect.gravity === 1, `collecting a shard left gravity at ${afterCollect.gravity}`);
  check(dead.phase === 'dead' && dead.card, `falling into the void gave phase ${dead.phase}, card ${dead.card}`);
  check(after.phase === 'playing' && after.url.includes('play=1') && after.seed !== seed, `restart gave ${JSON.stringify(after)}`);

  // The other ending: a clean page collects all eight shards by walking to each
  // in turn. That must raise the win card, count every crystal and leave R able
  // to seed a new world. The fall path above deliberately stops early, so the
  // goal line is checked here where a real run can reach it.
  // Close the first page first: two software-rendered 1280x720 scenes on one
  // machine starve each other's animation frames, and this check is frame-bound.
  await page.close();
  const { page: winPage, errors: winErrors } = await openPage(browser, `?seed=${seed}`);
  try {
    // A background tab has its animation frames throttled, and the shard
    // collection happens in the frame loop. Bring this page forward first.
    await winPage.bringToFront();
    await winPage.keyboard.press('Enter');
    await winPage.waitForFunction('window.__gravity.state.phase === "playing"', { timeout: 10000 });
    const total = await winPage.evaluate(() => window.__gravity.crystals.length);
    for (let i = 0; i < total; i++) {
      const beforeCount = await winPage.evaluate(() => window.__gravity.state.crystals);
      await standOnShard(winPage, null);
      await winPage.waitForFunction(
        `window.__gravity.state.crystals > ${beforeCount}`,
        { timeout: 10000 },
      );
    }
    const won = await winPage.evaluate(() => ({
      phase: window.__gravity.state.phase,
      crystals: window.__gravity.state.crystals,
      card: document.getElementById('won').classList.contains('on'),
      text: document.getElementById('crystalText').textContent,
    }));
    await winPage.keyboard.press('KeyR');
    await winPage.waitForFunction('window.__gravity && window.__gravity.state.phase === "playing"', { timeout: 60000 });
    const fresh = await winPage.evaluate(() => ({
      seed: window.__gravity.world.seed,
      url: location.search,
    }));
    check(won.phase === 'won' && won.card && won.crystals === total, `win card: ${JSON.stringify(won)}`);
    check(fresh.seed !== seed && fresh.url.includes('play=1'), `restart after the win: ${JSON.stringify(fresh)}`);
    result = {
      before, playing, mined: { before: minedBefore, after: minedAfter },
      placement: { site, before: placedBefore, after: placedAfter },
      collected, afterCollect, dead, after,
      won: { total, ...won, fresh },
      pass: failures.length === 0,
      failures,
      errors: [...errors, ...winErrors],
    };
  } finally {
    await winPage.close();
  }
  if (failures.length) console.error('FAIL', failures.join('\n  '));
  if (reportErrors(errors) || reportErrors(winErrors) || failures.length) process.exitCode = 1;
} finally {
  await browser.close();
}

console.log(JSON.stringify(result, null, 2));
