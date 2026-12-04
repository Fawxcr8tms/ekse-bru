/* ============================================================
   ekse bru — shared helpers: UI utils, publish pipeline, seed data,
   payments stub, cart. Loaded by both the storefront and the admin.
   ============================================================ */
window.EB = window.EB || {};

/* ---------------- UI utils ---------------- */
EB.ui = (function () {
  const cfg = EB.config;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => cfg.currency + ' ' + Number(n).toLocaleString(cfg.locale, { minimumFractionDigits: 0, maximumFractionDigits: 2 });

  // Blobs -> object URLs (cached). Strings (remote URLs) pass straight through.
  const urlCache = new WeakMap();
  function imgSrc(x) {
    if (!x) return '';
    if (typeof x === 'string') return x;
    if (!urlCache.has(x)) urlCache.set(x, URL.createObjectURL(x));
    return urlCache.get(x);
  }

  let toastEl;
  function toast(msg, kind) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'toast'; toastEl.setAttribute('role', 'status'); document.body.appendChild(toastEl); }
    toastEl.textContent = msg; toastEl.dataset.kind = kind || '';
    toastEl.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(() => toastEl.classList.remove('show'), 2800);
  }

  function countdown(iso) {
    let ms = Math.max(0, new Date(iso).getTime() - Date.now());
    const d = Math.floor(ms / 864e5); ms -= d * 864e5;
    const h = Math.floor(ms / 36e5); ms -= h * 36e5;
    const m = Math.floor(ms / 6e4); ms -= m * 6e4;
    const s = Math.floor(ms / 1e3);
    const p = (n) => String(n).padStart(2, '0');
    return { d: p(d), h: p(h), m: p(m), s: p(s) };
  }
  const toLocalInput = (iso) => { if (!iso) return ''; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

  return { $, $$, esc, money, imgSrc, toast, countdown, toLocalInput };
})();

/* ---------------- Theme: each drop's colours -> CSS variables ----------------
   theme = { bg, ink, accent, ticker } (hex). Everything else (muted text, lines,
   panels, text-on-button colour) is derived so it always stays readable. */
EB.theme = (function () {
  const DEF = { bg: '#000000', ink: '#ffffff', accent: '#f13517', ticker: '#f13517' };
  const rgb = (h) => { h = String(h || '').replace('#', ''); if (h.length === 3) h = h.replace(/./g, '$&$&'); const n = parseInt(h, 16) || 0; return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const hex = (r, g, b) => '#' + [r, g, b].map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
  const mix = (a, b, t) => { const A = rgb(a), B = rgb(b); return hex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t); };
  const lum = (h) => { const c = rgb(h).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
  const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const best = (c, opts) => opts.reduce((m, o) => contrast(c, o) > contrast(c, m) ? o : m, opts[0]);
  function hsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
    if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; }
    return [h, s, l];
  }
  function fromHsl(h, s, l) {
    const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
    const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return hex(f(0) * 255, f(8) * 255, f(4) * 255);
  }

  function vars(t) {
    t = Object.assign({}, DEF, t || {});
    const bg = t.bg, ink = t.ink, accent = t.accent, ticker = t.ticker, light = lum(bg) > .35;
    return { light, v: {
      '--bg': bg, '--fg': ink, '--red': accent, '--red-d': mix(accent, light ? '#ffffff' : '#000000', .2),
      '--soft': mix(bg, ink, .8), '--muted': mix(bg, ink, .55), '--dim': mix(bg, ink, .38), '--line': mix(bg, ink, .16),
      '--panel': mix(bg, ink, .05), '--panel-2': mix(bg, ink, .09),
      '--on-accent': best(accent, [ink, bg, '#ffffff', '#111111']),
      '--ticker-bg': ticker, '--ticker-fg': best(ticker, [ink, bg, '#ffffff', '#111111'])
    } };
  }
  function apply(t) {
    const r = vars(t), root = document.documentElement;
    Object.keys(r.v).forEach(k => root.style.setProperty(k, r.v[k]));
    root.toggleAttribute('data-light', r.light);
    const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = r.v['--bg'];
  }

  /* Pull a palette from artwork (canvas or loaded img). Ignores transparent pixels. */
  function extract(src) {
    const S = 96, w0 = src.naturalWidth || src.width, h0 = src.naturalHeight || src.height;
    const k = Math.min(1, S / Math.max(w0, h0)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w0 * k)); c.height = Math.max(1, Math.round(h0 * k));
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(src, 0, 0, c.width, c.height);
    const d = x.getImageData(0, 0, c.width, c.height).data, buckets = new Map(); let total = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 200) continue; total++;
      const key = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4;
      let b = buckets.get(key); if (!b) { b = { n: 0, r: 0, g: 0, b: 0 }; buckets.set(key, b); }
      b.n++; b.r += d[i]; b.g += d[i + 1]; b.b += d[i + 2];
    }
    if (!total) return Object.assign({}, DEF);
    const cl = [];
    Array.from(buckets.values()).sort((a, b) => b.n - a.n).forEach(b => {
      const r = b.r / b.n, g = b.g / b.n, bl = b.b / b.n;
      const hit = cl.find(q => Math.hypot(q.r - r, q.g - g, q.b - bl) < 48);
      if (hit) { const t = hit.n + b.n; hit.r = (hit.r * hit.n + r * b.n) / t; hit.g = (hit.g * hit.n + g * b.n) / t; hit.b = (hit.b * hit.n + bl * b.n) / t; hit.n = t; }
      else cl.push({ r, g, b: bl, n: b.n });
    });
    cl.forEach(q => { const h = hsl(q.r, q.g, q.b); q.w = q.n / total; q.h = h[0]; q.s = h[1]; q.l = h[2]; q.hex = hex(q.r, q.g, q.b); });
    const sig = cl.filter(q => q.w >= .01);
    const score = (q) => q.s * Math.sqrt(q.w);
    const vivid = sig.filter(q => q.s > .35 && q.l > .28 && q.l < .78).sort((a, b) => score(b) - score(a));
    const gap = (a, b) => { const g = Math.abs(a - b) % 360; return Math.min(g, 360 - g); };
    const accent = vivid[0], ticker = accent ? (vivid.find(q => gap(q.h, accent.h) > 40) || accent) : null;
    const lightC = sig.filter(q => q.l > .78).sort((a, b) => b.w - a.w)[0];
    const darkC = sig.filter(q => q.l < .3).sort((a, b) => a.l - b.l)[0];
    const base = darkC || accent || sig[0] || { h: 0, s: 0, l: 0 };
    const bg = fromHsl(base.h, Math.min(base.s, .4), Math.min(base.l, .1));
    let ink = lightC ? lightC.hex : '#f6f1e7'; if (contrast(ink, bg) < 7) ink = '#f6f1e7';
    return { bg, ink, accent: accent ? accent.hex : DEF.accent, ticker: ticker ? ticker.hex : DEF.ticker };
  }
  return { DEF, apply, vars, extract, contrast };
})();

/* ---------------- Publish: flatten composites into static images ---------------- */
EB.publish = (function () {
  const C = EB.compositor;
  const LABELS = { tee: 'Oversized Boxy Tee', hoodie: 'Heavyweight Hoodie', sticker: 'Die-Cut Sticker' };

  /* cfgs: [{type, enabled, price, stock, colors:['black','white'], name?}]
     placements: { tee, hoodie, sticker } (see compositor.defaultPlacement)
     Returns product objects whose `images` are final JPEG Blobs. */
  async function buildProducts(art, cfgs, placements, onProgress, width) {
    const W = width || 1200;
    await C.ready;
    const out = [];
    const active = cfgs.filter(c => c.enabled);
    let done = 0;
    for (const c of active) {
      const pl = placements[c.type];
      const images = {};
      if (c.type === 'sticker') {
        images.none = [await C.renderBlob({ type: 'sticker', art, placement: pl, width: W })];
      } else {
        const printSide = pl.side, otherSide = printSide === 'front' ? 'back' : 'front';
        for (const color of c.colors) {
          images[color] = [
            await C.renderBlob({ type: c.type, color, side: printSide, art, placement: pl, width: W }),
            await C.renderBlob({ type: c.type, color, side: otherSide, art, placement: pl, width: W })
          ];
        }
      }
      out.push({
        type: c.type, name: c.name || LABELS[c.type], price: Number(c.price) || 0, stock: Math.max(0, parseInt(c.stock, 10) || 0),
        colors: c.type === 'sticker' ? ['none'] : c.colors, printSide: c.type === 'sticker' ? null : pl.side, images
      });
      done++; if (onProgress) onProgress(done / active.length);
    }
    return out;
  }
  return { buildProducts, LABELS };
})();

/* ---------------- Seed: Isikhathi Sidliwe Yinja (photo drop) ----------------
   v2 runs once per browser: clears every earlier demo/test drop and the cart,
   then loads this drop as the only live one. Images are real photos in
   assets/drops/isikhathi/ (URL strings, not rendered mockups). */
EB.seed = (function () {
  const KEY = 'eb:seeded:v2';
  const P = 'assets/drops/isikhathi/';
  const THEME = { bg: '#191b24', ink: '#efe7d2', accent: '#e8609f', ticker: '#3f9c99' };
  const ART = P + 'art.webp';
  async function ensure() {
    let seeded = false; try { seeded = !!localStorage.getItem(KEY); } catch (e) {}
    if (seeded) {
      // v3: give the already-seeded photo drop its colours + hero artwork (sales untouched)
      for (const d of await EB.db.getDrops()) if (d.photo && !d.theme) await EB.db.patchDrop(d.id, { theme: THEME, heroArt: ART });
      return false;
    }
    for (const d of await EB.db.getDrops()) await EB.db.deleteDrop(d.id);
    if (EB.cart) EB.cart.clear();
    await EB.db.saveDrop({
      title: 'Isikhathi Sidliwe Yinja',
      story: 'Zulu for "the time has been eaten by the dog." What you say when the deadline is gone and nobody saw it leave. Whatever you were putting off? Dog food now.',
      status: 'live', dropAt: null, photo: true, theme: THEME, heroArt: ART,
      hero: [P + 'group.jpg', P + 'model-teal.jpg', P + 'model-black.jpg'],
      products: [{
        type: 'tee', name: 'Isikhathi Boxy Tee', price: 550, stock: 20, sold: 0,
        colors: ['black', 'white', 'teal'], printSide: 'front',
        images: {
          black: [P + 'flat-black.jpg', P + 'model-black.jpg', P + 'print-closeup.jpg', P + 'flat-all.jpg'],
          white: [P + 'flat-white.jpg', P + 'group-white.jpg', P + 'group.jpg'],
          teal:  [P + 'flat-teal.jpg', P + 'model-teal.jpg', P + 'group-teal.jpg', P + 'flat-all.jpg']
        },
        views: {
          black: ['Flat lay', 'On model', 'Print detail', 'All colours'],
          white: ['Flat lay', 'On model', 'Group'],
          teal:  ['Flat lay', 'On model', 'Group', 'All colours']
        }
      }]
    });
    try { localStorage.setItem(KEY, '1'); } catch (e) {}
    return true;
  }
  return { ensure };
})();

/* ---------------- Old demo seed (kept for reference, no longer called) ---------------- */
EB.seedDemo = (function () {
  async function ensure() {
    const existing = await EB.db.getDrops();
    if (existing.length) return false;

    const C = EB.compositor, D = EB.config.defaults;
    const mk = (type, extra) => Object.assign({ type, enabled: true, price: D[type].price, stock: D[type].stock, colors: ['black', 'white'] }, extra || {});
    const placements = () => ({ tee: C.defaultPlacement('tee'), hoodie: C.defaultPlacement('hoodie'), sticker: C.defaultPlacement('sticker') });
    const day = 864e5;
    const specs = [
      { art: 'assets/logo-hand-black.png', title: 'Eksé Hand', story: 'Where it started. The shaka that became a signature. Sold out in under an hour.', status: 'archived', sold: 'all', ago: 14 },
      { art: 'assets/logo-hand-white.png', title: 'Night Shift', story: 'White ink, black cloth, 2am energy. The full run is gone.', status: 'archived', sold: 'all', ago: 7 },
      { art: 'assets/logo-hand-red.png', title: 'Red Hand', story: 'Demo drop: this is placeholder artwork so you can see the storefront. Open /admin.html, upload your own transparent PNG, tweak the placement and hit Publish Weekly Drop. Your illustrations replace this one.', status: 'live', sold: 13, ago: 0 }
    ];
    for (const s of specs) {
      const art = await C.loadArt(s.art);
      const pls = placements();
      const products = await EB.publish.buildProducts(art, [mk('tee'), mk('hoodie'), mk('sticker', { colors: ['none'] })], pls, null, 800);
      products.forEach((p, i) => { p.sold = s.sold === 'all' ? p.stock : (i === 0 ? Math.min(13, p.stock) : i === 1 ? Math.min(9, p.stock) : Math.min(31, p.stock)); });
      await EB.db.saveDrop({ title: s.title, story: s.story, status: s.status, dropAt: null, products, demo: true }, { blob: await new Promise(r => art.toBlob(r, 'image/png')), placements: pls });
    }
    return true;
  }
  return { ensure };
})();

/* ---------------- Payments (simulated) ---------------- */
EB.payments = (function () {
  /* Return { provider, reference } on success; throw on failure.
     PayFast: build the signed form server-side (needs your merchant key + passphrase),
              then redirect to https://www.payfast.co.za/eng/process (or the sandbox URL).
              Mark the order 'paid' from PayFast's ITN webhook, not from the browser.
     Yoco:    create a checkout on your server with the secret key, redirect to
              the returned redirectUrl, confirm via webhook. */
  async function charge(order) {
    const p = EB.config.payments.provider;
    if (p === 'payfast') throw new Error('PayFast is not wired up yet. See js/common.js → EB.payments');
    if (p === 'yoco')    throw new Error('Yoco is not wired up yet. See js/common.js → EB.payments');
    await new Promise(r => setTimeout(r, 1100));
    return { provider: 'simulated', reference: 'SIM-' + Math.random().toString(36).slice(2, 10).toUpperCase() };
  }
  return { charge };
})();

/* ---------------- Cart (localStorage; stock is only enforced at placeOrder) ---------------- */
EB.cart = (function () {
  const KEY = 'eb:cart';
  let items = [];
  const subs = [];
  try { items = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { items = []; }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(items)); } catch (e) {} subs.forEach(f => f()); };
  const keyOf = (i) => [i.dropId, i.type, i.color, i.size || ''].join('|');
  const perType = (dropId, type) => items.filter(i => i.dropId === dropId && i.type === type).reduce((s, i) => s + i.qty, 0);

  /* left = pieces still in stock for that product right now */
  function add(item, left) {
    const max = Math.min(EB.config.maxPerItemPerOrder, left);
    const have = perType(item.dropId, item.type);
    if (left <= 0) return { ok: false, msg: 'Sold out.' };
    if (have + item.qty > max) {
      return { ok: false, msg: have >= max ? 'Limit reached: max ' + EB.config.maxPerItemPerOrder + ' per customer.' : 'Only ' + (max - have) + ' more allowed.' };
    }
    const k = keyOf(item), ex = items.find(i => keyOf(i) === k);
    if (ex) ex.qty += item.qty; else items.push(Object.assign({}, item));
    save(); return { ok: true };
  }
  function setQty(index, qty, left) {
    const it = items[index]; if (!it) return;
    const others = perType(it.dropId, it.type) - it.qty;
    const max = Math.min(EB.config.maxPerItemPerOrder, left) - others;
    it.qty = Math.max(0, Math.min(qty, max));
    if (it.qty === 0) items.splice(index, 1);
    save();
  }
  const remove = (index) => { items.splice(index, 1); save(); };
  const clear = () => { items = []; save(); };
  return { get items() { return items; }, add, setQty, remove, clear, subscribe: (f) => subs.push(f), count: () => items.reduce((s, i) => s + i.qty, 0) };
})();
