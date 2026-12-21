/* Runs twice a day: keeps the next posts (3 a day) scheduled in Buffer.
   Without a Buffer key (or with DRY_RUN=true) it only renders previews into out/. */
import fs from 'node:fs';
import path from 'node:path';
import { p, readJson, writeJson, rngFrom, isoDay, addDays, longDate, hijri, log } from './util.js';
import { themeFor, chooseTexts, chooseHook } from './plan.js';
import { findPhoto } from './photos.js';
import { carouselLook, layoutPlan } from './art.js';
import { openEngine, directDesign } from './render.js';
import { buildCaption } from './captions.js';
import { BufferClient } from './buffer.js';
import { detect, INPUT } from './detect.js';

const env = process.env;
const cfg = readJson(p('config.json'));
const themes = readJson(p('data/themes.json'));
const bank = readJson(p('data/textbank.json'));
const histFile = env.HISTORY_FILE || p('data/history.json');
const history = readJson(histFile, { posts: [] });
const OUT = env.OUT_DIR || p('out');
const startDate = env.START_DATE || cfg.startDate;
const live = !!env.BUFFER_API_KEY && env.DRY_RUN !== 'true';

/* The post slots to fill: the next free slots, until maxScheduled posts are waiting in Buffer. */
function slotsToFill() {
  const now = Date.now(), soon = now + 90 * 60 * 1000;
  const today = isoDay(new Date());
  const first = today > startDate ? today : startDate;
  const all = [];
  for (let k = 0; k < 40; k++) {
    const day = addDays(first, k);
    cfg.slots.forEach((slot, index) => all.push({ day, index, time: slot.time, dueAt: `${day}T${slot.time}:00.000Z` }));
  }
  const future = all.filter(x => Date.parse(x.dueAt) > soon);
  if (!live) return future.slice(0, Number(env.PREVIEW_POSTS || 3));
  const waiting = history.posts.filter(x => x.status === 'scheduled' && Date.parse(x.dueAt) > now);
  const have = new Set(waiting.map(x => x.dueAt));
  const room = Math.max(0, cfg.maxScheduled - waiting.length);
  return future.filter(x => !have.has(x.dueAt)).slice(0, Math.min(room, Number(env.MAX_NEW_POSTS || room)));
}

const lastFramed = () => {
  for (const post of history.posts.slice().reverse()) {
    if (post.status === 'deleted') continue;
    const f = (post.looks || []).find(l => l.layout !== 'full');
    if (f) return f.layout;
  }
  return null;
};

/* A new photo with no person, animal or vehicle in it (checked by the object detector, not only by tags). */
async function cleanPhoto(engine, theme, usedPhotoIds, r) {
  for (let k = 0; k < 10; k++) {
    const photo = await findPhoto({ queries: theme.photos, blocked: themes.blockedPhotoWords, usedIds: usedPhotoIds, env, cfg, r, dir: path.join(OUT, 'photos') });
    const photoId = `${photo.provider}-${photo.id}`;
    const size = await engine.addPhoto(photoId, photo.file);
    const found = await detect(await engine.pixels(photoId, INPUT));
    if (!found.length) return { photo, photoId, size };
    log(`  rejected ${photo.provider} ${photo.id}: ${found.map(f => `${f.label} ${f.score}`).join(', ')}`);
    await engine.dropPhoto(photoId);
  }
  throw new Error('No photo without people, animals or vehicles found for this theme');
}

async function makePost(engine, slot, usedPhotoIds) {
  const { day, dueAt } = slot;
  const r = rngFrom(`${dueAt}:${history.posts.length}`);
  const themeKey = themeFor(day, slot.index, cfg), theme = themes.themes[themeKey];
  const items = chooseTexts({ day, dueAt, themeKey, themes, bank, history, cfg, r });
  const hook = chooseHook({ day, dueAt, themeKey, themes, history, cfg, r });
  const look = carouselLook(r, themeKey);
  const plan = layoutPlan(r, items.length, lastFramed());
  const h = hijri(day);
  log(`${day} ${slot.time} (${h.day}/${h.month}/${h.year} AH) theme ${themeKey}: ${items.map(i => i.id).join(', ')}`);

  const name = `${day}_${slot.time.replace(':', '')}`;
  const dir = path.join(OUT, name);
  fs.mkdirSync(dir, { recursive: true });
  await engine.setCfg({ lockDate: longDate(day), shopOpen: cfg.phase === 'shop' });

  const designs = [], photos = [];
  for (let i = 0; i < items.length; i++) {
    /* A full-photo design needs a photo that stays readable behind the Arabic: up to 3 photos are tried. */
    let pickd = null;
    for (let attempt = 0; attempt < (plan[i] === 'full' ? 3 : 1); attempt++) {
      const { photo, photoId, size } = await cleanPhoto(engine, theme, usedPhotoIds, r);
      const best = await directDesign(engine, r, { item: items[i], photoId, look, layouts: plan[i] === 'full' ? ['full'] : [plan[i], 'full'] });
      if (!pickd || best.score > pickd.best.score) pickd = { photo, size, best };
      if (best.ok) break;
      log(`  photo ${photo.provider} ${photo.id} is too busy or bright behind the text; trying another`);
    }
    const { photo, size, best } = pickd;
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
  fs.writeFileSync(path.join(OUT, 'sheets', `${name}.jpg`), await engine.sheet(slides));
  const caption = buildCaption({ hook, items, theme, cfg, year: day.slice(0, 4) });
  const credits = photos.map((ph, i) => `${i + 1}. ${ph.provider} ${ph.id} by ${ph.author} (${ph.license}) ${ph.page}`).join('\n');
  fs.writeFileSync(path.join(dir, 'caption.txt'), `${caption.text}\n`);
  fs.writeFileSync(path.join(dir, 'credits.txt'), `${credits}\n`);
  return {
    date: day, slot: slot.time, dueAt, name, theme: themeKey, hook,
    texts: items.map(i => i.id), title: caption.title,
    photos: photos.map(({ file, ...m }) => m), looks: designs.map(d => ({ layout: d.layout, grade: d.grade, paper: d.paper, font: d.font })),
    caption: caption.text, slides
  };
}

async function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  let buffer = null, target = null;
  if (live) {
    buffer = new BufferClient(env.BUFFER_API_KEY, env);
    target = await buffer.target(env.BUFFER_CHANNEL_ID || null);
    const ch = target.channel;
    log(`Buffer channel: ${ch.name} / ${ch.displayName || '-'} / ${ch.descriptor || '-'} (${ch.service})`);
    if (ch.isDisconnected) throw new Error('The TikTok channel is disconnected in Buffer. Reconnect it in Buffer, then run again.');
    if (ch.isLocked) throw new Error('The TikTok channel is locked in Buffer (plan limit?).');
    if (ch.isQueuePaused) log('Note: the Buffer queue is paused, so posts will wait until you unpause it.');

    /* Manual runs can replace everything that is still waiting in Buffer with freshly made posts. */
    const rep = (env.REPLACE_SCHEDULED || '').trim();
    if (rep && rep !== 'false') {
      const wanted = rep === 'true' || rep === 'all' ? null : rep.split(',').map(x => x.trim()).filter(Boolean);
      const match = post => !wanted || wanted.some(w => w.length === 10 ? post.date === w : `${post.date} ${post.slot || post.dueAt.slice(11, 16)}` === w);
      for (const post of history.posts.filter(x => x.status === 'scheduled' && Date.parse(x.dueAt) > Date.now() && match(x))) {
        try {
          await buffer.deletePost(post.bufferPostId);
          post.status = 'deleted'; post.deletedAt = new Date().toISOString();
          log(`Deleted Buffer post ${post.bufferPostId} (${post.dueAt})`);
        } catch (e) { log(`Could not delete Buffer post ${post.bufferPostId}: ${e.message}`); }
        writeJson(histFile, history);
      }
    }
  }

  /* Manual runs can pull everything that is waiting forward, so posting starts at the next free slot. */
  if (live && env.MOVE_TO_NOW === 'true') {
    const now = Date.now(), soon = now + 15 * 60 * 1000, today = isoDay(new Date());
    const waiting = history.posts.filter(x => x.status === 'scheduled' && Date.parse(x.dueAt) > now).sort((a, b) => a.dueAt.localeCompare(b.dueAt));
    const free = [];
    for (let k = 0; free.length < waiting.length && k < 40; k++) {
      const day = addDays(today, k);
      cfg.slots.forEach(slot => { const dueAt = `${day}T${slot.time}:00.000Z`; if (Date.parse(dueAt) > soon && free.length < waiting.length) free.push({ day, time: slot.time, dueAt }); });
    }
    for (let i = 0; i < waiting.length; i++) {
      const post = waiting[i], to = free[i];
      if (post.dueAt === to.dueAt) continue;
      try {
        await buffer.reschedule(post.bufferPostId, to.dueAt);
        log(`Moved Buffer post ${post.bufferPostId}: ${post.dueAt} -> ${to.dueAt}`);
        post.movedFrom = post.dueAt; post.dueAt = to.dueAt; post.date = to.day; post.slot = to.time;
        writeJson(histFile, history);
      } catch (e) {
        log(`Could not move ${post.bufferPostId}: ${e.message}`);
        if (/not ?found/i.test(e.message)) { post.status = 'missing'; writeJson(histFile, history); }
      }
    }
  }

  const slots = slotsToFill();
  log(`${live ? 'LIVE' : 'PREVIEW (nothing is posted)'}: ${slots.length ? slots.map(x => `${x.day} ${x.time}`).join(', ') : 'queue is already full'}`);
  if (!slots.length) return summary([], []);

  const usedPhotoIds = new Set(history.posts.flatMap(x => (x.photos || []).map(ph => `${ph.provider}:${ph.id}`)));
  const engine = await openEngine({ bank, cfg, env });
  const done = [], failed = [];
  try {
    for (const slot of slots) {
      try {
        const post = await makePost(engine, slot, usedPhotoIds);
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
        log(`FAILED ${slot.day} ${slot.time}: ${e.message}`);
        failed.push({ day: `${slot.day} ${slot.time} UTC`, error: e.message });
        if (/Buffer refused|Buffer API 4|Buffer upload 4/.test(e.message)) break;
      }
    }
  } finally { await engine.close(); }
  summary(done, failed);
  if (failed.length) process.exitCode = 1;
}

function summary(done, failed) {
  const lines = [`## Fajr Frames: ${live ? 'scheduled' : 'preview only'}`, ''];
  for (const x of done) lines.push(`- **${x.date} ${x.slot} UTC** (${x.theme}): ${x.hook} · texts ${x.texts.join(', ')}`);
  for (const f of failed) lines.push(`- ❌ **${f.day}**: ${f.error}`);
  if (!done.length && !failed.length) lines.push('Nothing to do: the next days are already scheduled.');
  lines.push('', 'See the slides on the **previews** branch of this repository, or download the **preview** artifact from this run.');
  const md = lines.join('\n') + '\n';
  /* A page with every post as a strip of slides, published to the "previews" branch so it can be viewed on GitHub. */
  if (done.length) {
    const page = [`# Fajr Frames previews`, '', `Made ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC · ${live ? 'these posts are scheduled in Buffer' : 'preview only, nothing was posted'}`, ''];
    for (const x of done) page.push(`## ${x.date} · ${x.slot} UTC · ${x.theme}`, '', `![${x.name}](${x.name}.jpg)`, '', '```', x.caption, '```', '');
    for (const f of failed) page.push(`## ❌ ${f.day}`, '', f.error, '');
    fs.mkdirSync(path.join(OUT, 'sheets'), { recursive: true });
    fs.writeFileSync(path.join(OUT, 'sheets', 'README.md'), page.join('\n'));
  }
  fs.writeFileSync(path.join(OUT, 'summary.md'), md);
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, md);
  console.log('\n' + md);
}

main().catch(e => { console.error(e); process.exitCode = 1; });
