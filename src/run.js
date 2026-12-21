/* Daily run: keeps the next few days of TikTok carousels scheduled in Buffer.
   Without a Buffer key (or with DRY_RUN=true) it only renders previews into out/. */
import fs from 'node:fs';
import path from 'node:path';
import { p, readJson, writeJson, rngFrom, isoDay, addDays, longDate, hijri, log } from './util.js';
import { themeFor, chooseTexts, chooseHook } from './plan.js';
import { findPhoto } from './photos.js';
import { carouselLook, layoutOrder } from './art.js';
import { openEngine, directDesign } from './render.js';
import { buildCaption } from './captions.js';
import { BufferClient } from './buffer.js';

const env = process.env;
const cfg = readJson(p('config.json'));
const themes = readJson(p('data/themes.json'));
const bank = readJson(p('data/textbank.json'));
const histFile = env.HISTORY_FILE || p('data/history.json');
const history = readJson(histFile, { posts: [] });
const OUT = env.OUT_DIR || p('out');
const startDate = env.START_DATE || cfg.startDate;
const live = !!env.BUFFER_API_KEY && env.DRY_RUN !== 'true';

function datesToFill() {
  const tomorrow = addDays(isoDay(new Date()), 1);
  const first = tomorrow > startDate ? tomorrow : startDate;
  if (!live) {
    const n = Number(env.PREVIEW_DAYS || 2);
    return Array.from({ length: n }, (_, i) => addDays(first, i));
  }
  const last = addDays(tomorrow > startDate ? tomorrow : startDate, cfg.daysAhead - 1);
  const have = new Set(history.posts.filter(x => x.status === 'scheduled').map(x => x.date));
  const out = [];
  for (let d = first; d <= last; d = addDays(d, 1)) if (!have.has(d)) out.push(d);
  return out.slice(0, Number(env.MAX_NEW_POSTS || cfg.daysAhead));
}

async function makePost(engine, day, usedPhotoIds) {
  const r = rngFrom(`${day}:${history.posts.length}`);
  const themeKey = themeFor(day, cfg), theme = themes.themes[themeKey];
  const items = chooseTexts({ day, themeKey, themes, bank, history, cfg, r });
  const hook = chooseHook({ day, themeKey, themes, history, cfg, r });
  const look = carouselLook(r, themeKey);
  const layouts = layoutOrder(r, items.length);
  const h = hijri(day);
  log(`${day} (${h.day}/${h.month}/${h.year} AH) theme ${themeKey}: ${items.map(i => i.id).join(', ')}`);

  const dir = path.join(OUT, day);
  fs.mkdirSync(dir, { recursive: true });
  await engine.setCfg({ lockDate: longDate(day), shopOpen: cfg.phase === 'shop' });

  const designs = [], photos = [];
  for (let i = 0; i < items.length; i++) {
    const photo = await findPhoto({ queries: theme.photos, blocked: themes.blockedPhotoWords, usedIds: usedPhotoIds, env, cfg, r, dir: path.join(OUT, 'photos') });
    const photoId = `${photo.provider}-${photo.id}`;
    const size = await engine.addPhoto(photoId, photo.file);
    const best = await directDesign(engine, r, { item: items[i], photoId, look, layouts: layouts[i] });
    log(`  ${i + 1}. ${items[i].id} on ${photo.provider} ${photo.id} (${size.w}x${size.h}) layout ${best.d.layout}, text ${(best.L.arFs * 100).toFixed(1)}% wide${best.L.onPhoto ? `, behind text ${best.L.mean.toFixed(2)}/${best.L.std.toFixed(2)}` : ''}`);
    designs.push(best.d); photos.push(photo);
  }

  const slides = [];
  const save = (name, buf) => { const f = path.join(dir, name); fs.writeFileSync(f, buf); slides.push(f); };
  save('1-hook.jpg', await engine.slide('hook', designs[0], hook));
  for (let i = 0; i < designs.length; i++) save(`${i + 2}-design.jpg`, await engine.slide('mock', designs[i], i + 1));
  save(`${designs.length + 2}-follow.jpg`, await engine.slide('cta', designs[designs.length - 1], 'Which one is your lock screen? Comment the number'));
  for (let i = 0; i < designs.length; i++) fs.writeFileSync(path.join(dir, `clean-${i + 1}.jpg`), await engine.slide('wall', designs[i], { w: 1320, h: 2868 }));
  for (const d of designs) await engine.dropPhoto(d.photoId);

  fs.mkdirSync(path.join(OUT, 'sheets'), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'sheets', `${day}.jpg`), await engine.sheet(slides));
  const caption = buildCaption({ hook, items, theme, cfg, year: day.slice(0, 4) });
  const credits = photos.map((ph, i) => `${i + 1}. ${ph.provider} ${ph.id} by ${ph.author} (${ph.license}) ${ph.page}`).join('\n');
  fs.writeFileSync(path.join(dir, 'caption.txt'), `${caption.text}\n`);
  fs.writeFileSync(path.join(dir, 'credits.txt'), `${credits}\n`);
  return {
    date: day, dueAt: `${day}T${cfg.postTimeUTC}:00.000Z`, theme: themeKey, hook,
    texts: items.map(i => i.id), title: caption.title,
    photos: photos.map(({ file, ...m }) => m), looks: designs.map(d => ({ layout: d.layout, grade: d.grade, paper: d.paper, font: d.font })),
    caption: caption.text, slides
  };
}

async function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const days = datesToFill();
  log(`${live ? 'LIVE' : 'PREVIEW (nothing is posted)'}: ${days.length ? days.join(', ') : 'queue is already full'}`);
  if (!days.length) return summary([], []);

  let buffer = null, target = null;
  if (live) {
    buffer = new BufferClient(env.BUFFER_API_KEY, env);
    target = await buffer.target(env.BUFFER_CHANNEL_ID || null);
    const ch = target.channel;
    log(`Buffer channel: ${ch.name} / ${ch.displayName || '-'} / ${ch.descriptor || '-'} (${ch.service})`);
    if (ch.isDisconnected) throw new Error('The TikTok channel is disconnected in Buffer. Reconnect it in Buffer, then run again.');
    if (ch.isLocked) throw new Error('The TikTok channel is locked in Buffer (plan limit?).');
    if (ch.isQueuePaused) log('Note: the Buffer queue is paused, so posts will wait until you unpause it.');
  }

  const usedPhotoIds = new Set(history.posts.flatMap(x => (x.photos || []).map(ph => `${ph.provider}:${ph.id}`)));
  const engine = await openEngine({ bank, cfg, env });
  const done = [], failed = [];
  try {
    for (const day of days) {
      try {
        const post = await makePost(engine, day, usedPhotoIds);
        if (live) {
          const assetIds = [];
          for (const f of post.slides) assetIds.push(await buffer.upload(f, target.organizationId));
          post.bufferPostId = await buffer.schedule({ channelId: target.channel.id, text: post.caption, title: post.title, dueAt: post.dueAt, assetIds });
          post.status = 'scheduled';
          post.createdAt = new Date().toISOString();
          const { slides, caption, ...rec } = post;
          history.posts.push(rec);
          writeJson(histFile, history);
        } else {
          const { slides, caption, ...rec } = post;
          history.posts.push({ ...rec, status: 'preview' });
        }
        done.push(post);
      } catch (e) {
        log(`FAILED ${day}: ${e.message}`);
        failed.push({ day, error: e.message });
        if (/Buffer refused|Buffer API 4|Buffer upload 4/.test(e.message)) break;
      }
    }
  } finally { await engine.close(); }
  summary(done, failed);
  if (failed.length) process.exitCode = 1;
}

function summary(done, failed) {
  const lines = [`## Fajr Frames: ${live ? 'scheduled' : 'preview only'}`, ''];
  for (const x of done) lines.push(`- **${x.date}** (${x.theme}): ${x.hook} · texts ${x.texts.join(', ')}`);
  for (const f of failed) lines.push(`- ❌ **${f.day}**: ${f.error}`);
  if (!done.length && !failed.length) lines.push('Nothing to do: the next days are already scheduled.');
  lines.push('', 'See the slides on the **previews** branch of this repository, or download the **preview** artifact from this run.');
  const md = lines.join('\n') + '\n';
  /* A page with every post as a strip of slides, published to the "previews" branch so it can be viewed on GitHub. */
  if (done.length) {
    const page = [`# Fajr Frames previews`, '', `Made ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC · ${live ? 'these posts are scheduled in Buffer' : 'preview only, nothing was posted'}`, ''];
    for (const x of done) page.push(`## ${x.date} · ${x.theme}`, '', `![${x.date}](${x.date}.jpg)`, '', '```', x.caption, '```', '');
    for (const f of failed) page.push(`## ❌ ${f.day}`, '', f.error, '');
    fs.mkdirSync(path.join(OUT, 'sheets'), { recursive: true });
    fs.writeFileSync(path.join(OUT, 'sheets', 'README.md'), page.join('\n'));
  }
  fs.writeFileSync(path.join(OUT, 'summary.md'), md);
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, md);
  console.log('\n' + md);
}

main().catch(e => { console.error(e); process.exitCode = 1; });
