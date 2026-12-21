import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { p, log } from './util.js';
import { designFor } from './art.js';

const HOST = 'http://fajr.local';
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

async function launch(env) {
  const tries = [];
  if (env.CHROME_PATH) tries.push({ executablePath: env.CHROME_PATH });
  tries.push({ channel: 'chrome' }, { executablePath: '/usr/bin/google-chrome' });
  let last;
  for (const t of tries) {
    try { return await chromium.launch({ ...t, args: ['--no-sandbox', '--font-render-hinting=none'] }); }
    catch (e) { last = e; }
  }
  throw new Error(`Could not start Chrome: ${last && last.message}`);
}

/* Opens the renderer page in headless Chrome. Everything is served from this repository; nothing is loaded from the internet. */
export async function openEngine({ bank, cfg, env }) {
  const browser = await launch(env);
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  const photoFiles = new Map();
  page.on('pageerror', e => log('  renderer error:', e.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== HOST) return route.abort();
    let file = null;
    if (url.pathname.startsWith('/engine/')) {
      file = path.normalize(p('engine', decodeURIComponent(url.pathname.slice(8))));
      if (!file.startsWith(p('engine'))) file = null;
    } else if (url.pathname.startsWith('/photos/')) {
      file = photoFiles.get(decodeURIComponent(url.pathname.slice(8))) || null;
    }
    if (!file || !fs.existsSync(file)) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ status: 200, path: file, headers: { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' } });
  });
  await page.goto(`${HOST}/engine/engine.html`);
  const init = await page.evaluate(o => window.FF.init(o), { bank, cfg: { brand: cfg.brand, handle: cfg.handle, shopOpen: cfg.phase === 'shop' } });
  if (!init.fontsOK) throw new Error(`Fonts failed to load: ${init.failed.join(', ')}`);

  const toBuf = dataUrl => Buffer.from(dataUrl.split(',')[1], 'base64');
  return {
    async addPhoto(id, file) {
      photoFiles.set(id, file);
      return page.evaluate(([i, u]) => window.FF.addPhoto(i, u), [id, `${HOST}/photos/${encodeURIComponent(id)}`]);
    },
    dropPhoto: id => page.evaluate(i => window.FF.dropPhoto(i), id),
    pixels: async (id, size) => new Uint8Array(Buffer.from(await page.evaluate(([i, s]) => window.FF.pixels(i, s), [id, size]), 'base64')),
    async sheet(files, h = 480) {
      const urls = files.map((f, i) => { const id = `sheet-${Date.now()}-${i}${path.extname(f)}`; photoFiles.set(id, f); return `${HOST}/photos/${encodeURIComponent(id)}`; });
      return toBuf(await page.evaluate(([u, hh]) => window.FF.sheet(u, hh), [urls, h]));
    },
    setCfg: c => page.evaluate(x => window.FF.setCfg(x), c),
    legibility: d => page.evaluate(x => window.FF.legibility(x), d),
    tcheck: d => page.evaluate(x => window.FF.tcheck(x), d),
    slide: async (kind, d, arg) => toBuf(await page.evaluate(([k, x, a]) => window.FF.slide(k, x, a, 0.9), [kind, d, arg])),
    close: () => browser.close()
  };
}

/* Tries layouts in order and keeps the first where the Arabic is big enough and the photo behind it is calm and dark enough. */
export async function directDesign(engine, r, { item, photoId, look, layouts }) {
  let best = null;
  for (const layout of layouts) {
    let d = designFor(r, { item, photoId, look, layout });
    let L = await engine.legibility(d);
    if (L.onPhoto) {
      for (let i = 0; i < 9 && (L.mean > 0.42 || L.std > 0.2); i++) {
        if (L.std > 0.2 && d.blur < 0.3) d = { ...d, blur: Math.round((d.blur + 0.15) * 100) / 100 };
        else if (d.bright > -0.5) d = { ...d, bright: Math.max(-0.5, Math.round((d.bright - 0.07) * 100) / 100) };
        else break;
        L = await engine.legibility(d);
      }
    }
    const calm = !L.onPhoto || (L.mean <= 0.42 && L.std <= 0.2);
    const bigEnough = L.arFs >= (L.lines >= 4 ? 0.04 : 0.05);
    const score = (calm ? 2 : 0) + (bigEnough ? 1 : 0) + L.arFs - (L.onPhoto ? Math.max(0, -d.bright - 0.3) : 0);
    if (!best || score > best.score) best = { d, L, score, ok: calm && bigEnough };
    if (calm && bigEnough) break;
  }
  const t = await engine.tcheck(best.d);
  if (!t.ok) throw new Error(`Transformation check failed for ${item.id}: ${t.miss.join('; ')}`);
  return best;
}
