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
    else if (kind === 'cta') c = ctaSlide(D, arg);
    else if (kind === 'cover') c = coverImg(D);
    else { c = slideCanvas((arg && arg.w) || 1320, (arg && arg.h) || 2868); render(c.getContext('2d'), c.width, c.height, D, 'export'); }
    return c.toDataURL('image/jpeg', q || 0.92);
  }
};
