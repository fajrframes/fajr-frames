import { pick, shuffle, between } from './util.js';

/* Automatic art direction. Every combination here passes the Studio's
   transformation check: recomposed (zoom 1.25+ or a frame layout), own colour grade, and a finish. */

const GRADES_BY_THEME = {
  hope: ['warm', 'matte', 'sepia'], sabr: ['matte', 'mono', 'dusk'], dua: ['dusk', 'duo', 'matte'],
  names: ['matte', 'warm', 'mono', 'dusk'], dhikr: ['matte', 'warm'], tawakkul: ['mono', 'dusk', 'warm'],
  jumuah: ['warm', 'sepia', 'matte'], fajr: ['warm', 'matte', 'sepia'], ramadan_prep: ['dusk', 'duo', 'warm'],
  ramadan_start: ['dusk', 'duo', 'warm'], ramadan: ['dusk', 'duo', 'warm'], lastten: ['dusk', 'duo', 'mono'],
  eid: ['warm', 'matte'], dhulhijjah: ['sepia', 'warm', 'matte'], newyear: ['warm', 'dusk', 'matte']
};
const PAPERS_BY_GRADE = {
  warm: ['sand', 'bone', 'clay'], matte: ['bone', 'sand'], dusk: ['ink', 'black'],
  mono: ['bone', 'black', 'ink'], sepia: ['sand', 'bone'], duo: ['ink', 'olive']
};
const LAYOUTS = ['full', 'arch', 'inset', 'split'];

/* One look for the whole carousel, so the four designs belong together. */
export function carouselLook(r, themeKey) {
  const grade = pick(r, GRADES_BY_THEME[themeKey] || ['warm', 'matte']);
  return { grade, paper: pick(r, PAPERS_BY_GRADE[grade]), gs: Math.round(between(r, 0.55, 0.85) * 100) / 100 };
}

/* First-choice layouts for the designs in one carousel: as varied as possible. */
export function layoutOrder(r, n) {
  const first = shuffle(r, LAYOUTS);
  return Array.from({ length: n }, (_, i) => {
    const a = first[i % first.length];
    return [a, ...shuffle(r, LAYOUTS.filter(x => x !== a))];
  });
}

function fontFor(r, item) {
  const f = item.fonts || ['Amiri Quran'];
  if (item.cat === 'Quran') return r() < 0.7 && f.includes('Amiri Quran') ? 'Amiri Quran' : f[f.length > 1 ? 1 : 0];
  return pick(r, f);
}

/* The settings for one design in one layout. The renderer then checks legibility and may darken it. */
export function designFor(r, { item, photoId, look, layout }) {
  const onPhoto = layout === 'full' || layout === 'inset';
  const font = fontFor(r, item);
  const isQuran = item.cat === 'Quran';
  const r2 = v => Math.round(v * 100) / 100;
  return {
    itemId: item.id, photoId, layout, paper: look.paper, grade: look.grade, gs: look.gs,
    zoom: r2(layout === 'full' ? between(r, 1.3, 1.5) : between(r, 1.08, 1.3)),
    px: r2(between(r, -0.4, 0.4)), py: r2(between(r, -0.3, 0.3)), mirror: r() < 0.3,
    bright: onPhoto ? -0.14 : r2(between(r, -0.06, 0)),
    blur: 0, grain: r2(between(r, 0.25, 0.45)), vig: r2(between(r, 0.3, 0.5)),
    font, tcol: 'auto', size: 0.9, shadow: true,
    posY: layout === 'full' ? r2(between(r, 0.6, 0.68)) : layout === 'inset' ? 0.64 : 0.8,
    showRef: true, showTr: !onPhoto && isQuran, brackets: isQuran && ['Amiri Quran', 'Scheherazade New'].includes(font) && r() < 0.6,
    noText: false, custom: false
  };
}
