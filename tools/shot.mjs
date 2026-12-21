#!/usr/bin/env node
// Render check: open the engine in headless Chrome, wait until the scene is ready, optionally run
// some JS (set the hour, move the camera...), and save a PNG. Prints console errors and stats.
//
//   node tools/shot.mjs --out exports/review/day.png
//   node tools/shot.mjs --q "scene=homestead&hour=21" --eval "__isle.set({ x: 4, z: 2, ppu: 24 })" --out exports/review/night.png
//   node tools/shot.mjs --multi '[{"eval":"__isle.set({hour:7})","out":"exports/review/a.png"},{"eval":"__isle.set({hour:19})","out":"exports/review/b.png"}]'
//
// Needs the dev server: python3 tools/serve.py (port 5200).
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './cdp.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const flag = (name) => args.includes(`--${name}`);

const w = parseInt(opt('w', '1600'), 10);
const h = parseInt(opt('h', '900'), 10);
const scale = parseFloat(opt('scale', '1'));
const q = opt('q', 'scene=homestead');
const url = opt('url', `http://localhost:${process.env.ISLE_PORT || 5200}/?shot=1&${q}`);
const waitMs = parseInt(opt('wait', '400'), 10);
const advance = parseFloat(opt('advance', '0'));
const shots = opt('multi') ? JSON.parse(opt('multi')) : [{ eval: opt('eval', ''), out: opt('out', 'exports/review/shot.png') }];

const c = await launch({ width: w, height: h, scale });
let failed = false;
try {
  const t0 = Date.now();
  await c.goto(url, 200);
  await c.evaluate(`new Promise((res, rej) => {
    const t = Date.now();
    (function poll() {
      if (window.__isle) return window.__isle.ready().then(res);
      if (Date.now() - t > 60000) return rej(new Error('no __isle after 60 s'));
      setTimeout(poll, 50);
    })();
  })`, 90000);
  const tReady = Date.now() - t0;
  if (advance > 0) await c.evaluate(`__isle.advance(${advance})`);
  for (const s of shots) {
    if (s.eval) await c.evaluate(`(async () => { ${s.eval} })()`);
    await c.sleep(s.wait ?? waitMs);
    if (s.advance) await c.evaluate(`__isle.advance(${s.advance})`);
    await c.evaluate(`__isle.render()`);
    const data = await c.screenshot();
    const out = path.resolve(ROOT, s.out);
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, Buffer.from(data, 'base64'));
    console.log(`saved ${path.relative(ROOT, out)}`);
  }
  const stats = await c.evaluate(`JSON.stringify(__isle.stats())`);
  console.log(`ready in ${tReady} ms; stats ${stats}`);
} catch (e) {
  failed = true;
  console.error('SHOT FAILED:', e.message);
} finally {
  const bad = c.logs.filter((l) => /error|exception|warn/i.test(l) && !/favicon|DevTools|GPU stall|Automatic fallback/i.test(l));
  if (bad.length) console.log('console:\n  ' + bad.slice(0, 40).join('\n  '));
  if (flag('logs')) console.log('all logs:\n  ' + c.logs.join('\n  '));
  await c.close();
  if (failed) process.exitCode = 1;
}
