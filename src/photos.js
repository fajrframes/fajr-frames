import fs from 'node:fs';
import path from 'node:path';
import { log, shuffle, p, readJson, writeJson } from './util.js';

const norm = t => String(t || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ');
const UA = 'fajr-frames/1.0 (+https://github.com/fajrframes/fajr-frames)';

function blockedBy(words, text) {
  const t = ` ${String(text || '').toLowerCase().replace(/[^a-z0-9\- ]+/g, ' ')} `;
  return words.find(w => t.includes(` ${w} `));
}

/* Pixabay API: modest automated use is allowed. Photos are downloaded (no hotlinking) and credited in the log. */
async function pixabay(query, { key, r, any }) {
  const page = any ? 1 : 1 + Math.floor(r() * 2);
  const u = new URL('https://pixabay.com/api/');
  const category = /mosque|minaret|masjid|islamic|architecture|courtyard|dome/i.test(query) ? 'buildings'
    : any || /lantern|dates|candle|window/i.test(query) ? '' : 'nature';
  Object.entries({ key, q: query, image_type: 'photo', orientation: any ? 'all' : 'vertical', safesearch: 'true', per_page: '60', order: 'popular', page: String(page), min_width: '900', category })
    .forEach(([k, v]) => { if (v) u.searchParams.set(k, v); });
  const res = await fetch(u, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Pixabay ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  return (j.hits || []).filter(h => h.isAiGenerated !== true && h.isLowQuality !== true).map(h => ({
    provider: 'pixabay', id: String(h.id), url: h.largeImageURL, page: h.pageURL,
    author: h.user, license: 'Pixabay Content License', text: `${h.tags}`, w: h.imageWidth, h: h.imageHeight
  }));
}

/* Openverse API: only public-domain (CC0 / Public Domain Mark) photographs are requested. */
async function openverse(query, any) {
  const u = new URL('https://api.openverse.org/v1/images/');
  Object.entries({ q: query, license: 'cc0,pdm', category: 'photograph', aspect_ratio: any ? '' : 'tall', size: 'large', mature: 'false', page_size: '20' })
    .forEach(([k, v]) => { if (v) u.searchParams.set(k, v); });
  const res = await fetch(u, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Openverse ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  return (j.results || []).map(x => ({
    provider: 'openverse', id: String(x.id), url: x.url, page: x.foreign_landing_url,
    author: x.creator || 'unknown', license: `${String(x.license).toUpperCase()} (${x.source})`,
    text: `${x.title || ''} ${(x.tags || []).map(t => t.name).join(' ')}`, w: x.width, h: x.height
  }));
}

/* Offline test source: a folder of local photos. */
function localDir(dir) {
  return fs.readdirSync(dir).filter(f => /\.(jpe?g|png|webp)$/i.test(f)).map(f => ({
    provider: 'local', id: f, file: path.join(dir, f), page: '', author: 'test', license: 'test only', text: f
  }));
}

async function download(c, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const ext = (c.url.match(/\.(jpe?g|png|webp)(\?|$)/i) || [, 'jpg'])[1].toLowerCase();
  const file = path.join(dir, `${c.provider}-${c.id.replace(/[^a-zA-Z0-9_-]/g, '')}.${ext}`);
  const res = await fetch(c.url, { headers: { 'User-Agent': UA }, redirect: 'follow' });
  const type = res.headers.get('content-type') || '';
  if (!res.ok || !type.startsWith('image/')) throw new Error(`download ${res.status} ${type}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 30000) throw new Error('image too small');
  fs.writeFileSync(file, buf);
  return file;
}

/* Each search is made once per run and its results are kept for 24 hours (Pixabay asks API users to cache for 24 hours). */
const cache = new Map();
const CACHE_FILE = process.env.SEARCH_CACHE || p('data', 'search-cache.json');
let disk = {};
try { disk = readJson(CACHE_FILE); } catch (e) { disk = {}; }
for (const k of Object.keys(disk)) if (!disk[k] || Date.now() - disk[k].t > 864e5) delete disk[k];
export function saveSearchCache() { if (Object.keys(disk).length) writeJson(CACHE_FILE, disk); }
async function search(pv, query, env, r, any) {
  const k = `${pv}:${any ? 'any:' : ''}${query}`;
  if (!cache.has(k) && pv !== 'local' && disk[k]) cache.set(k, Promise.resolve(disk[k].list));
  if (!cache.has(k)) {
    cache.set(k, (pv === 'local' ? Promise.resolve(localDir(env.PHOTO_DIR))
      : pv === 'pixabay' ? pixabay(query, { key: env.PIXABAY_KEY, r, any })
      : openverse(query, any)).then(list => { if (pv !== 'local' && list.length) disk[k] = { t: Date.now(), list }; return list; })
      .catch(e => { cache.set(k, Promise.resolve([])); throw e; }));
  }
  return cache.get(k);
}

/* Finds one new photo for a theme. usedIds holds every photo already posted or picked this run. */
/* mustMatch: words the photo's tags or title must contain (for photos of one named place). anyShape: landscape photos too. */
export async function findPhoto({ queries, blocked, usedIds, env, cfg, r, dir, mustMatch = null, anyShape = false }) {
  const providers = env.PHOTO_DIR ? ['local'] : cfg.photoProviders.filter(pv => pv !== 'pixabay' || env.PIXABAY_KEY);
  for (const query of shuffle(r, queries)) {
    for (const pv of providers) {
      let list;
      try {
        list = await search(pv, query, env, r, anyShape);
      } catch (e) { log(`  ${pv} search "${query}" failed: ${e.message}`); continue; }
      const ok = list.filter(c => {
        if (c.provider !== 'local' && usedIds.has(`${c.provider}:${c.id}`)) return false;
        const hit = blockedBy(blocked, c.text);
        if (hit) return false;
        if (mustMatch && !(c.provider === 'local' && env.PHOTO_ANY) && !mustMatch.some(m => m.split('+').every(part => norm(c.text).includes(norm(part))))) return false;
        if (c.w && c.h && (anyShape ? Math.min(c.w, c.h) < 700 : (c.h < c.w * 1.15 || Math.min(c.w, c.h) < 700))) return false;
        return true;
      });
      for (const c of shuffle(r, ok).slice(0, 4)) {
        try {
          const file = c.file || await download(c, dir);
          usedIds.add(`${c.provider}:${c.id}`);
          const { text, ...meta } = c;
          return { ...meta, file, query };
        } catch (e) { log(`  skip ${c.provider} ${c.id}: ${e.message}`); }
      }
    }
  }
  throw new Error(`No usable photo found for queries: ${queries.join(', ')}`);
}
