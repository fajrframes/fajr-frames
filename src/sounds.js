/* Nature-sound library for the slideshows. Real field recordings that are public domain (CC0 / PDM),
   found automatically on Openverse (Freesound, Wikimedia Commons) or Wikimedia Commons directly,
   cut to 24 seconds, levelled and faded, and kept in assets/sounds with their credits. */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { p, readJson, writeJson, log, shuffle } from './util.js';

const UA = 'fajr-frames/1.0 (+https://github.com/fajrframes/fajr-frames)';
export const LIB = process.env.SOUND_LIB || p('assets', 'sounds');
const INDEX = path.join(LIB, 'library.json');
const SECONDS = 24;

export const KINDS = {
  rain: ['gentle rain', 'rain ambience', 'rain on leaves'],
  ocean: ['ocean waves', 'sea waves beach'],
  stream: ['stream water', 'river flowing', 'creek water'],
  wind: ['wind in trees', 'wind ambience'],
  birds: ['birds morning forest', 'dawn chorus birds'],
  night: ['crickets night', 'night ambience crickets']
};
const BLOCK = ['music', 'song', 'voice', 'voices', 'speech', 'speaking', 'talk', 'talking', 'sing', 'singing', 'vocal', 'guitar', 'piano', 'drum', 'drums', 'beat', 'synth', 'melody', 'instrument', 'people', 'crowd', 'kids', 'children', 'child', 'baby', 'man', 'woman', 'city', 'traffic', 'car', 'cars', 'train', 'plane', 'airplane', 'aircraft', 'horn', 'siren', 'dog', 'gun', 'explosion', 'horror', 'scary', 'creepy', 'game', 'ui', 'tts', 'radio', 'phone', 'glitch', 'remix', 'church', 'bell', 'bells', 'prayer', 'adhan', 'azan', 'chant', 'alarm', 'whoosh', 'cartoon', 'thunder', 'thunderstorm', 'storm', 'fire', 'engine', 'motor', 'construction', 'footsteps', 'steps', 'party', 'synthesized', 'generated', 'ai'];

export const library = () => readJson(INDEX, []);

function blocked(text) {
  const t = ` ${String(text || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ')} `;
  return BLOCK.some(w => t.includes(` ${w} `));
}

async function openverseAudio(query) {
  const u = new URL('https://api.openverse.org/v1/audio/');
  Object.entries({ q: query, license: 'cc0,pdm', source: 'freesound,wikimedia_audio', mature: 'false', page_size: '20' }).forEach(([k, v]) => u.searchParams.set(k, v));
  const res = await fetch(u, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`Openverse audio ${res.status}`);
  return ((await res.json()).results || []).map(x => ({
    provider: 'openverse', id: String(x.id), urls: [x.preview_url, x.url].filter(Boolean), bytes: x.filesize || null, title: x.title || '',
    author: x.creator || 'unknown', license: String(x.license).toUpperCase(), page: x.foreign_landing_url,
    seconds: x.duration ? x.duration / 1000 : null, text: `${x.title || ''} ${(x.tags || []).map(t => t.name).join(' ')} ${(x.genres || []).join(' ')}`
  }));
}

/* Wikimedia Commons search for audio files; only public-domain / CC0 files are kept. */
async function commonsAudio(query) {
  const u = new URL('https://commons.wikimedia.org/w/api.php');
  Object.entries({ action: 'query', format: 'json', generator: 'search', gsrsearch: `${query} filetype:audio`, gsrnamespace: '6', gsrlimit: '20', prop: 'imageinfo', iiprop: 'url|extmetadata|mediatype|size' })
    .forEach(([k, v]) => u.searchParams.set(k, v));
  const res = await fetch(u, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`Commons ${res.status}`);
  const pages = Object.values((await res.json()).query?.pages || {});
  return pages.map(pg => {
    const ii = (pg.imageinfo || [])[0] || {}, m = ii.extmetadata || {};
    const lic = (m.LicenseShortName?.value || '').toUpperCase();
    return {
      provider: 'commons', id: String(pg.pageid), urls: [ii.url].filter(Boolean), bytes: ii.size || null, title: pg.title.replace(/^File:/, ''),
      author: (m.Artist?.value || 'unknown').replace(/<[^>]+>/g, '').trim(), license: lic, page: ii.descriptionurl,
      seconds: ii.duration || null, text: `${pg.title} ${(m.Categories?.value || '').replace(/\|/g, ' ')} ${(m.ImageDescription?.value || '').replace(/<[^>]+>/g, ' ')}`,
      publicDomain: /^(CC0|PUBLIC DOMAIN|PD)/.test(lic)
    };
  }).filter(x => x.publicDomain);
}

const probe = f => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', f]).toString().trim());
/* Turns a downloaded recording into a 24-second clip: skips the start, levels it, fades in and out. */
export function processClip(src, dest) {
  const dur = probe(src);
  if (!(dur >= SECONDS + 2)) throw new Error(`too short (${Math.round(dur)} s)`);
  const ss = Math.max(1, Math.min(dur * 0.25, dur - SECONDS - 1));
  const vd = spawnSync('ffmpeg', ['-hide_banner', '-ss', String(ss), '-t', String(SECONDS), '-i', src, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr || '';
  const mean = Number((/mean_volume: (-?[\d.]+) dB/.exec(vd) || [])[1]);
  if (!(mean > -48)) throw new Error(`too quiet (${mean} dB)`);
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String(ss), '-t', String(SECONDS), '-i', src,
    '-af', `highpass=f=30,lowpass=f=16000,loudnorm=I=-21:TP=-2:LRA=11,afade=t=in:st=0:d=1.5,afade=t=out:st=${SECONDS - 2.5}:d=2.5`,
    '-ar', '44100', '-ac', '2', '-c:a', 'aac', '-b:a', '128k', dest]);
  return { seconds: SECONDS, meanDb: mean };
}

/* Keeps the library at `target` clips, at least two of each kind. Fetches at most `perRun` new clips per run. */
export async function ensureLibrary({ target = 12, perRun = 4, env = {} } = {}) {
  const lib = library();
  if (lib.length >= target) return lib;
  fs.mkdirSync(LIB, { recursive: true });
  const tmp = fs.mkdtempSync('/tmp/snd-');
  const have = new Set(lib.map(x => `${x.provider}:${x.id}`));
  const need = Object.keys(KINDS).sort((a, b) => lib.filter(x => x.kind === a).length - lib.filter(x => x.kind === b).length);
  let added = 0;
  const deadline = Date.now() + 5 * 60 * 1000;
  for (const kind of need) {
    if (added >= perRun || lib.length >= target || Date.now() > deadline) break;
    let got = false;
    for (const q of KINDS[kind]) {
      if (got) break;
      let list = [];
      if (env.SOUND_DIR) list = fs.readdirSync(env.SOUND_DIR).filter(f => f.startsWith(kind)).map(f => ({ provider: 'local', id: f, urls: ['file://' + path.join(env.SOUND_DIR, f)], title: f, author: 'test', license: 'test only', page: '', text: kind }));
      else {
        for (const src of [openverseAudio, commonsAudio]) {
          try { list = list.concat(await src(q)); } catch (e) { log(`  sound search "${q}" (${src.name}) failed: ${e.message}`); }
        }
      }
      for (const c of shuffle(Math.random, list)) {
        if (Date.now() > deadline) break;
        if (have.has(`${c.provider}:${c.id}`) || blocked(c.text) || (c.seconds && (c.seconds < SECONDS + 2 || c.seconds > 1800)) || (c.bytes && c.bytes > 40e6)) continue;
        const raw = path.join(tmp, `raw-${c.id.replace(/[^a-zA-Z0-9]/g, '')}`);
        try {
          let ok = false;
          for (const url of c.urls) {
            if (url.startsWith('file://')) { fs.copyFileSync(url.slice(7), raw); ok = true; break; }
            const res = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(60000) });
            if (!res.ok || !/audio|ogg|octet/.test(res.headers.get('content-type') || '') || Number(res.headers.get('content-length') || 0) > 40e6) { res.body?.cancel?.(); continue; }
            fs.writeFileSync(raw, Buffer.from(await res.arrayBuffer())); ok = true; break;
          }
          if (!ok) continue;
          const file = `${kind}-${c.provider}-${c.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12)}.m4a`;
          const info = processClip(raw, path.join(LIB, file));
          const { urls, text, publicDomain, ...meta } = c;
          lib.push({ ...meta, kind, file, ...info, added: new Date().toISOString().slice(0, 10) });
          have.add(`${c.provider}:${c.id}`);
          writeJson(INDEX, lib);
          log(`  added sound ${file}: "${c.title}" by ${c.author} (${c.license})`);
          added++; got = true; break;
        } catch (e) { log(`  skip sound ${c.provider} ${c.id}: ${e.message}`); }
      }
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  return lib;
}

/* Least recently used clip of a fitting kind. */
export function pickSound(kinds, history) {
  const lib = library();
  if (!lib.length) return null;
  const last = {};
  for (const post of history.posts || []) if (post.sound) last[post.sound.file] = post.dueAt;
  const fit = lib.filter(x => kinds.includes(x.kind));
  const pool = fit.length ? fit : lib;
  return pool.slice().sort((a, b) => (last[a.file] || '').localeCompare(last[b.file] || ''))[0];
}
