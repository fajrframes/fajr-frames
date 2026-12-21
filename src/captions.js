/* Captions are built from the verified text bank only: references and English
   translations are copied, never written by AI, so nothing religious can be misquoted. */

function line(item, n) {
  if (item.cat === 'Quran') {
    const src = item.trSrc && item.trSrc.startsWith('Pickthall') ? ' (Pickthall)' : '';
    const tr = item.tr.replace(/ \/ /g, ' ');
    return `${n}. ${item.ref}\n“${/^[a-z(]/.test(tr) ? '…' : ''}${tr}”${src}`;
  }
  if (item.cat === 'Names') return `${n}. ${item.title}: ${item.tr} (${item.src})`;
  if (item.ref && item.ref !== 'Common phrase') return `${n}. ${item.title}\n“${item.tr}” (${item.ref})`;
  return `${n}. ${item.title}: ${item.tr}`;
}

export function buildCaption({ hook, items, theme, cfg, year }) {
  const cta = cfg.phase === 'shop'
    ? 'Which one is your lock screen? Comment the number 🤍\nFull resolution, no watermark: link in bio.'
    : 'Free to use: save your favourite and set it as your lock screen 🤍\nWhich one did you pick? Comment the number.\nFollow for new lock screens every day.';
  const tags = [...new Set([...(theme.hashtags || []), ...cfg.baseHashtags])].map(t => t.replace('{year}', year)).slice(0, 7);
  if (!items.some(i => i.cat === 'Quran')) { const k = tags.indexOf('#quran'); if (k >= 0) tags.splice(k, 1); }
  const text = [hook, '', ...items.map((it, i) => line(it, i + 1)).join('\n\n').split('\n'), '', cta, '', tags.join(' ')].join('\n');
  return { text: text.slice(0, 2200), title: hook.slice(0, 90) };
}
