// GRAVITY ISLES, a make-minecraft-01 entry (Node 22, standard library only).
//
// The game is this directory's game/ folder: plain static files a desktop browser runs offline
// (game/index.html and its ES modules, plus a vendored Three.js r149 build) and no network request.
// This program copies game/ and screenshots/ from beside this file to /output and writes
// /output/dossier.json with the vendored make.fun library, unchanged.
//
// The game itself: a first-person voxel sandbox with a green ground island, a second island hung
// upside down above it, and gravity wells and crystals that trade which way the player falls.
//
// Serve it locally with `node serve.ts`, then open http://localhost:8080.
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const shotsDir = join(here, 'screenshots');
const gameDir = join(here, 'game');

// The scorer's own caps (reference/gate.json): text_max_bytes shapes the dossier bytes; the others
// refuse an entry the scorer would refuse (more than 4 screenshots or one over 256 KiB; more than
// 993 files in game/ or 48 MiB of game files, in all, or a path under game/ over 1000 bytes).
const LIMITS = {
  shots: 4,
  shotBytes: 262144,
  gameFiles: 993,
  gameBytes: 50331648,
  gamePathBytes: 1000,
} as const;

if (!existsSync(join(gameDir, 'index.html'))) {
  throw new Error(`game/index.html is missing beside ${here}`);
}
if (!existsSync(shotsDir)) {
  throw new Error(`screenshots/ is missing beside ${here}`);
}

// The cover is the first shot by name, so sorting here is what decides it.
const shots = readdirSync(shotsDir)
  .filter((name) => /\.(png|jpe?g)$/i.test(name))
  .sort();
if (shots.length < 3 || shots.length > LIMITS.shots) {
  throw new Error(`expected 3 or 4 screenshots, found ${shots.length}`);
}
for (const name of shots) {
  const bytes = statSync(join(shotsDir, name)).size;
  if (bytes > LIMITS.shotBytes) {
    throw new Error(`${name} is ${bytes} bytes; the cap is ${LIMITS.shotBytes}`);
  }
}

// Count what goes into game/ before copying it, so a stray build artefact or a downloaded asset is
// refused here rather than by the scorer after upload.
let gameFiles = 0;
let gameBytes = 0;
const pending = [gameDir];
while (pending.length) {
  const dir = pending.pop() as string;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      pending.push(full);
      continue;
    }
    gameFiles++;
    gameBytes += statSync(full).size;
    const pathBytes = Buffer.byteLength(join('game', relative(gameDir, full)), 'utf8');
    if (pathBytes > LIMITS.gamePathBytes) {
      throw new Error(`${relative(gameDir, full)} has a ${pathBytes}-byte path; the cap is ${LIMITS.gamePathBytes}`);
    }
  }
}
if (gameFiles > LIMITS.gameFiles) {
  throw new Error(`game/ holds ${gameFiles} files; the cap is ${LIMITS.gameFiles}`);
}
if (gameBytes > LIMITS.gameBytes) {
  throw new Error(`game/ holds ${gameBytes} bytes; the cap is ${LIMITS.gameBytes}`);
}

// A previous run's files must not survive beside the new ones: a stale chunk of game code in the
// output would be scored as if it had been shipped, and a removed screenshot would still count
// toward the four-shot cap.
mkdirSync(out, { recursive: true });
rmSync(join(out, 'game'), { recursive: true, force: true });
rmSync(join(out, 'screenshots'), { recursive: true, force: true });
cpSync(gameDir, join(out, 'game'), { recursive: true });
cpSync(shotsDir, join(out, 'screenshots'), { recursive: true });

writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, {
    text_max_bytes: 163840,
    screenshots: { max: LIMITS.shots, max_bytes: LIMITS.shotBytes },
    game_max_files: LIMITS.gameFiles,
    game_max_bytes: LIMITS.gameBytes,
    game_path_max_bytes: LIMITS.gamePathBytes,
  }),
);

console.log(`handed in ${shots.length} screenshots (${shots.join(', ')}) and ${gameFiles} game files to ${out}`);
