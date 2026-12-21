/* Islamic sites post: one site a day, historic and contemporary in turn, least recently shown first. */
import { shuffle } from './util.js';

export function siteOrder(sites, history, r) {
  const last = {}; let lastKind = null;
  for (const post of history.posts || []) {
    if (['deleted', 'failed', 'missing'].includes(post.status) || !post.siteId) continue;
    last[post.siteId] = post.dueAt;
    const s = sites.find(x => x.id === post.siteId); if (s) lastKind = s.kind;
  }
  const want = lastKind === 'historic' ? 'contemporary' : 'historic';
  return shuffle(r, sites).sort((a, b) => (last[a.id] || '').localeCompare(last[b.id] || '') || (a.kind === want ? 0 : 1) - (b.kind === want ? 0 : 1));
}

export function siteCaption(s, cfg) {
  const tags = s.kind === 'historic' ? ['#islamichistory', '#muslimheritage', '#islamicsites'] : ['#mosque', '#islamicarchitecture', '#mosquesoftheworld'];
  const lines = [
    `${s.hook} 🕌`, '',
    `${s.name}, ${s.place}`,
    `${s.date}`, '',
    s.happened, '',
    `Did you know? ${s.fact}`, '',
    'Which site should we show next? Tell us in the comments.',
    cfg.phase === 'shop' ? 'Islamic lock screens: link in bio.' : 'Follow for a new Islamic site every day.', '',
    [...tags, '#islam', '#muslim', '#islamicreminder'].join(' ')
  ];
  return { text: lines.join('\n').slice(0, 2200), title: s.hook.slice(0, 90) };
}
