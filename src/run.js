/* Runs twice a day: keeps the next posts (3 a day) scheduled in Buffer.
   Without a Buffer key (or with DRY_RUN=true) it only renders previews into out/. */
import fs from 'node:fs';
import path from 'node:path';
import { p, readJson, writeJson, rngFrom, isoDay, addDays, longDate, hijri, log, weekday } from './util.js';
import { themeFor, chooseTexts, chooseHook } from './plan.js';
import { findPhoto, saveSearchCache } from './photos.js';
import { carouselLook, layoutPlan } from './art.js';
import { openEngine, directDesign } from './render.js';
import { buildCaption } from './captions.js';
import { BufferClient } from './buffer.js';
import { detect, INPUT } from './detect.js';
import { siteOrder, siteCaption } from './sites.js';
import { wordOrder, wordCaption } from './words.js';
import { buildCalendar, calendarCaption, CAL_DAYS } from './calendar.js';
import { ensureLibrary, pickSound, LIB } from './sounds.js';
import { makeSlideshow, makeStill } from './video.js';
import { pick } from './util.js';

const env = process.env;
const cfg = readJson(p('config.json'));
const themes = readJson(p('data/themes.json'));
const bank = readJson(p('data/textbank.json'));
const sites = readJson(p('data/sites.json')).sites;
const words = readJson(p('data/words.json')).words;
const duaFor = readJson(p('data/dua_for.json')).topics;
/* The 99 Names in list order; a few entries hold an opposite pair (two list positions). */
const NAMES = bank.filter(x => x.cat === 'Names' && x.list99 != null).sort((a, b) => a.list99 - b.list99);
const NAME_POS = new Set(NAMES.map(x => x.list99));
const nameNum = it => !NAME_POS.has(it.list99 + 1) && it.list99 + 1 <= 98 ? `${it.list99 + 1}–${it.list99 + 2}` : `${it.list99 + 1}`;
/* Position in a numbered series: posts of that series due before this one (so remade posts keep their number). */
const seriesCount = (field, dueAt) => history.posts.filter(x => !['deleted', 'failed', 'missing', 'preview'].includes(x.status) && x[field] && x.dueAt < dueAt).length;
const DEFAULT_SOUNDS = ['rain', 'stream', 'birds', 'wind', 'ocean', 'night'];
/* Site photos may show birds or distant traffic, but never people. */
const SITE_ALLOW = ['bird', 'car', 'truck', 'bus', 'motorcycle', 'bicycle', 'traffic light', 'stop sign', 'umbrella'];
const histFile = env.HISTORY_FILE || p('data/history.json');
const history = readJson(histFile, { posts: [] });
const OUT = env.OUT_DIR || p('out');
const startDate = env.START_DATE || cfg.startDate;
const live = !!env.BUFFER_API_KEY && env.DRY_RUN !== 'true';

/* The post slots to fill: the next free slots, until maxScheduled posts are waiting in Buffer. */
function slotsToFill() {
  const now = Date.now(), soon = now + 30 * 60 * 1000;
  const today = isoDay(new Date());
  const first = today > startDate ? today : startDate;
  const all = [];
  for (let k = 0; k < 40; k++) {
    const day = addDays(first, k);
    const calDay = CAL_DAYS.includes(hijri(day).day);
    cfg.slots.forEach((slot, index) => {
      if (slot.from && day < slot.from) return;
      const cal = calDay && index === cfg.calendarSlot;
      let kind = cal ? 'calendar' : slot.kind || 'wallpaper', format = cal ? 'carousel' : slot.format || 'carousel', variant = null;
      if (kind === 'evening') { kind = (slot.weekly || {})[weekday(day)] || 'name'; format = kind === 'reflect' ? 'reflect' : 'carousel'; }
      if (kind === 'wallpaper' && (slot.pairDays || []).includes(weekday(day))) variant = 'pair';
      all.push({ day, index, time: slot.time, dueAt: `${day}T${slot.time}:00.000Z`, kind, format, variant, sounds: slot.sounds || [], photoThemes: slot.photoThemes });
    });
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
    if (['deleted', 'failed', 'missing'].includes(post.status)) continue;
    const f = (post.looks || []).find(l => l.layout !== 'full');
    if (f) return f.layout;
  }
  return null;
};

/* A new photo with no person, animal or vehicle in it (checked by the object detector, not only by tags). */
async function cleanPhoto(engine, theme, usedPhotoIds, r, opts = {}) {
  for (let k = 0; k < (opts.tries || 10); k++) {
    const photo = await findPhoto({ queries: theme.photos, blocked: themes.blockedPhotoWords, usedIds: usedPhotoIds, env, cfg, r, dir: path.join(OUT, 'photos'), mustMatch: opts.mustMatch, anyShape: opts.anyShape });
    const photoId = `${photo.provider}-${photo.id}`;
    const size = await engine.addPhoto(photoId, photo.file);
    const found = await detect(await engine.pixels(photoId, INPUT), opts.allow || []);
    if (!found.length) return { photo, photoId, size };
    log(`  rejected ${photo.provider} ${photo.id}: ${found.map(f => `${f.label} ${f.score}`).join(', ')}`);
    await engine.dropPhoto(photoId);
  }
  throw new Error('No photo without people, animals or vehicles found for this theme');
}

async function makeWallpaper(engine, slot, usedPhotoIds) {
  const { day, dueAt } = slot;
  const r = rngFrom(`${dueAt}:${history.posts.length}`);
  const themeKey = themeFor(day, slot.index, cfg), theme = themes.themes[themeKey];
  const items = chooseTexts({ day, dueAt, themeKey, themes, bank, history, cfg, r }).slice(0, slot.variant === 'pair' ? 2 : undefined);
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
  if (slot.variant === 'pair') {
    save('1-left-or-right.jpg', await engine.slide('pair', designs[0], { d2: designs[1], text: 'Left or right? Pick your lock screen', video: slot.format === 'slideshow' }));
    save('2-left.jpg', await engine.slide('wall', designs[0], { w: 1080, h: 1920 }));
    save('3-right.jpg', await engine.slide('wall', designs[1], { w: 1080, h: 1920 }));
    save('4-follow.jpg', await engine.slide('cta', designs[1], 'Left or right? Comment L or R'));
    for (const d of designs) await engine.dropPhoto(d.photoId);
    const caption = buildCaption({ hook: 'Left or right? Both are free to save', items, theme, cfg, year: day.slice(0, 4) });
    return { date: day, slot: slot.time, dueAt, name, dir, kind: 'wallpaper', variant: 'pair', theme: themeKey, hook: 'Left or right?',
      texts: items.map(i => i.id), title: caption.title, photoList: photos, looks: designs.map(d => ({ layout: d.layout, grade: d.grade, paper: d.paper, font: d.font })), caption: caption.text, slides };
  }
  save('1-hook.jpg', await engine.slide('hook', { ...designs[0], noSwipe: slot.format === 'slideshow' }, hook));
  /* Each phone preview is followed by the free wallpaper itself, full screen and clean, so people can save it. */
  for (let i = 0; i < designs.length; i++) {
    save(`${2 * i + 2}-preview-${i + 1}.jpg`, await engine.slide('mock', designs[i], i + 1));
    save(`${2 * i + 3}-wallpaper-${i + 1}.jpg`, await engine.slide('wall', designs[i], { w: 1080, h: 1920 }));
  }
  save(`${2 * designs.length + 2}-follow.jpg`, await engine.slide('cta', designs[designs.length - 1], 'Save your favourite and set it as your lock screen'));
  for (const d of designs) await engine.dropPhoto(d.photoId);
  const caption = buildCaption({ hook, items, theme, cfg, year: day.slice(0, 4) });
  return {
    date: day, slot: slot.time, dueAt, name, dir, kind: 'wallpaper', theme: themeKey, hook,
    texts: items.map(i => i.id), title: caption.title, photoList: photos,
    looks: designs.map(d => ({ layout: d.layout, grade: d.grade, paper: d.paper, font: d.font })),
    caption: caption.text, slides
  };
}

const postDir = slot => { const name = `${slot.day}_${slot.time.replace(':', '')}`, dir = path.join(OUT, name); fs.mkdirSync(dir, { recursive: true }); return { name, dir }; };
const plainLook = (photoId, grade) => ({ photoId, grade, gs: 0.55, bright: -0.08, grain: 0.15, vig: 0.3, zoom: 1.35 });

/* Islamic site carousel: a photo that really shows the site (its name is in the photo's tags), or a plain background. */
async function makeSite(engine, slot, usedPhotoIds) {
  const r = rngFrom(`${slot.dueAt}:site:${history.posts.length}`);
  const order = siteOrder(sites, history, r);
  let site = null, ph = null;
  for (const s of order.slice(0, 6)) {
    try { ph = await cleanPhoto(engine, { photos: s.photos }, usedPhotoIds, r, { mustMatch: s.names, anyShape: true, allow: SITE_ALLOW, tries: 4 }); site = s; break; }
    catch (e) { log(`  no clean photo of ${s.name}: ${e.message}`); }
  }
  if (!site) { site = order[0]; log(`  ${site.name}: no photo found, using a plain background`); }
  log(`${slot.day} ${slot.time} site ${site.id} (${site.kind})${ph ? ` on ${ph.photo.provider} ${ph.photo.id}` : ''}`);
  const { name, dir } = postDir(slot);
  const d = plainLook(ph ? ph.photoId : null, 'natural');
  const no = seriesCount('siteId', slot.dueAt) % sites.length + 1, quiz = !!ph && no % 2 === 0;
  site = { ...site, series: `${no}/${sites.length}` };
  const slides = [];
  const save = (f, buf) => { const file = path.join(dir, f); fs.writeFileSync(file, buf); slides.push(file); };
  if (quiz) save('0-quiz.jpg', await engine.slide('site', d, { s: site, part: 'quiz' }));
  save('1-cover.jpg', await engine.slide('site', { ...d, swipe: slot.format !== 'slideshow' }, { s: site, part: 'cover' }));
  save('2-story.jpg', await engine.slide('site', d, { s: site, part: 'story' }));
  save('3-fact.jpg', await engine.slide('site', d, { s: site, part: 'fact' }));
  save('4-follow.jpg', await engine.slide('cta', d.photoId ? d : { ...d, photoId: null }, 'Which site should we show next? Tell us in the comments'));
  if (ph) await engine.dropPhoto(ph.photoId);
  const caption = siteCaption(site, cfg);
  if (quiz) caption.text = `Where is this? Comment your guess 👇\n\n${caption.text}`;
  return { date: slot.day, slot: slot.time, dueAt: slot.dueAt, name, dir, kind: 'site', siteId: site.id, quiz, theme: `site:${site.id}`, hook: quiz ? 'Where is this?' : site.hook,
    texts: [], title: caption.title, photoList: ph ? [ph.photo] : [], caption: caption.text, slides };
}

/* Arabic word post: word, root, Quran count and the languages that still use it, over a calm nature photo. */
async function makeWord(engine, slot, usedPhotoIds) {
  const r = rngFrom(`${slot.dueAt}:word:${history.posts.length}`);
  const w = { ...wordOrder(words, history, r)[0], series: `${seriesCount('wordId', slot.dueAt) % words.length + 1}/${words.length}` };
  let ph = null;
  try { ph = await cleanPhoto(engine, themes.themes[pick(r, slot.photoThemes || ['hope'])], usedPhotoIds, r, { tries: 4 }); }
  catch (e) { log(`  no background photo: ${e.message}`); }
  log(`${slot.day} ${slot.time} word ${w.id} (${w.tr})`);
  const { name, dir } = postDir(slot);
  const d = plainLook(ph ? ph.photoId : null, pick(r, ['matte', 'dusk', 'mono']));
  const slides = [];
  const save = (f, buf) => { const file = path.join(dir, f); fs.writeFileSync(file, buf); slides.push(file); };
  for (const [i, part] of ['hook', ...(w.root ? ['root'] : []), 'quran', 'today'].entries()) save(`${i + 1}-${part}.jpg`, await engine.slide('word', { ...d, swipe: slot.format !== 'slideshow' }, { w, part }));
  save(`${slides.length + 1}-follow.jpg`, await engine.slide('cta', d, 'Follow for a new Arabic word every day'));
  if (ph) await engine.dropPhoto(ph.photoId);
  const caption = wordCaption(w, cfg);
  return { date: slot.day, slot: slot.time, dueAt: slot.dueAt, name, dir, kind: 'word', wordId: w.id, theme: `word:${w.id}`, hook: w.hook,
    texts: [], title: caption.title, photoList: ph ? [ph.photo] : [], caption: caption.text, slides };
}

/* Hijri calendar: on the 1st (the whole month) and the 12th (what is coming up) of each Islamic month. */
async function makeCalendar(engine, slot, usedPhotoIds) {
  const r = rngFrom(`${slot.dueAt}:cal`);
  const kind = hijri(slot.day).day === 1 ? 'month' : 'mid';
  const cal = buildCalendar(slot.day, kind);
  let ph = null;
  try { ph = await cleanPhoto(engine, themes.themes.sacred, usedPhotoIds, r, { tries: 4 }); }
  catch (e) { log(`  no background photo: ${e.message}`); }
  log(`${slot.day} ${slot.time} calendar (${kind}): ${cal.title}`);
  const { name, dir } = postDir(slot);
  const file = path.join(dir, '1-calendar.jpg');
  fs.writeFileSync(file, await engine.slide('calendar', plainLook(ph ? ph.photoId : null, 'dusk'), cal));
  if (ph) await engine.dropPhoto(ph.photoId);
  const caption = calendarCaption(cal, cfg, slot.day.slice(0, 4));
  return { date: slot.day, slot: slot.time, dueAt: slot.dueAt, name, dir, kind: 'calendar', calendar: kind, theme: `calendar:${kind}`, hook: cal.hook,
    texts: [], title: caption.title, photoList: ph ? [ph.photo] : [], caption: caption.text, slides: [file] };
}

/* Preview sheet, caption, credits and (for slideshows) the video with a nature sound. */
async function finish(engine, slot, post) {
  slot = { ...slot };
  fs.mkdirSync(path.join(OUT, 'sheets'), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'sheets', `${post.name}.jpg`), await engine.sheet(post.slides));
  fs.writeFileSync(path.join(post.dir, 'caption.txt'), `${post.caption}\n`);
  const credits = post.photoList.map((ph, i) => `${i + 1}. ${ph.provider} ${ph.id} by ${ph.author} (${ph.license}) ${ph.page}`);
  post.format = 'carousel';
  if (slot.format === 'slideshow' && post.slides.length === 1) slot = { ...slot, format: 'reflect', sounds: slot.sounds.length ? slot.sounds : DEFAULT_SOUNDS };
  if (slot.format === 'reflect') {
    const sound = pickSound(slot.sounds, history);
    if (sound) {
      try {
        const video = path.join(post.dir, 'video.mp4');
        makeStill({ image: post.slides[0], sound: path.join(LIB, sound.file), out: video, seconds: 12 });
        post.video = video; post.format = 'slideshow';
        post.sound = { file: sound.file, kind: sound.kind, title: sound.title, author: sound.author, license: sound.license, page: sound.page };
        fs.copyFileSync(video, path.join(OUT, 'sheets', `${post.name}.mp4`));
        credits.push(`Sound: "${sound.title}" by ${sound.author} (${sound.license}) ${sound.page}`);
        log(`  reflect video 12 s with ${sound.kind} sound ${sound.file}`);
      } catch (e) { log(`  could not make the video (${e.message}); posting the image instead`); }
    }
  }
  if (slot.format === 'slideshow') {
    const sound = pickSound(slot.sounds, history);
    if (!sound) log('  no nature sound available yet, so this one goes out as a photo carousel');
    else {
      try {
        const video = path.join(post.dir, 'video.mp4');
        const words = ['word', 'site', 'name', 'dua'].includes(post.kind);
        const v = makeSlideshow({ slides: post.slides, sound: path.join(LIB, sound.file), out: video, hold: words ? 4.2 : post.slides.length > 6 ? 2.6 : 2.8, edge: words ? 3.6 : 3.2 });
        post.caption = post.caption.replace(/save your favourite and set it as your lock screen/i, 'pause on your favourite and screenshot it for your lock screen').replace(/save the wallpaper and set it as your lock screen/i, 'pause on the wallpaper and screenshot it for your lock screen');
        post.video = video; post.format = 'slideshow';
        post.sound = { file: sound.file, kind: sound.kind, title: sound.title, author: sound.author, license: sound.license, page: sound.page };
        fs.copyFileSync(video, path.join(OUT, 'sheets', `${post.name}.mp4`));
        credits.push(`Sound: "${sound.title}" by ${sound.author} (${sound.license}) ${sound.page}`);
        log(`  slideshow ${v.seconds} s with ${sound.kind} sound ${sound.file}`);
      } catch (e) { log(`  could not make the slideshow (${e.message}); posting a photo carousel instead`); }
    }
  }
  fs.writeFileSync(path.join(post.dir, 'credits.txt'), `${credits.join('\n')}\n`);
  post.photos = post.photoList.map(({ file, ...m }) => m);
  return post;
}

/* One verse or Name designed over a fresh photo, like a wallpaper (up to 3 photos tried for legibility). */
async function textDesign(engine, item, themeKey, usedPhotoIds, r, extra = {}) {
  const theme = themes.themes[themeKey] || themes.themes.hope, look = carouselLook(r, themeKey);
  let pickd = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { photo, photoId } = await cleanPhoto(engine, theme, usedPhotoIds, r);
    const best = await directDesign(engine, r, { item, photoId, look, layouts: ['full'] });
    best.d = { ...best.d, ...extra };
    if (!pickd || best.score > pickd.best.score) { if (pickd) await engine.dropPhoto(pickd.best.d.photoId); pickd = { photo, best }; }
    else await engine.dropPhoto(photoId);
    if (best.ok) break;
  }
  return pickd;
}

/* The 99 Names in order: the Name, a free wallpaper of it, where it comes from. */
async function makeName(engine, slot, usedPhotoIds) {
  const r = rngFrom(`${slot.dueAt}:name:${history.posts.length}`);
  const it = NAMES[seriesCount('nameId', slot.dueAt) % NAMES.length], num = nameNum(it);
  log(`${slot.day} ${slot.time} name ${num} of 99: ${it.title} (${it.id})`);
  const { name, dir } = postDir(slot);
  const { photo, best } = await textDesign(engine, it, 'names', usedPhotoIds, r);
  const d = best.d, slides = [];
  const save = (f, buf) => { const file = path.join(dir, f); fs.writeFileSync(file, buf); slides.push(file); };
  save('1-name.jpg', await engine.slide('name', { ...d, swipe: slot.format !== 'slideshow' }, { it, part: 'hook', num }));
  save('2-wallpaper.jpg', await engine.slide('wall', d, { w: 1080, h: 1920 }));
  save('3-source.jpg', await engine.slide('name', d, { it, part: 'source', num }));
  save('4-follow.jpg', await engine.slide('cta', d, 'Save the wallpaper and follow for the next Name'));
  await engine.dropPhoto(d.photoId);
  const text = [`Name ${num} of 99: ${it.title} ✨`, '', `${it.ar} · ${it.title} · ${it.tr}`,
    /^Jami/.test(it.src) ? `Listed among the 99 Names in the hadith of ${it.src}.` : `It appears in the Quran in ${it.src}.`, '',
    'Free to use: save the wallpaper and set it as your lock screen 🤍', 'Follow so you don’t miss the next Name.', '',
    '#99namesofallah #asmaulhusna #namesofallah #allah #islam #muslim #islamicreminder'].join('\n');
  return { date: slot.day, slot: slot.time, dueAt: slot.dueAt, name, dir, kind: 'name', nameId: it.id, theme: 'names', hook: `Name ${num} of 99`,
    texts: [it.id], title: `Name ${num} of 99: ${it.title}`.slice(0, 90), photoList: [photo], caption: text, slides };
}

/* Dua for…: verified Quranic duas for one situation, each as a free wallpaper with its translation. */
async function makeDua(engine, slot, usedPhotoIds) {
  const r = rngFrom(`${slot.dueAt}:dua:${history.posts.length}`);
  const topic = duaFor[seriesCount('duaId', slot.dueAt) % duaFor.length];
  const items = topic.items.map(id => bank.find(b => b.id === id)).filter(Boolean);
  log(`${slot.day} ${slot.time} ${topic.title}: ${items.map(i => i.id).join(', ')}`);
  const { name, dir } = postDir(slot);
  const slides = [], photos = [], designs = [];
  const save = (f, buf) => { const file = path.join(dir, f); fs.writeFileSync(file, buf); slides.push(file); };
  for (const it of items) { const { photo, best } = await textDesign(engine, it, 'dua', usedPhotoIds, r, { showTr: it.cat === 'Quran' }); photos.push(photo); designs.push(best.d); }
  save('1-hook.jpg', await engine.slide('hook', { ...designs[0], noSwipe: slot.format === 'slideshow' }, topic.hook));
  for (let i = 0; i < designs.length; i++) save(`${i + 2}-dua-${i + 1}.jpg`, await engine.slide('wall', designs[i], { w: 1080, h: 1920 }));
  save(`${designs.length + 2}-follow.jpg`, await engine.slide('cta', designs[designs.length - 1], 'Save this dua and share it with someone who needs it'));
  for (const d of designs) await engine.dropPhoto(d.photoId);
  const caption = buildCaption({ hook: `${topic.hook} 🤲`, items, theme: themes.themes.dua, cfg, year: slot.day.slice(0, 4) });
  return { date: slot.day, slot: slot.time, dueAt: slot.dueAt, name, dir, kind: 'dua', duaId: topic.id, theme: 'dua', hook: topic.hook,
    texts: items.map(i => i.id), title: caption.title, photoList: photos, caption: caption.text, slides };
}

/* Pause and reflect: one verse, slowly zoomed, with a nature sound. */
async function makeReflect(engine, slot, usedPhotoIds) {
  const r = rngFrom(`${slot.dueAt}:reflect:${history.posts.length}`);
  const themeKey = ['hope', 'sabr', 'tawakkul', 'dhikr'][Math.floor(Date.parse(slot.dueAt) / 864e5) % 4];
  const item = chooseTexts({ day: slot.day, dueAt: slot.dueAt, themeKey, themes, bank, history, cfg, r }).find(x => x.cat === 'Quran')
    || chooseTexts({ day: slot.day, dueAt: slot.dueAt, themeKey, themes, bank, history, cfg, r })[0];
  log(`${slot.day} ${slot.time} reflect (${themeKey}): ${item.id}`);
  const { name, dir } = postDir(slot);
  const { photo, best } = await textDesign(engine, item, themeKey, usedPhotoIds, r, { showTr: item.cat === 'Quran' });
  const file = path.join(dir, '1-verse.jpg');
  fs.writeFileSync(file, await engine.slide('wall', best.d, { w: 1080, h: 1920 }));
  await engine.dropPhoto(best.d.photoId);
  const caption = buildCaption({ hook: 'Pause and reflect 🤍', items: [item], theme: themes.themes[themeKey], cfg, year: slot.day.slice(0, 4) });
  return { date: slot.day, slot: slot.time, dueAt: slot.dueAt, name, dir, kind: 'reflect', theme: themeKey, hook: 'Pause and reflect',
    texts: [item.id], title: caption.title, photoList: [photo], caption: caption.text, slides: [file] };
}

/* Buffer's status page: true while it lists a TikTok photo-post incident that is not resolved, false if not listed, null if unreadable. */
async function photoIncidentListed() {
  try {
    const res = await fetch('https://status.buffer.com/', { headers: { 'User-Agent': 'fajr-frames/1.0' }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) return null;
    const text = (await res.text()).replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    if (text.length < 200) return null;
    const i = text.search(/tiktok photo posts?[^.]{0,40}fail/i);
    if (i < 0) return false;
    return !/resolved/i.test(text.slice(i, i + 400));
  } catch (e) { return null; }
}

/* TikTok photo posts break from time to time (Buffer then reports an error that mentions photo posts).
   While the last photo post failed that way, every new post is made as a video. Carousels are tried again (one post)
   only once Buffer's status page no longer lists the incident, or after 7 days if the page cannot be read. */
async function photoPostsBroken() {
  if (env.PHOTO_AS_VIDEO === 'true') return 'video';
  if (env.PHOTO_AS_VIDEO === 'false') return false;
  const tried = history.posts.filter(x => x.format === 'carousel' && ['sent', 'failed'].includes(x.status)).sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const last = tried[tried.length - 1];
  if (!last || last.status === 'sent' || !/photo/i.test(last.error || '')) return false;
  const pending = history.posts.some(x => x.format === 'carousel' && x.status === 'scheduled' && x.dueAt > last.dueAt && Date.parse(x.dueAt) > Date.now());
  if (pending) return 'video';
  const listed = await photoIncidentListed();
  log(`Buffer status page: ${listed === true ? 'TikTok photo incident still open' : listed === false ? 'no TikTok photo incident listed' : 'could not be read'}`);
  const age = Date.now() - Date.parse(last.dueAt);
  if (listed === true) return 'video';
  if (listed === false) return age > 12 * 3600 * 1000 ? 'probe' : 'video';
  return age > 7 * 864e5 ? 'probe' : 'video';
}

const MAKERS = { wallpaper: makeWallpaper, site: makeSite, word: makeWord, calendar: makeCalendar, name: makeName, dua: makeDua, reflect: makeReflect };
async function makePost(engine, slot, usedPhotoIds) {
  return finish(engine, slot, await MAKERS[slot.kind](engine, slot, usedPhotoIds));
}

/* Uploads and schedules one post. A slideshow that Buffer will not take goes out as a photo carousel instead. */
async function publish(buffer, target, post) {
  if (post.format === 'slideshow') {
    try {
      const id = await buffer.upload(post.video, target.organizationId);
      await buffer.waitReady(target.organizationId, id);
      return await buffer.schedule({ channelId: target.channel.id, text: post.caption, title: post.title, dueAt: post.dueAt, assetIds: [id], video: true });
    } catch (e) {
      log(`  video post failed (${e.message}); scheduling the slides as a photo carousel instead`);
      post.videoError = e.message.slice(0, 300); post.format = 'carousel';
    }
  }
  const assetIds = [];
  for (const f of post.slides) assetIds.push(await buffer.upload(f, target.organizationId));
  return buffer.schedule({ channelId: target.channel.id, text: post.caption, title: post.title, dueAt: post.dueAt, assetIds });
}

async function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  /* Read-only: what happened to posts due in the last 2 days (nothing is created or changed). */
  if (env.BUFFER_STATUS === 'true' && env.BUFFER_API_KEY) {
    const b = new BufferClient(env.BUFFER_API_KEY, env);
    const q = await b.gql(`{ __type(name: "Query") { fields { name args { name type { name kind ofType { name } } } } } }`);
    log('Query fields: ' + q.__type.fields.map(f => `${f.name}(${f.args.map(a => `${a.name}: ${a.type.name || a.type.ofType?.name}`).join(', ')})`).join('; '));
    const t = await b.gql(`{ __type(name: "Post") { fields { name type { name kind ofType { name } } } } }`);
    const fields = t.__type ? t.__type.fields.map(f => f.name) : [];
    log('Post fields: ' + fields.join(', '));
    const want = ['id', 'status', 'dueAt', 'sentAt', 'externalLink', 'error'].filter(f => fields.includes(f)).map(f => f === 'error' ? 'error { message }' : f).join(' ');
    const listed = await photoIncidentListed();
    log(`Status page check: ${listed === true ? 'TikTok photo incident open' : listed === false ? 'no incident listed' : 'could not be read'}`);
    const since = Date.now() - 2 * 864e5;
    for (const post of history.posts.filter(x => x.bufferPostId && x.status === 'scheduled' && Date.parse(x.dueAt) > since && Date.parse(x.dueAt) < Date.now() + 864e5)) {
      try { const d = await b.gql(`query($input: PostInput!) { post(input: $input) { ${want} } }`, { input: { id: post.bufferPostId } }); log(`${post.dueAt} ${post.kind}: ${JSON.stringify(d.post)}`); }
      catch (e) { log(`${post.dueAt} ${post.kind}: ${e.message}`); }
    }
    return;
  }

  /* Read-only check of the Buffer API's input types (nothing is created or changed). */
  if (env.BUFFER_SCHEMA === 'true' && env.BUFFER_API_KEY) {
    const b = new BufferClient(env.BUFFER_API_KEY, env);
    for (const t of ['TikTokPostMetadataInput', 'CreatePostInput', 'AssetsInput', 'VideoAssetInput', 'ImageAssetInput', 'AssetInput', 'VideoMetadataInput', 'PostInputMetaData', 'TikTokPostMetadataInput']) {
      try {
        const d = await b.gql(`query($n: String!) { __type(name: $n) { name kind inputFields { name type { kind name ofType { kind name ofType { kind name } } } } } }`, { n: t });
        const f = d.__type ? (d.__type.inputFields || []).map(x => `${x.name}: ${x.type.name || x.type.ofType?.name || x.type.ofType?.ofType?.name}${x.type.kind === 'NON_NULL' ? '!' : ''}`).join(', ') : 'not found';
        log(`${t}: ${f}`);
      } catch (e) { log(`${t}: ${e.message}`); }
    }
    for (const en of ['SchedulingType', 'ShareMode', 'PostType']) {
      try { const d = await b.gql(`query($n: String!) { __type(name: $n) { enumValues { name } } }`, { n: en }); log(`${en}: ${d.__type ? (d.__type.enumValues || []).map(v => v.name).join(', ') : 'not found'}`); }
      catch (e) { log(`${en}: ${e.message}`); }
    }
    return;
  }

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
    /* Every post moves by the same number of whole days, so it keeps its time of day (each time has its own post type). */
    let shift = 0;
    if (waiting.length) {
      const first = waiting[0];
      while (shift < 60 && Date.parse(first.dueAt) - (shift + 1) * 864e5 > soon) shift++;
    }
    const free = waiting.map(post => { const day = addDays(post.dueAt.slice(0, 10), -shift); const time = post.dueAt.slice(11, 16); return { day, time, dueAt: `${day}T${time}:00.000Z` }; });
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

  /* What happened to posts that were due: sent, or failed with Buffer's reason. */
  if (live) {
    /* All waiting posts are checked: a post can also go out early (for example with Share now in Buffer). */
    for (const post of history.posts.filter(x => x.status === 'scheduled' && x.bufferPostId)) {
      try {
        const st = await buffer.postStatus(post.bufferPostId);
        if (st.status === 'sent') { post.status = 'sent'; post.sentAt = st.sentAt; post.link = st.externalLink; if (st.sentAt && Math.abs(Date.parse(st.sentAt) - Date.parse(post.dueAt)) > 3600e3) { log(`Post planned for ${post.dueAt} (${post.kind}) went out early, at ${st.sentAt}`); post.plannedFor = post.dueAt; post.dueAt = st.sentAt; } }
        else if (st.status === 'error') { post.status = 'failed'; post.error = st.error?.message || 'unknown'; log(`Post ${post.dueAt} (${post.kind}) failed in Buffer: ${post.error}`); }
      } catch (e) { if (/not found/i.test(e.message)) post.status = 'missing'; }
    }
  }
  const photoMode = await photoPostsBroken();
  if (photoMode) log(`TikTok photo posts are failing in Buffer, so photo posts go out as videos${photoMode === 'probe' ? ' (one photo post is tried again to see if it works)' : ''}`);
  const slots = slotsToFill().map(x => ({ ...x }));
  let probe = photoMode === 'probe';
  for (const x of slots) {
    if (!photoMode || x.format !== 'carousel') continue;
    if (probe && x.kind !== 'calendar') { probe = false; continue; }
    x.format = 'slideshow'; x.sounds = x.sounds && x.sounds.length ? x.sounds : DEFAULT_SOUNDS;
  }
  log(`${live ? 'LIVE' : 'PREVIEW (nothing is posted)'}: ${slots.length ? slots.map(x => `${x.day} ${x.time}`).join(', ') : 'queue is already full'}`);
  if (!slots.length) return summary([], []);

  if (slots.some(x => x.format === 'slideshow')) {
    try { const lib = await ensureLibrary({ target: 12, perRun: 6, env }); log(`Nature sounds in the library: ${lib.length}`); }
    catch (e) { log(`Could not update the sound library: ${e.message}`); }
  }
  const usedPhotoIds = new Set(history.posts.flatMap(x => (x.photos || []).map(ph => `${ph.provider}:${ph.id}`)));
  const engine = await openEngine({ bank, cfg, env });
  const done = [], failed = [];
  try {
    for (const slot of slots) {
      try {
        const post = await makePost(engine, slot, usedPhotoIds);
        if (live) {
          post.bufferPostId = await publish(buffer, target, post);
          post.status = 'scheduled';
          post.createdAt = new Date().toISOString();
          const { slides, caption, dir, photoList, video, ...rec } = post;
          history.posts.push(rec);
          writeJson(histFile, history);
        } else {
          const { slides, caption, dir, photoList, video, ...rec } = post;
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
  saveSearchCache();
  const lines = [`## Fajr Frames: ${live ? 'scheduled' : 'preview only'}`, ''];
  for (const x of done) lines.push(`- **${x.date} ${x.slot} UTC** ${x.kind} ${x.format} (${x.theme}): ${x.hook}${x.texts.length ? ` · texts ${x.texts.join(', ')}` : ''}${x.sound ? ` · sound ${x.sound.file}` : ''}`);
  for (const f of failed) lines.push(`- ❌ **${f.day}**: ${f.error}`);
  if (!done.length && !failed.length) lines.push('Nothing to do: the next days are already scheduled.');
  lines.push('', 'See the slides on the **previews** branch of this repository, or download the **preview** artifact from this run.');
  const md = lines.join('\n') + '\n';
  /* A page with every post as a strip of slides, published to the "previews" branch so it can be viewed on GitHub. */
  if (done.length) {
    const page = [`# Fajr Frames previews`, '', `Made ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC · ${live ? 'these posts are scheduled in Buffer' : 'preview only, nothing was posted'}`, ''];
    for (const x of done) page.push(`## ${x.date} · ${x.slot} UTC · ${x.kind} ${x.format} · ${x.theme}`, '', `![${x.name}](${x.name}.jpg)`, '', ...(x.format === 'slideshow' ? [`[Watch the slideshow (${x.sound.kind} sound)](${x.name}.mp4)`, ''] : []), '```', x.caption, '```', '');
    for (const f of failed) page.push(`## ❌ ${f.day}`, '', f.error, '');
    fs.mkdirSync(path.join(OUT, 'sheets'), { recursive: true });
    fs.writeFileSync(path.join(OUT, 'sheets', 'README.md'), page.join('\n'));
  }
  fs.writeFileSync(path.join(OUT, 'summary.md'), md);
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, md);
  console.log('\n' + md);
}

main().catch(e => { console.error(e); process.exitCode = 1; });
