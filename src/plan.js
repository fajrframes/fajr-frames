import { hijri, weekday, daysBetween, shuffle } from './util.js';

const RAMADAN_THEMES = ['ramadan_prep', 'ramadan_start', 'ramadan', 'lastten'];

/* The Islamic-calendar theme of a day, or null on ordinary days. */
export function seasonFor(day) {
  const h = hijri(day);
  if (h.month === 8 && h.day >= 20) return 'ramadan_prep';
  if (h.month === 9) return h.day <= 3 ? 'ramadan_start' : h.day >= 20 ? 'lastten' : 'ramadan';
  if (h.month === 10 && h.day <= 3) return 'eid';
  if (h.month === 12 && h.day <= 9) return 'dhulhijjah';
  if (h.month === 12 && h.day <= 13) return 'eid';
  if (h.month === 1 && h.day <= 2) return 'newyear';
  return null;
}

/* Theme of one post slot (config.json "slots"). Seasons take over every slot but the morning one;
   on Eid every slot is Eid. Ordinary slots rotate through their list, never two equal themes in a day. */
export function themeFor(day, slotIndex, cfg) {
  const season = seasonFor(day);
  if (season && (slotIndex > 0 || season === 'eid')) return season;
  const dayNo = daysBetween('2026-01-01', day);
  const taken = new Set();
  let theme = null;
  cfg.slots.forEach((slot, i) => {
    if (i > slotIndex) return;
    let t;
    if (slot.themes === 'weekday') t = cfg.weekdayThemes[weekday(day)];
    else {
      const list = slot.themes;
      for (let k = 0; k < list.length; k++) { t = list[(dayNo + k) % list.length]; if (!taken.has(t)) break; }
    }
    if (taken.has(t)) t = ['hope', 'dua', 'names', 'dhikr', 'tawakkul', 'sabr', 'fajr'].find(x => !taken.has(x));
    taken.add(t);
    if (i === slotIndex) theme = t;
  });
  return theme || 'hope';
}

/* Seasonal texts (Ramadan, Eid, Friday, Hajj) only appear in their season; greetings only where a theme asks for them. */
function allowedOn(item, day, themeKey, theme, seasonalOnly) {
  const included = (theme.include || []).includes(item.id);
  if (item.cat === 'Greeting') return included;
  const month = hijri(day).month;
  if (seasonalOnly.lastten.includes(item.id)) return included || themeKey === 'lastten';
  if ((seasonalOnly.fitr || []).includes(item.id)) return RAMADAN_THEMES.includes(themeKey) || (themeKey === 'eid' && month === 10);
  if ((seasonalOnly.adha || []).includes(item.id)) return themeKey === 'dhulhijjah' || (themeKey === 'eid' && month === 12);
  if (seasonalOnly.ramadan.includes(item.id)) return included || RAMADAN_THEMES.includes(themeKey);
  if (seasonalOnly.eid.includes(item.id)) return included || themeKey === 'eid';
  if (seasonalOnly.friday.includes(item.id)) return included || weekday(day) === 'Fri';
  if (seasonalOnly.hajj.includes(item.id)) return included || themeKey === 'dhulhijjah';
  return true;
}

/* For every text, the nearest other day it is used on (past or already scheduled; 0 = same day). */
function usageIndex(history, day, field, dueAt) {
  const near = {};
  for (const post of history.posts || []) {
    if (post.dueAt === dueAt || post.status === 'deleted') continue;
    for (const id of [].concat(post[field] || [])) {
      const gap = Math.abs(daysBetween(post.date, day));
      if (near[id] === undefined || gap < near[id]) near[id] = gap;
    }
  }
  return near;
}

export function chooseTexts({ day, dueAt, themeKey, themes, bank, history, cfg, r }) {
  const theme = themes.themes[themeKey];
  const byIdGap = usageIndex(history, day, 'texts', dueAt);
  const titleOf = Object.fromEntries(bank.map(b => [b.id, b.title.toLowerCase()]));
  const gap = {};
  for (const it of bank) {
    const same = bank.filter(b => titleOf[b.id] === titleOf[it.id]).map(b => byIdGap[b.id]).filter(g => g !== undefined);
    if (same.length) gap[it.id] = Math.min(...same);
  }
  const primary = theme.tags[0];
  /* Seasonal themes have few texts of their own, so those may come back sooner (theme.cooldown). */
  const coolFor = it => (theme.cooldown && (it.tags.includes(primary) || (theme.include || []).includes(it.id))) ? theme.cooldown : cfg.textCooldownDays;
  const fresh = it => gap[it.id] === undefined || gap[it.id] >= coolFor(it);
  const inTheme = it => (theme.include || []).includes(it.id) || it.tags.some(t => theme.tags.includes(t));
  const pool = bank.filter(it => allowedOn(it, day, themeKey, theme, themes.seasonalOnly));
  const oldestFirst = arr => arr.slice().sort((a, b) => (gap[b.id] ?? 9999) - (gap[a.id] ?? 9999));
  /* Greetings a theme asks for (Jumu'ah Mubarakah, Eid Mubarak...) may come back every week. */
  const greeting = it => it.cat === 'Greeting' && (theme.include || []).includes(it.id) && (gap[it.id] ?? 9999) >= 6;
  const tiers = [
    shuffle(r, pool.filter(it => (theme.include || []).includes(it.id) && (fresh(it) || greeting(it)))),
    shuffle(r, pool.filter(it => it.tags.includes(primary) && fresh(it))),
    shuffle(r, pool.filter(it => inTheme(it) && fresh(it))),
    shuffle(r, pool.filter(it => !inTheme(it) && fresh(it))),
    oldestFirst(pool.filter(it => inTheme(it))),
    oldestFirst(pool)
  ];
  const out = [], titles = new Set();
  for (const tier of tiers) for (const it of tier) {
    if (out.length >= cfg.designsPerPost) break;
    const key = it.title.toLowerCase();
    if (out.includes(it) || titles.has(key)) continue;
    out.push(it); titles.add(key);
  }
  return out;
}

export function chooseHook({ day, dueAt, themeKey, themes, history, cfg, r }) {
  const hooks = themes.themes[themeKey].hooks;
  const gap = usageIndex(history, day, 'hook', dueAt);
  const fresh = hooks.filter(h => gap[h] === undefined || gap[h] >= cfg.hookCooldownDays);
  if (fresh.length) return shuffle(r, fresh)[0];
  return hooks.slice().sort((a, b) => (gap[b] ?? 9999) - (gap[a] ?? 9999))[0];
}
