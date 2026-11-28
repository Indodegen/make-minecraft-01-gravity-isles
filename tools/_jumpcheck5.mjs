// Jump-feel check, deterministic: the page's own frame loop is parked and
// player.update is stepped by hand at a fixed 1/60 s, so a press made a few
// frames before touchdown must be spent the moment the body lands, and a press
// made just after stepping off a ledge must still lift the body.
//
//   node tools/_jumpcheck5.mjs [--seed 20261128]
import { launchChromium, openPage, reportErrors, flag } from './chrome.mjs';

const seed = Number(flag('seed', 20261128));
const browser = await launchChromium();
try {
  const { page, errors } = await openPage(browser, `?seed=${seed}`);
  await new Promise((r) => setTimeout(r, 600));
  await page.keyboard.press('Enter');
  await page.waitForFunction('window.__gravity.state.phase === "playing"', { timeout: 10000 });

  const result = await page.evaluate(() => {
    const g = window.__gravity;
    const p = g.player;
    // Park the running loop: it only steps the player while phase is 'playing'.
    g.setPhase('paused');
    const idle = { forward: false, back: false, left: false, right: false, jump: false, sprint: false };
    const DT = 1 / 60;

    // A clear column with a ledge beside it: the coyote check needs somewhere
    // the body can actually step off, not just open sky overhead.
    const findColumn = () => {
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (let x = 24; x < 72; x++) {
        for (let z = 24; z < 72; z++) {
          const top = g.surface(x, z);
          if (!Number.isFinite(top)) continue;
          if (g.world.solid(x, top + 1, z) || g.world.solid(x, top + 2, z)) continue;
          for (const [dx, dz] of dirs) {
            const next = g.surface(x + dx, z + dz);
            if (Number.isFinite(next) && top - next >= 2) {
              return { x, z, top, dx, dz };
            }
          }
        }
      }
      return null;
    };
    const col = findColumn();
    if (!col) return { fatal: 'no clear column near spawn' };

    const drop = (height) => {
      p.pos = { x: col.x + 0.5, y: col.top + 1 + height + 0.9, z: col.z + 0.5 };
      p.vel = { x: 0, y: 0, z: 0 };
      p.gravitySign = -1;
      p.grounded = false;
      p.coyote = 0;
      p.jumpBuffer = 0;
      p.jumpHeld = false;
    };

    // 1. A plain short press while standing: jump fires on the next step.
    drop(0);
    for (let i = 0; i < 240; i++) p.update(DT, idle); // settle
    const standing = { grounded: p.grounded, y: +p.pos.y.toFixed(3) };
    p.update(DT, { ...idle, jump: true });
    const afterPress = { vy: +p.vel.y.toFixed(2), grounded: p.grounded };
    p.update(DT, idle);

    // 2. The buffer: press 0.10 s before touchdown, then repeat the same fall.
    drop(1.2);
    let landAt = 0;
    while (!p.grounded && landAt < 240) { p.update(DT, idle); landAt++; }

    drop(1.2);
    const lead = 6; // 6 frames = 0.10 s, inside the 0.14 s buffer
    let buffered = null;
    for (let i = 1; i <= landAt + 4; i++) {
      const press = i === landAt - lead;
      p.update(DT, press ? { ...idle, jump: true } : idle);
      if (buffered === null && p.vel.y > 1) {
        buffered = { frame: i, landFrame: landAt, vy: +p.vel.y.toFixed(2) };
      }
    }

    // 3. A press far too early (0.4 s before landing) must expire, not fire late.
    drop(3.2);
    p.update(DT, { ...idle, jump: true });
    let staleFired = false;
    for (let i = 0; i < 120; i++) {
      p.update(DT, idle);
      if (p.vel.y > 1) staleFired = true;
    }

    // 4. Coyote: step off the lip, wait two airborne frames, then press. Coyote
    // time is tested on its own here — the press comes well after the body has
    // left the ground, so nothing but the grace window can lift it.
    drop(0);
    while (!p.grounded) p.update(DT, idle);
    let airborne = false;
    for (let i = 0; i < 120 && !airborne; i++) {
      p.vel.x = 4 * (col.dx ?? 1);
      p.vel.z = 4 * (col.dz ?? 0);
      p.update(DT, idle);
      if (!p.grounded) airborne = true;
    }
    p.update(DT, idle); // one more airborne frame
    const coyoteBefore = +p.coyote.toFixed(3);
    p.update(DT, { ...idle, jump: true });
    const coyote = { airborne, coyoteBefore, coyote: +p.coyote.toFixed(3), vy: +p.vel.y.toFixed(2) };

    // 5. The window must close: stay airborne well past CFG.coyote, then press.
    // A jump here would mean the body can jump on air at any time.
    drop(6);
    for (let i = 0; i < 30; i++) p.update(DT, idle); // 0.5 s of falling
    const lateCoyote = +p.coyote.toFixed(3);
    p.update(DT, { ...idle, jump: true });
    const lateJump = { airborne: !p.grounded, vy: +p.vel.y.toFixed(2) };

    // 6. Holding jump must not turn into a pogo stick: one rising edge, then the
    // button stays down through the landing and no second lift may fire.
    drop(0);
    while (!p.grounded) p.update(DT, idle);
    let lifts = 0;
    let lastVy = p.vel.y;
    for (let i = 0; i < 150; i++) {
      p.update(DT, { ...idle, jump: true });
      if (lastVy <= 0.01 && p.vel.y > 1) lifts++;
      lastVy = p.vel.y;
    }
    const hold = { lifts, grounded: p.grounded };

    return { col, standing, afterPress, landAt, lead, buffered, staleFired, coyote, lateCoyote, lateJump, hold };
  });

  const checks = {
    standing: result.standing?.grounded === true,
    jumped: (result.afterPress?.vy ?? 0) > 0,
    buffered: Boolean(result.buffered),
    staleExpired: result.staleFired === false,
    // Airborne, the window was still open when the press landed, and it jumped.
    coyote: result.coyote?.airborne === true && result.coyote.coyoteBefore > 0 && result.coyote.vy > 0,
    coyoteExpires: result.lateCoyote === 0 && (result.lateJump?.vy ?? 0) <= 0,
    heldOnce: result.hold?.lifts === 1,
  };
  const pass = Object.values(checks).every(Boolean);
  console.log(JSON.stringify({ seed, checks, pass, result, errors }, null, 2));
  if (reportErrors(errors) || result.fatal || !pass) process.exitCode = 1;
} finally {
  await browser.close();
}
