/* Calendar posts: on the 1st of each Islamic month (the whole month) and on the 12th
   (what is still coming, into the next month). Umm al-Qura dates from the ICU data in Node. */
import { hijri, addDays, weekday } from './util.js';

export const CAL_DAYS = [1, 12];
const EN_MONTHS = ['Muharram', 'Safar', "Rabi' al-Awwal", "Rabi' ath-Thani", 'Jumada al-Ula', 'Jumada al-Akhirah', 'Rajab', "Sha'ban", 'Ramadan', 'Shawwal', "Dhul Qa'dah", 'Dhul Hijjah'];
const SACRED = [1, 7, 11, 12];
export const COLORS = { eid: '#f08a3c', fast: '#a46bd8', white: '#4aa3f0', monthu: '#5cbf6b', nights: '#e3c26a', season: '#e3c26a', tashriq: '#f0b27a' };

const arMonth = day => new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', { month: 'long', timeZone: 'UTC' }).format(new Date(day + 'T12:00:00Z'));
const gShort = day => new Date(day + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const gLong = day => new Date(day + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/* The special days of one Islamic date. Only days that are widely agreed on are marked. */
function eventsOf(day) {
  const { month: m, day: d } = hijri(day), wd = weekday(day), out = [];
  if (m === 1 && d === 1) out.push(['newyear', 'season', 'Islamic New Year']);
  if (m === 1 && (d === 9 || d === 10)) out.push(['ashura', 'fast', "Fasts of Tasu'a and Ashura (9 and 10 Muharram)"]);
  if (m === 9 && d === 1) out.push(['ramadan', 'season', 'Ramadan begins']);
  if (m === 9 && d >= 21) out.push(['lastten', 'nights', 'The last ten nights: seek Laylat al-Qadr, especially the odd nights']);
  if (m === 10 && d === 1) out.push(['fitr', 'eid', 'Eid al-Fitr']);
  if (m === 10 && d >= 2 && d <= 7) out.push(['shawwal', 'fast', 'Six days of Shawwal (any six days this month)']);
  if (m === 12 && d <= 8) out.push(['tenDays', 'season', 'The first ten days of Dhul Hijjah']);
  if (m === 12 && d === 9) out.push(['arafah', 'fast', 'Day of Arafah (fast if you are not on Hajj)']);
  if (m === 12 && d === 10) out.push(['adha', 'eid', 'Eid al-Adha']);
  if (m === 12 && d >= 11 && d <= 13) out.push(['tashriq', 'tashriq', 'Days of Tashriq (no fasting)']);
  const noFast = (m === 10 && d === 1) || (m === 12 && d >= 10 && d <= 13);
  if (d >= 13 && d <= 15 && m !== 9 && m !== 12) out.push(['white', 'white', 'The White Days (fasting on the 13th, 14th and 15th)']);
  if ((wd === 'Mon' || wd === 'Thu') && m !== 9 && !noFast) out.push(['monthu', 'monthu', 'Mondays and Thursdays (Sunnah fasting)']);
  return out;
}

/* kind: 'month' (whole month, posted on the 1st) or 'mid' (from the 12th into the next month). */
export function buildCalendar(day, kind) {
  const h = hijri(day);
  let start = day, end;
  if (kind === 'month') {
    start = addDays(day, 1 - h.day);
    end = start;
    while (hijri(addDays(end, 1)).month === h.month) end = addDays(end, 1);
  } else {
    end = day;
    for (;;) {
      const next = addDays(end, 1), hn = hijri(next);
      if (hn.month !== h.month && hn.day >= 12) break;
      end = next;
    }
  }
  const months = [];
  for (let d = start; d <= end; d = addDays(d, 1)) { const hm = hijri(d); const k = `${hm.month}/${hm.year}`; if (!months.find(x => x.k === k)) months.push({ k, m: hm.month, y: hm.year, ar: arMonth(d) }); }

  /* Grid from the Monday before the start to the Sunday after the end. */
  let g0 = start; while (weekday(g0) !== 'Mon') g0 = addDays(g0, -1);
  let g1 = end; while (weekday(g1) !== 'Sun') g1 = addDays(g1, 1);
  const cells = [];
  for (let d = g0; d <= g1; d = addDays(d, 1)) {
    const hd = hijri(d), gd = Number(d.slice(8, 10));
    cells.push({ h: hd.day, g: gd === 1 || d === g0 || hd.day === 1 ? gShort(d) : String(gd), inRange: d >= start && d <= end, today: d === day, dots: [...new Set(eventsOf(d).map(e => COLORS[e[1]]))], newMonth: hd.day === 1 });
  }

  /* Event list: consecutive days of the same event become one line; Mondays and Thursdays get one line without dates. */
  const groups = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    for (const [key, color, label] of eventsOf(d)) {
      if (key === 'monthu') { if (!groups.find(g => g.key === key)) groups.push({ key, color: COLORS[color], label, first: d, last: d, nodate: true }); continue; }
      const g = groups.find(x => x.key === key && addDays(x.last, 1) === d);
      if (g) g.last = d; else groups.push({ key, color: COLORS[color], label, first: d, last: d });
    }
  }
  if (kind === 'mid') {
    for (let d = addDays(start, 1); d <= end; d = addDays(d, 1)) {
      const x = hijri(d);
      if (x.day === 1 && ![1, 9, 10].includes(x.month)) groups.push({ key: 'start' + x.month, color: COLORS.season, label: `${EN_MONTHS[x.month - 1]} begins`, first: d, last: d });
    }
    groups.sort((a, b) => a.first.localeCompare(b.first));
  }
  const hName = d => { const x = hijri(d); return `${x.day} ${EN_MONTHS[x.month - 1]}`; };
  const hRange = (a, b) => { const x = hijri(a), y = hijri(b); return x.month === y.month ? `${x.day}–${y.day} ${EN_MONTHS[x.month - 1]}` : `${hName(a)} – ${hName(b)}`; };
  const gRange = (a, b) => a.slice(5, 7) === b.slice(5, 7) ? `${Number(a.slice(8, 10))}–${gShort(b)}` : `${gShort(a)} – ${gShort(b)}`;
  const events = groups.map(g => ({
    color: g.color, label: g.label,
    when: g.nodate ? 'Every week' : g.first === g.last ? `${hName(g.first)} · ${gShort(g.first)}` : `${hRange(g.first, g.last)} · ${gRange(g.first, g.last)}`
  }));
  events.sort((a, b) => (a.when === 'Every week') - (b.when === 'Every week'));

  const names = months.map(x => `${EN_MONTHS[x.m - 1]} ${x.y}`);
  const title = kind === 'month' ? `${EN_MONTHS[h.month - 1]} ${h.year}` : `Coming up: ${names.join(' – ')}`;
  const sacred = months.filter(x => SACRED.includes(x.m)).map(x => EN_MONTHS[x.m - 1]);
  return {
    kind, title, arTitle: months.map(x => x.ar).join(' · '), arYear: h.year,
    range: `${gLong(start)} – ${gLong(end)}`, cells, events,
    note: sacred.length ? `${sacred.join(' and ')} ${sacred.length > 1 ? 'are' : 'is'} among the four sacred months.` : '',
    footer: 'Dates follow the Umm al-Qura calendar and can differ by a day where you live.',
    hook: kind === 'month' ? `${EN_MONTHS[h.month - 1]} ${h.year}: the days to remember this month` : 'The days coming up: save this',
    start, end
  };
}

export function calendarCaption(cal, cfg, year) {
  const lines = [cal.hook, '', ...cal.events.map(e => `• ${e.when}: ${e.label}`), '', cal.note, cal.footer, '',
    'Save this so you don’t miss them 🤍', cfg.phase === 'shop' ? 'Full resolution lock screens: link in bio.' : 'Follow for a new lock screen every day.', '',
    ['#islamiccalendar', '#hijri', '#muslimtiktok', '#islamicreminder', '#sunnah'].join(' ')];
  return { text: lines.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n').slice(0, 2200), title: cal.hook.slice(0, 90) };
}
