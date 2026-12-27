#!/usr/bin/env node
/**
 * The whole test run behind one command: `npm run test:all`.
 *
 *   1. the service worker's file list is current
 *   2. unit tests
 *   3. end-to-end tests, in the browser engine the iPhone uses
 *   4. every function in src/ was run by at least one of those tests
 *
 * Every step runs even when an earlier one failed, and any failure makes the
 * command exit 1. Extra arguments after `--` go to Playwright. Where WebKit cannot
 * be installed, CHROMIUM_PATH=/path/to/chromium runs step 3 there instead.
 *
 * Step 4 is what notices a button nobody tested: its handler is a function, and
 * a function no test reached is reported by file and line. It proves the code
 * ran, not that a test checked the result. Functions that no test can reach are
 * listed, each with its reason, in tests/unreached.mjs.
 */

import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { functionsIn } from './functions.mjs';
import { UNREACHED } from '../tests/unreached.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = mkdtempSync(join(tmpdir(), 'training-functions-'));
const fromUnit = join(OUT, 'unit');
const fromBrowser = join(OUT, 'browser');
mkdirSync(fromUnit);
mkdirSync(fromBrowser);

const run = (command, args, env = {}) =>
  spawnSync(command, args, { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ...env } }).status === 0;

const readAll = (dir) => readdirSync(dir).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));

/** The functions, as `path:offset`, that any test of either kind ran. */
function functionsRun(sources) {
  const ran = new Set(readAll(fromBrowser).flat());
  for (const { url, functions } of readAll(fromUnit).flatMap((r) => r.result)) {
    const path = url.startsWith('file:') ? relative(ROOT, fileURLToPath(url)).replaceAll('\\', '/') : null;
    const known = sources.get(path)?.functions;
    if (!known) continue;
    for (const { ranges: [{ startOffset, endOffset, count }] } of functions) {
      if (!count) continue;
      // Node and the parser agree on where a function ends, not always on where it
      // starts (`async`, a method's name); curried arrows share an end.
      const same = known.filter((f) => f.end === endOffset);
      if (same.length) {
        const nearest = same.reduce((a, b) => (Math.abs(b.start - startOffset) < Math.abs(a.start - startOffset) ? b : a));
        ran.add(`${path}:${nearest.start}`);
      }
    }
  }
  return ran;
}

function everyFunctionRan() {
  const sources = new Map();
  for (const entry of readdirSync(join(ROOT, 'src'), { recursive: true })) {
    if (!entry.endsWith('.js')) continue;
    const text = readFileSync(join(ROOT, 'src', entry), 'utf8');
    sources.set(`src/${entry.replaceAll('\\', '/')}`, { text, functions: functionsIn(text) });
  }
  const ran = functionsRun(sources);
  const excused = new Set();
  const missed = [];
  let total = 0;
  for (const [path, { text, functions }] of sources) {
    total += functions.length;
    for (const { start } of functions) {
      if (ran.has(`${path}:${start}`)) continue;
      const line = text.slice(text.lastIndexOf('\n', start) + 1, (text.indexOf('\n', start) + 1 || text.length + 1) - 1).trim();
      const excuse = UNREACHED.find((u) => u.file === path && line.includes(u.line));
      if (excuse) excused.add(excuse);
      else missed.push(`${path}:${text.slice(0, start).split('\n').length}  ${line.slice(0, 120)}`);
    }
  }
  const stale = UNREACHED.filter((u) => !excused.has(u));
  if (missed.length) console.error(`${missed.length} of ${total} functions were run by no test:\n  ${missed.join('\n  ')}`);
  if (stale.length) console.error(`In tests/unreached.mjs but tested, or gone:\n  ${stale.map((u) => `${u.file}  ${u.line}`).join('\n  ')}`);
  if (!missed.length && !stale.length) console.log(`All ${total} functions ran, except the ones tests/unreached.mjs gives a reason for.`);
  return !missed.length && !stale.length;
}

const steps = [
  ['Service worker file list', () => run('node', ['tools/gen-sw-manifest.mjs', '--check'])],
  ['Unit tests', () => run('node', ['--test', 'tests/unit/**/*.test.mjs'], { NODE_V8_COVERAGE: fromUnit })],
  ['End-to-end tests', () => run('npx', ['playwright', 'test', ...process.argv.slice(2)], { REPORT_FUNCTIONS: fromBrowser })],
  ['Every function was run', everyFunctionRan],
];

const results = steps.map(([name, step]) => {
  console.log(`\n=== ${name}`);
  return [name, step()];
});
rmSync(OUT, { recursive: true, force: true });

console.log('\n=== Result');
for (const [name, ok] of results) console.log(`${ok ? 'pass' : 'FAIL'}  ${name}`);
process.exit(results.every(([, ok]) => ok) ? 0 : 1);
