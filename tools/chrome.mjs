// Shared Chromium plumbing for the dev tools. Every tool used to carry its own
// copy of the WebGL policy, the local-network override and the launch arguments;
// one copy here means a new flag or timeout is changed once.
//
// The browser is the direct binary at /opt/meta-chromium/chrome. That build
// needs two workarounds:
//  - a WebGL domain policy file: one sorted allowed-origins line plus its
//    SHA-256. "hatch-webgl-all-origins-v1" is the build's own all-origins policy.
//  - Local Network Access enforcement on top-level navigations, which reports
//    ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS for http://127.0.0.1. Disabling
//    the feature is not enough here; declaring the game server's address space
//    public is.
import { createHash } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import puppeteer from 'puppeteer-core';

export const CHROME = process.env.GI_CHROME || '/opt/meta-chromium/chrome';
export const BASE_URL = (process.env.GI_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '');
// The gate's own screenshot size. Every tool that captures uses it, so a pose
// tuned at this viewport is the pose that ships.
export const VIEWPORT = { width: 1280, height: 720 };

const POLICY_TEXT = 'hatch-webgl-all-origins-v1\n';

export function requireChrome() {
  if (!existsSync(CHROME)) {
    console.error(`no Chromium at ${CHROME} (set GI_CHROME to use another binary)`);
    process.exit(2);
  }
}

export async function launchChromium({ viewport = VIEWPORT, protocolTimeout = 180000, args = [] } = {}) {
  requireChrome();
  const policyPath = join(tmpdir(), `gravity-isles-policy-${process.pid}-${Date.now()}.txt`);
  writeFileSync(policyPath, POLICY_TEXT, { mode: 0o644 });
  const policySha = createHash('sha256').update(POLICY_TEXT).digest('hex');

  return puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    pipe: true,
    protocolTimeout,
    defaultViewport: viewport,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--hide-scrollbars',
      '--mute-audio',
      '--enable-unsafe-swiftshader',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--disable-features=DialMediaRouteProvider,Translate,LocalNetworkAccessChecks',
      '--ip-address-space-overrides=127.0.0.1:8080=public,[::1]:8080=public',
      `--hatch-webgl-allowed-domains-file=${policyPath}`,
      `--hatch-webgl-allowed-domains-sha256=${policySha}`,
      ...args,
    ],
  });
}

// Open the game, collect page/console errors into an array the tool owns, and
// wait for a condition (the live game object by default).
export async function openPage(browser, query = '', {
  viewport = VIEWPORT,
  waitFor = 'window.__gravity !== undefined',
  timeout = 60000,
  watchErrors = true,
} = {}) {
  const page = await browser.newPage();
  await page.setViewport({ ...viewport, deviceScaleFactor: 1 });
  const errors = [];
  if (watchErrors) {
    page.on('pageerror', (error) => errors.push(`[pageerror] ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`[console] ${message.text()}`);
    });
  }
  const url = `${BASE_URL}/${query.replace(/^\//, '')}`;
  await page.goto(url, { waitUntil: 'load', timeout });
  if (waitFor) {
    try {
      await page.waitForFunction(waitFor, { timeout });
    } catch (error) {
      // A bare protocol timeout says nothing about which page stalled; name the
      // URL and the condition, then close the page so the tool can exit clean.
      await page.close().catch(() => {});
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`page never met ${waitFor} at ${url} (${reason})`);
    }
  }
  return { page, errors, url };
}

export const SHOT_READY = 'window.__shotReady === true';

export async function waitForShot(page, timeout = 60000) {
  await page.waitForFunction(SHOT_READY, { timeout });
}

export function reportErrors(errors, label = 'ERRORS') {
  if (!errors.length) return false;
  console.error(label, errors);
  return true;
}

// A tiny --flag value reader shared by the tools that take optional arguments.
// Both `--name=value` and `--name value` work, so an old habit and the flag
// style of the other tools land on the same value.
export function flag(name, fallback) {
  const args = process.argv.slice(2);
  const exact = args.find((arg) => arg.startsWith(`--${name}=`));
  if (exact) return exact.slice(name.length + 3);
  const index = args.indexOf(`--${name}`);
  if (index !== -1 && args[index + 1] && !args[index + 1].startsWith('--')) return args[index + 1];
  return fallback;
}
