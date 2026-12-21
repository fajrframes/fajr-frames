/* Small API that the pipeline calls from Node (through Playwright). */
FONT_FILES.push(
  ['Inter', 'inter-latin-500-normal.woff2', { weight: '500' }],
  ['Inter', 'inter-latin-600-normal.woff2', { weight: '600' }]
);

function luma(ctx, x, y, w, h) {
  x = Math.max(0, Math.floor(x)); y = Math.max(0, Math.floor(y));
  w = Math.max(1, Math.floor(w)); h = Math.max(1, Math.floor(h));
  const px = ctx.getImageData(x, y, w, h).data;
  let s = 0, s2 = 0, n = 0;
  for (let i = 0; i < px.length; i += 4) {
    const v = (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255;
    s += v; s2 += v * v; n++;
  }
  const m = s / n;
  return { mean: m, std: Math.sqrt(Math.max(0, s2 / n - m * m)) };
}

/* Calendar slide: Islamic month grid (big Hijri day, small Gregorian date, coloured dots) and the list of special days. */
function calendarSlide(d, cal) {
  const W = 1080, H = 1920, c = slideCanvas(W, H), ctx = c.getContext('2d'), SANS = '"Inter",system-ui,sans-serif';
  backdrop(ctx, W, H, d); ctx.fillStyle = 'rgba(8,10,12,0.35)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center'; ctx.direction = 'rtl'; ctx.fillStyle = '#f3ead6'; ctx.font = '84px "Amiri"';
  ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 16; ctx.fillText(cal.arTitle, W / 2, 190); ctx.shadowBlur = 0;
  ctx.direction = 'ltr'; ctx.fillStyle = '#f7f4ee'; ctx.font = `600 50px ${SANS}`;
  let tl = wrapLatin(ctx, cal.title, 940), ty = 275; tl.forEach((l, i) => ctx.fillText(l, W / 2, ty + i * 58)); ty += (tl.length - 1) * 58;
  ctx.fillStyle = 'rgba(247,244,238,0.75)'; ctx.font = `500 30px ${SANS}`; ctx.fillText(cal.range, W / 2, ty + 50);
  const rows = cal.cells.length / 7, top = ty + 95, cw = 136, ch = rows > 5 ? 104 : 118, x0 = (W - cw * 7) / 2;
  ctx.fillStyle = 'rgba(12,15,18,0.6)'; rr(ctx, x0 - 14, top - 10, cw * 7 + 28, 70 + rows * ch + 16, 34); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 2; ctx.stroke();
  ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach((w, i) => { ctx.fillStyle = 'rgba(247,244,238,0.6)'; ctx.font = `500 26px ${SANS}`; ctx.fillText(w, x0 + cw * i + cw / 2, top + 42); });
  cal.cells.forEach((cell, i) => {
    const cx = x0 + cw * (i % 7) + cw / 2, cy = top + 70 + Math.floor(i / 7) * ch;
    ctx.globalAlpha = cell.inRange ? 1 : 0.28;
    if (cell.today) { ctx.fillStyle = 'rgba(227,194,106,0.22)'; rr(ctx, cx - cw / 2 + 6, cy + 4, cw - 12, ch - 8, 18); ctx.fill(); }
    ctx.fillStyle = cell.newMonth ? '#e3c26a' : '#f7f4ee'; ctx.font = `600 44px ${SANS}`; ctx.fillText(String(cell.h), cx, cy + 52);
    ctx.fillStyle = 'rgba(247,244,238,0.62)'; ctx.font = `500 22px ${SANS}`; ctx.fillText(cell.g, cx, cy + 82);
    const n = cell.dots.length; cell.dots.forEach((col, k) => { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(cx + (k - (n - 1) / 2) * 20, cy + 102, 7, 0, Math.PI * 2); ctx.fill(); });
    ctx.globalAlpha = 1;
  });
  let y = top + 70 + rows * ch + 70;
  ctx.textAlign = 'left';
  for (const e of cal.events) {
    if (y > H - 230) break;
    ctx.fillStyle = e.color; ctx.beginPath(); ctx.arc(x0 + 10, y - 10, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f7f4ee'; ctx.font = `600 30px ${SANS}`; ctx.fillText(e.when, x0 + 36, y);
    ctx.fillStyle = 'rgba(247,244,238,0.82)'; ctx.font = `500 28px ${SANS}`;
    const L = wrapLatin(ctx, e.label, cw * 7 - 40); L.forEach((l, i) => ctx.fillText(l, x0 + 36, y + 40 + i * 36));
    y += 40 + L.length * 36 + 26;
  }
  ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(247,244,238,0.7)'; ctx.font = `500 24px ${SANS}`;
  const foot = [cal.note, cal.footer].filter(Boolean).flatMap(t => wrapLatin(ctx, t, 940));
  foot.forEach((l, i) => ctx.fillText(l, W / 2, H - 150 - (foot.length - 1 - i) * 32));
  ctx.fillStyle = 'rgba(247,244,238,0.8)'; ctx.font = `600 26px ${SANS}`; try { ctx.letterSpacing = '6px'; } catch (e) {}
  ctx.fillText((cfg.brand || '').toUpperCase(), W / 2, H - 80); try { ctx.letterSpacing = '0px'; } catch (e) {}
  return c;
}

/* Shared pieces for the site and word slides. */
const SANS2 = '"Inter",system-ui,sans-serif';
function bg(ctx, W, H, d, dark) {
  if (d.photoId && photos.has(d.photoId)) { backdrop(ctx, W, H, d); ctx.fillStyle = `rgba(8,10,12,${dark})`; ctx.fillRect(0, 0, W, H); return; }
  const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#16302b'); g.addColorStop(1, '#0c1214');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const v = ctx.createRadialGradient(W / 2, H * 0.45, W * 0.2, W / 2, H * 0.45, H * 0.8); v.addColorStop(0, 'rgba(227,194,106,0.08)'); v.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
}
function label(ctx, W, text, y) {
  ctx.save(); ctx.textAlign = 'center'; ctx.direction = 'ltr'; ctx.fillStyle = '#e3c26a'; ctx.font = `600 28px ${SANS2}`;
  try { ctx.letterSpacing = '7px'; } catch (e) {} ctx.fillText(text.toUpperCase(), W / 2, y); ctx.restore();
}
function para(ctx, W, text, y, size, weight, color, maxW, lh) {
  ctx.save(); ctx.textAlign = 'center'; ctx.direction = 'ltr'; ctx.fillStyle = color; ctx.font = `${weight} ${size}px ${SANS2}`;
  ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 12;
  const L = wrapLatin(ctx, text, maxW || 900); L.forEach((l, i) => ctx.fillText(l, W / 2, y + i * size * (lh || 1.3))); ctx.restore();
  return y + L.length * size * (lh || 1.3);
}
function brandFoot(ctx, W, H, extra) {
  ctx.save(); ctx.textAlign = 'center'; ctx.direction = 'ltr';
  if (extra) { ctx.fillStyle = 'rgba(247,244,238,0.6)'; ctx.font = `500 24px ${SANS2}`; ctx.fillText(extra, W / 2, H - 140); }
  ctx.fillStyle = 'rgba(247,244,238,0.8)'; ctx.font = `600 26px ${SANS2}`; try { ctx.letterSpacing = '6px'; } catch (e) {}
  ctx.fillText((cfg.brand || '').toUpperCase(), W / 2, H - 80); ctx.restore();
}
function arabic(ctx, W, text, y, size, color) {
  ctx.save(); ctx.textAlign = 'center'; ctx.direction = 'rtl'; ctx.fillStyle = color || '#f7f4ee';
  let fs = size; ctx.font = `${fs}px "Amiri"`; while (ctx.measureText(text).width > 920 && fs > 60) { fs -= 8; ctx.font = `${fs}px "Amiri"`; }
  ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 20; ctx.fillText(text, W / 2, y); ctx.restore(); return fs;
}

/* Islamic site slides: 'cover' (hook, photo, name, place, date), 'story', 'fact'. */
function siteSlide(d, s, part) {
  const W = 1080, H = 1920, c = slideCanvas(W, H), ctx = c.getContext('2d');
  const img = d.photoId && photos.get(d.photoId);
  bg(ctx, W, H, d, part === 'cover' ? 0.2 : 0.38);
  const kindLabel = s.kind === 'historic' ? 'Historic site' : 'Modern mosque';
  if (part === 'quiz') {
    const q = slideCanvas(W, H);
    render(q.getContext('2d'), W, H, { ...d, noText: true, layout: 'full', zoom: 1.1, blur: 0, vig: 0.45, bright: Math.min(d.bright, -0.12), px: 0, py: 0 }, 'export');
    ctx.drawImage(q, 0, 0);
    const g = ctx.createLinearGradient(0, 0, 0, H * 0.45); g.addColorStop(0, 'rgba(8,10,12,0.75)'); g.addColorStop(1, 'rgba(8,10,12,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H * 0.45);
    label(ctx, W, s.series ? `Guess the place · ${s.series}` : 'Guess the place', 200);
    const yb = bigText(ctx, W, 'Where is this?', 330, 96, 2);
    para(ctx, W, 'Comment your guess before the answer appears', yb + 10, 36, 500, '#f0e6cf', 860);
    brandFoot(ctx, W, H, '');
    return c;
  }
  if (part === 'cover') {
    label(ctx, W, s.series ? `${kindLabel} · ${s.series}` : kindLabel, 170);
    let y = bigText(ctx, W, s.hook, 270, 70, 3) + 10;
    if (img) {
      const cw = 960, ch = Math.max(560, Math.min(900, Math.round(cw * img.naturalHeight / img.naturalWidth)));
      const card = slideCanvas(cw, ch);
      render(card.getContext('2d'), cw, ch, { ...d, noText: true, layout: 'full', zoom: 1.05, blur: 0, vig: 0.15, bright: Math.max(d.bright, -0.1), px: 0, py: 0 }, 'export');
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 40; rr(ctx, (W - cw) / 2, y, cw, ch, 36); ctx.fillStyle = '#000'; ctx.fill(); ctx.restore();
      ctx.save(); rr(ctx, (W - cw) / 2, y, cw, ch, 36); ctx.clip(); ctx.drawImage(card, (W - cw) / 2, y); ctx.restore();
      y += ch + 90;
    } else y = Math.max(y + 160, 900);
    y = para(ctx, W, s.name, y, 58, 600, '#f7f4ee', 940, 1.15);
    y = para(ctx, W, s.place, y + 6, 34, 500, 'rgba(247,244,238,0.78)', 940);
    para(ctx, W, s.date, y + 14, 36, 600, '#e3c26a', 940);
    brandFoot(ctx, W, H, d.swipe ? 'swipe →' : '');
  } else {
    label(ctx, W, part === 'story' ? (s.kind === 'historic' ? 'What happened' : 'The story') : 'Did you know?', 680);
    let y = 760;
    if (part === 'story') y = para(ctx, W, s.date, y + 20, 48, 600, '#e3c26a', 900) + 40;
    else y += 40;
    para(ctx, W, part === 'story' ? s.happened : s.fact, y, part === 'story' ? 48 : 54, 500, '#f7f4ee', 880, 1.32);
    brandFoot(ctx, W, H, `${s.name} · ${s.place}`);
  }
  return c;
}

/* Arabic word slides: 'hook', 'root', 'quran', 'today'. The Arabic comes from the word list (taken from the Quranic Arabic Corpus). */
function wordSlide(d, w, part) {
  const W = 1080, H = 1920, c = slideCanvas(W, H), ctx = c.getContext('2d');
  bg(ctx, W, H, d, 0.42);
  if (part === 'hook') {
    label(ctx, W, w.series ? `Arabic word · ${w.series}` : 'Arabic word', 260);
    bigText(ctx, W, w.hook, 380, 64, 3);
    arabic(ctx, W, w.ar, 1020, 230);
    let y = para(ctx, W, w.tr, 1250, 70, 600, '#f7f4ee', 900);
    para(ctx, W, `“${w.meaning}”`, y + 10, 42, 500, 'rgba(247,244,238,0.8)', 900);
    brandFoot(ctx, W, H, d.swipe ? 'swipe →' : '');
  } else if (part === 'root') {
    label(ctx, W, 'The root', 600);
    arabic(ctx, W, w.root, 860, 180, '#e3c26a');
    let y = para(ctx, W, w.rootTr, 1100, 64, 600, '#f7f4ee', 900);
    if (w.rootMeaning) y = para(ctx, W, `“${w.rootMeaning}”`, y + 6, 42, 500, 'rgba(247,244,238,0.8)', 900);
    para(ctx, W, `Words from this root appear ${w.rootCount} times in the Quran.`, y + 70, 44, 500, '#f7f4ee', 860, 1.3);
    brandFoot(ctx, W, H, `${w.tr} · ${w.ar}`);
  } else if (part === 'quran') {
    label(ctx, W, 'In the Quran', 560);
    ctx.save(); ctx.textAlign = 'center'; ctx.fillStyle = '#e3c26a'; ctx.font = `600 230px ${SANS2}`; ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 20; ctx.fillText(String(w.count), W / 2, 840); ctx.restore();
    let y = para(ctx, W, w.countAs === 'verb' ? 'times as a verb' : w.countAs === 'root' ? 'times from its root' : 'times', 930, 46, 600, '#f7f4ee', 900);
    y = para(ctx, W, `First: ${w.first}`, y + 10, 36, 500, 'rgba(247,244,238,0.78)', 900);
    if (w.fact) para(ctx, W, w.fact, y + 80, 44, 500, '#f7f4ee', 860, 1.32);
    brandFoot(ctx, W, H, 'Counts: Quranic Arabic Corpus');
  } else {
    const n = w.langs.length;
    let y = Math.round(960 - n * 140);
    label(ctx, W, 'Still used today', y - 140);
    for (const L of w.langs) {
      label(ctx, W, L.lang, y);
      y = para(ctx, W, L.word, y + 88, 76, 600, '#f7f4ee', 900, 1.1);
      y = para(ctx, W, L.meaning, y + 4, 36, 500, 'rgba(247,244,238,0.78)', 900) + 70;
    }
    brandFoot(ctx, W, H, `from Arabic ${w.tr} · ${w.ar}`);
  }
  return c;
}


/* 99 Names: 'hook' (number, Arabic, transliteration, meaning) and 'source'. The Arabic comes from the verified text bank. */
function nameSlide(d, it, part, num) {
  const W = 1080, H = 1920, c = slideCanvas(W, H), ctx = c.getContext('2d');
  bg(ctx, W, H, d, 0.45);
  if (part === 'hook') {
    label(ctx, W, `Name ${num} of 99`, 300);
    ctx.save(); ctx.textAlign = 'center'; ctx.direction = 'rtl'; ctx.fillStyle = '#f3ead6';
    let fs = 200; ctx.font = `${fs}px "Amiri Quran"`; while (ctx.measureText(it.ar).width > 940 && fs > 70) { fs -= 8; ctx.font = `${fs}px "Amiri Quran"`; }
    ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 20; ctx.fillText(it.ar, W / 2, 860); ctx.restore();
    let y = para(ctx, W, it.title, 1080, 64, 600, '#f7f4ee', 940, 1.15);
    para(ctx, W, it.tr, y + 10, 42, 500, 'rgba(247,244,238,0.82)', 900);
    brandFoot(ctx, W, H, d.swipe ? 'swipe →' : '');
  } else {
    label(ctx, W, 'Where it comes from', 700);
    const t = /^Jami/.test(it.src) ? `It is listed among the 99 Names in the hadith of ${it.src}.` : `It appears in the Quran, in ${it.src}.`;
    para(ctx, W, t, 800, 48, 500, '#f7f4ee', 860, 1.32);
    brandFoot(ctx, W, H, `${it.title} · ${num} of 99`);
  }
  return c;
}

/* "Left or right?": two designs side by side. */
function pairSlide(d1, d2, text, video) {
  const W = 1080, H = 1920, c = slideCanvas(W, H), ctx = c.getContext('2d');
  backdrop(ctx, W, H, d1);
  const w = 470, h = w * 1434 / 660, y = 560;
  [[d1, 40], [d2, W - 40 - w]].forEach(([d, x], i) => {
    drawPhone(ctx, phoneShot({ ...DEF, ...d }), x, y, w);
    ctx.save(); ctx.fillStyle = 'rgba(247,244,238,0.95)'; ctx.beginPath(); ctx.arc(x + w / 2, y + h + 70, 44, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#14191d'; ctx.font = `600 40px ${SANS2}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(i ? 'R' : 'L', x + w / 2, y + h + 72); ctx.restore();
  });
  bigText(ctx, W, text, 250, 84, 3);
  brandFoot(ctx, W, H, video ? 'both are free · pause and screenshot' : 'swipe → both are free to save');
  return c;
}

window.FF = {
  async init(opts) {
    BANK = opts.bank;
    byId = Object.fromEntries(BANK.map(b => [b.id, b]));
    Object.assign(cfg, opts.cfg || {});
    const res = await Promise.allSettled(FONT_FILES.map(([fam, file, desc]) =>
      new FontFace(fam, `url(${FB}${file})`, desc).load().then(f => { document.fonts.add(f); return fam; })));
    const failed = res.map((r, i) => r.status === 'rejected' ? FONT_FILES[i][1] : null).filter(Boolean);
    fontsOK = failed.length === 0;
    return { fontsOK, failed };
  },
  setCfg(c) { Object.assign(cfg, c); },
  async addPhoto(id, url) {
    const img = new Image();
    img.src = url;
    await img.decode();
    photos.set(id, img);
    return { w: img.naturalWidth, h: img.naturalHeight };
  },
  dropPhoto(id) { photos.delete(id); },
  /* The photo letterboxed into a square (grey 114 padding, top-left), as RGB bytes in base64, for the object detector. */
  pixels(id, S) {
    const img = photos.get(id), c = slideCanvas(S, S), g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = 'rgb(114,114,114)'; g.fillRect(0, 0, S, S);
    const r = Math.min(S / img.naturalWidth, S / img.naturalHeight);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, Math.round(img.naturalWidth * r), Math.round(img.naturalHeight * r));
    const d = g.getImageData(0, 0, S, S).data, out = new Uint8Array(S * S * 3);
    for (let i = 0, j = 0; i < d.length; i += 4) { out[j++] = d[i]; out[j++] = d[i + 1]; out[j++] = d[i + 2]; }
    let bin = '';
    for (let i = 0; i < out.length; i += 0x8000) bin += String.fromCharCode.apply(null, out.subarray(i, i + 0x8000));
    return btoa(bin);
  },
  tcheck(d) { return tcheck({ ...DEF, ...d }); },
  fontsFor(id) { return (byId[id] || {}).fonts || []; },

  /* How readable will the text be? Measures the photo under the text block
     and how big the Arabic ends up, on a phone-shaped canvas. */
  legibility(d) {
    const D = { ...DEF, ...d }, W = 330, H = 717;
    const c = slideCanvas(W, H), ctx = c.getContext('2d');
    render(ctx, W, H, { ...D, noText: true }, 'export');
    const A = regions(W, H, D).text, Lo = layoutText(ctx, D, A);
    const top = Math.max(H * 0.02, Math.min(Lo.top, H * 0.98 - Lo.h));
    const band = luma(ctx, A.cx - A.boxW / 2, top, A.boxW, Lo.h);
    return { onPhoto: !!A.onPhoto, mean: band.mean, std: band.std, arFs: Lo.blocks[0].fs / W, lines: Lo.blocks[0].lines.length };
  },

  /* A strip of small slides side by side, for the previews page. */
  async sheet(urls, h) {
    const imgs = await Promise.all(urls.map(u => { const i = new Image(); i.src = u; return i.decode().then(() => i); }));
    const w = Math.round(h * 1080 / 1920), gap = 12;
    const c = slideCanvas(imgs.length * w + (imgs.length - 1) * gap, h), g = c.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height);
    imgs.forEach((im, i) => { g.imageSmoothingQuality = 'high'; g.drawImage(im, i * (w + gap), 0, w, h); });
    return c.toDataURL('image/jpeg', 0.82);
  },

  /* kind: wall | mock | hook | cta | cover. Returns a JPEG data URL. */
  slide(kind, d, arg, q) {
    const D = { ...DEF, ...d };
    let c;
    if (kind === 'hook') c = hookSlide(D, arg);
    else if (kind === 'mock') c = mockSlide(D, arg);
    else if (kind === 'cta' && !(D.photoId && photos.has(D.photoId))) {
      const W = 1080, H = 1920; c = slideCanvas(W, H); const ctx = c.getContext('2d'); bg(ctx, W, H, D, 0);
      const yb = bigText(ctx, W, arg, 780, 72, 4);
      para(ctx, W, cfg.shopOpen ? 'Full resolution · link in bio' : 'A new one every day · follow so you don’t miss it', yb + 40, 34, 500, '#f0e6cf', 900);
      brandFoot(ctx, W, H, '');
    }
    else if (kind === 'cta') c = ctaSlide(D, arg);
    else if (kind === 'cover') c = coverImg(D);
    else if (kind === 'calendar') c = calendarSlide(D, arg);
    else if (kind === 'site') c = siteSlide(D, arg.s, arg.part);
    else if (kind === 'word') c = wordSlide(D, arg.w, arg.part);
    else if (kind === 'name') c = nameSlide(D, arg.it, arg.part, arg.num);
    else if (kind === 'pair') c = pairSlide(D, { ...DEF, ...arg.d2 }, arg.text, arg.video);
    else { c = slideCanvas((arg && arg.w) || 1320, (arg && arg.h) || 2868); render(c.getContext('2d'), c.width, c.height, D, 'export'); }
    return c.toDataURL('image/jpeg', q || 0.92);
  }
};
