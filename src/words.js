/* Arabic word post: least recently shown word first. */
import { shuffle } from './util.js';

export function wordOrder(words, history, r) {
  const last = {};
  for (const post of history.posts || []) if (!['deleted', 'failed', 'missing'].includes(post.status) && post.wordId) last[post.wordId] = post.dueAt;
  return shuffle(r, words).sort((a, b) => (last[a.id] || '').localeCompare(last[b.id] || ''));
}

export function wordCaption(w, cfg) {
  const lines = [
    `${w.hook} ✨`, '',
    `${w.ar} · ${w.tr} · “${w.meaning}”`,
    ...(w.root ? [`Root: ${w.root} (${w.rootTr})${w.rootMeaning ? `: “${w.rootMeaning}”` : ''}`] : []),
    w.countAs === 'verb' ? `In the Quran: ${w.count} times as a verb. First: ${w.first}.`
      : w.countAs === 'root' ? `In the Quran: words from its root appear ${w.count} times. First: ${w.first}.`
      : `In the Quran: ${w.count} times${w.rootCount ? `. Words from its root: ${w.rootCount} times` : ''}. First: ${w.first}.`,
    ...(w.fact ? [w.fact] : []), '',
    'Still used today:',
    ...w.langs.map(l => `• ${l.lang}: ${l.word} – ${l.meaning}`), '',
    'Counts: Quranic Arabic Corpus. Other counting methods can differ slightly.',
    'Which language do you speak? Comment below 👇',
    cfg.phase === 'shop' ? 'Islamic lock screens: link in bio.' : 'Follow for a new Arabic word every day.', '',
    ['#arabic', '#learnarabic', '#quranicarabic', '#arabicwords', '#islam', '#muslim', '#etymology'].join(' ')
  ];
  return { text: lines.join('\n').slice(0, 2200), title: w.hook.slice(0, 90) };
}
