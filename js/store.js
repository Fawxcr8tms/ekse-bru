/* ============================================================
   ekse bru — storefront
   ============================================================ */
(function () {
  const { $, $$, esc, money, imgSrc, toast, countdown } = EB.ui;
  const db = EB.db, cfg = EB.config, cart = EB.cart;

  const state = { drops: [], byId: {}, hero: null, next: null, modal: null, view: 'cart', opener: null, art: {} };

  // paint last-seen drop colours straight away so there's no flash of the default theme
  try { const t = JSON.parse(localStorage.getItem('eb:theme') || 'null'); if (t) EB.theme.apply(t); } catch (e) {}

  /* ---------------- derive ---------------- */
  const eff = (d) => db.effectiveStatus(d);
  const left = (p) => Math.max(0, p.stock - p.sold);
  const heroImgs = (d) => (d.hero && d.hero.length) ? d.hero.map(imgSrc) : d.products.map(p => imgSrc((p.images[p.colors[0]] || [])[0]));
  const dropLabel = (d) => 'Drop ' + String(d.number).padStart(2, '0');
  const artTag = (d) => d && state.art[d.id] ? '<img class="hero-art" src="' + esc(state.art[d.id]) + '" alt="" aria-hidden="true">' : '';

  /* Shared stock: stock.json in the repo is the single source of truth for every visitor.
     Edit it on GitHub after a WhatsApp order is paid and every buyer sees the new number. */
  let stockCache = null, stockAt = 0;
  /* Supabase (automatic stock): set url + anonKey in js/config.js. The anon key is public by design;
     the database only lets visitors read stock and call reserve_stock(), never edit it directly. */
  const sb = {
    on: !!(cfg.supabase && cfg.supabase.url && cfg.supabase.anonKey),
    headers: () => ({ apikey: cfg.supabase.anonKey, Authorization: 'Bearer ' + cfg.supabase.anonKey, 'Content-Type': 'application/json' }),
    async reserve(type, qty) {
      const r = await fetch(cfg.supabase.url + '/rest/v1/rpc/reserve_stock', { method: 'POST', headers: sb.headers(), body: JSON.stringify({ p_type: type, p_qty: qty }) });
      if (!r.ok) throw new Error('Couldn\'t reach the stock counter. Check your connection and try again.');
      return r.json(); // { ok, left }
    }
  };
  async function sharedStock() {
    if (stockCache && Date.now() - stockAt < 60000) return stockCache;
    try {
      if (sb.on) {
        const r = await fetch(cfg.supabase.url + '/rest/v1/stock?select=type,total,sold', { headers: sb.headers(), cache: 'no-store' });
        if (r.ok) { stockCache = Object.fromEntries((await r.json()).map(x => [x.type, x])); stockAt = Date.now(); return stockCache; }
      }
      const r = await fetch('stock.json?t=' + Date.now(), { cache: 'no-store' }); if (r.ok) { stockCache = await r.json(); stockAt = Date.now(); }
    } catch (e) {}
    return stockCache;
  }

  async function load() {
    state.drops = await db.getDrops();
    const shared = await sharedStock();
    if (shared) state.drops.forEach(d => d.products.forEach(p => { const x = shared[p.type]; if (x) { p.stock = +x.total || 0; p.sold = Math.min(+x.sold || 0, p.stock); } }));
    state.byId = Object.fromEntries(state.drops.map(d => [d.id, d]));
    const live = state.drops.filter(d => eff(d) === 'live');
    const soon = state.drops.filter(d => eff(d) === 'soon').sort((a, b) => new Date(a.dropAt || 0) - new Date(b.dropAt || 0));
    state.hero = live[0] || soon[0] || null;
    state.next = live[0] && soon[0] ? soon[0] : null;
    const h = state.hero;
    if (h && !(h.id in state.art)) {
      let src = h.heroArt || '';
      if (!src) { try { const aw = await db.getArtwork(h.id); if (aw && aw.blob) src = URL.createObjectURL(aw.blob); } catch (e) {} }
      state.art[h.id] = src;
    }
    const theme = (h && h.theme) || null;
    EB.theme.apply(theme);
    try { if (theme) localStorage.setItem('eb:theme', JSON.stringify(theme)); else localStorage.removeItem('eb:theme'); } catch (e) {}
  }

  /* ---------------- ticker ---------------- */
  function renderTicker() {
    const msg = ['New drop every week', 'Strictly limited runs', 'Never restocked', 'Free shipping over ' + money(cfg.freeShippingOver), 'Eksé bruh'];
    const row = msg.map(m => '<span>' + esc(m) + '</span><span>✦</span>').join('');
    $('#ticker').innerHTML = row + row + row + row;
  }

  /* ---------------- hero ---------------- */
  function renderHero() {
    const el = $('#hero'), d = state.hero;
    if (!d) {
      el.innerHTML = '<div><div class="hero-kicker"><span class="badge outline">Between drops</span></div><h1>Next drop<br>loading.</h1><p class="story">Nothing is live right now. A new design lands every week. Browse the archive while you wait.</p><a class="btn" href="#archive">See the archive</a></div><div class="hero-media"><div class="main"><img src="assets/logo-roundel-white.png" alt="" style="object-fit:contain;background:#000;padding:12%"></div></div>';
      return;
    }
    const status = eff(d), t = db.totals(d), imgs = heroImgs(d);
    const pct = t.total ? (t.left / t.total * 100) : 0;
    const sold = t.left === 0;
    let status_html;
    if (status === 'soon') {
      const c = d.dropAt ? countdown(d.dropAt) : null;
      status_html = '<div class="hero-kicker"><span class="badge red">Coming soon</span><span>' + dropLabel(d) + '</span></div>';
      status_html += c ? '<div class="cd" id="cd"><div><b data-u="d">' + c.d + '</b><span>Days</span></div><div><b data-u="h">' + c.h + '</b><span>Hrs</span></div><div><b data-u="m">' + c.m + '</b><span>Min</span></div><div><b data-u="s">' + c.s + '</b><span>Sec</span></div></div>' : '';
    } else {
      status_html = '<div class="hero-kicker">' + (sold ? '<span class="badge red">Sold out</span>' : '<i class="live-dot"></i><span>Live now</span>') + '<span style="color:var(--muted)">· ' + dropLabel(d) + '</span></div>';
    }
    const meter = status === 'soon'
      ? '<div class="meter"><div class="meter-top"><span>Limited run</span><span class="big">' + t.total + ' pieces</span></div><div class="bar"><i style="width:100%"></i></div></div>'
      : '<div class="meter"><div class="meter-top"><span>' + (sold ? 'Gone' : t.left <= t.total * .25 ? 'Almost gone' : 'Remaining') + '</span><span class="big">' + (sold ? 'Sold out' : 'Only ' + t.left + ' of ' + t.total + ' remaining') + '</span></div><div class="bar"><i style="width:' + pct + '%"></i></div></div>';
    const blur = status === 'soon' ? ' style="filter:blur(16px) grayscale(.5) brightness(.75)"' : '';
    el.innerHTML = artTag(d) +
      '<div>' + status_html + '<h1>' + esc(d.title) + '</h1>' + (d.story ? '<p class="story">' + esc(d.story) + '</p>' : '') + (cfg.displayNote ? '<p class="hero-note">' + esc(cfg.displayNote) + '</p>' : '') + meter +
      '<a class="btn red" href="#shop">' + (status === 'soon' ? 'Preview the drop' : sold ? 'See what sold out' : 'Shop the drop') + '</a></div>' +
      '<div class="hero-media"><div class="main"><img src="' + imgs[0] + '" alt="' + esc(d.title) + '"' + blur + '>' +
      (sold && status === 'live' ? '<div class="soldout-stamp"><span class="stamp">Sold out</span></div>' : '') + '</div>' +
      imgs.slice(1, 3).map(s => '<img src="' + s + '" alt=""' + blur + '>').join('') + '</div>';
    renderNext();
  }
  function renderNext() {
    const old = $('#nextBanner'); if (old) old.remove();
    const n = state.next; if (!n || !n.dropAt) return;
    const c = countdown(n.dropAt);
    const div = document.createElement('div');
    div.id = 'nextBanner'; div.className = 'ticker'; div.style.background = '#111'; div.style.color = '#fff'; div.style.textAlign = 'center'; div.style.padding = '12px var(--gutter)';
    div.innerHTML = 'Next drop · ' + esc(n.title) + ' · in <b data-nextcd style="color:var(--red)">' + c.d + 'd ' + c.h + 'h ' + c.m + 'm</b>';
    $('#hero').after(div);
  }

  /* ---------------- grid ---------------- */
  function renderGrid() {
    const d = state.hero, grid = $('#productGrid');
    if (!d) { $('#shopTitle').textContent = 'The Drop'; $('#shopSub').textContent = ''; grid.innerHTML = '<div class="empty">No live drop. Check back soon.</div>'; return; }
    const status = eff(d);
    $('#shopTitle').textContent = status === 'soon' ? 'Drops soon' : 'This week';
    $('#shopSub').textContent = status === 'soon' ? 'A first look. Everything unlocks when the timer hits zero.' : 'Strictly limited. When it\'s gone, it\'s gone.';
    grid.innerHTML = d.products.map(p => {
      const l = left(p), soldOut = l === 0, locked = status === 'soon';
      const imgs = p.images[p.colors[0]] || [];
      const a = imgSrc(imgs[0]), b = imgs[1] ? imgSrc(imgs[1]) : '';
      const cls = 'card' + (soldOut && !locked ? ' sold' : '') + (locked ? ' locked' : '');
      const sub = locked ? p.stock + ' pieces' : soldOut ? 'Sold out' : (l <= 5 ? '<span class="low">Only ' + l + ' left</span>' : l + ' of ' + p.stock + ' left');
      return '<button class="' + cls + '" data-type="' + p.type + '"' + (locked ? ' disabled style="cursor:default"' : '') + ' aria-label="' + esc(p.name) + ', ' + money(p.price) + '">' +
        '<div class="ph"><img src="' + a + '" alt="' + esc(p.name) + '" loading="lazy">' + (b && !locked ? '<img class="alt" src="' + b + '" alt="" loading="lazy">' : '') +
        '<div class="badges">' + (soldOut && !locked ? '<span class="badge red">Sold out</span>' : '') + (p.colors.length > 1 ? '<span class="badge outline" style="background:rgba(0,0,0,.6);color:#fff">' + p.colors.length + ' colours</span>' : '') + '</div>' +
        (locked ? '<div class="lock">Locked</div>' : '') + '</div>' +
        '<div class="meta"><span class="nm">' + esc(p.name) + '</span><span class="pr">' + money(p.price) + '</span></div>' +
        '<div class="sub">' + sub + '</div></button>';
    }).join('');
  }

  /* ---------------- archive ---------------- */
  function renderArchive() {
    const list = state.drops.filter(d => eff(d) === 'archived');
    const g = $('#archiveGrid');
    if (!list.length) { g.innerHTML = '<div class="empty">The archive is empty. Past drops land here once they sell out.</div>'; return; }
    g.innerHTML = list.map(d => {
      const p = d.products[0], im = imgSrc((p.images[p.colors[0]] || [])[0]);
      return '<button class="card" data-drop="' + d.id + '"><div class="ph"><img src="' + im + '" alt="' + esc(d.title) + '" loading="lazy"><div class="badges"><span class="badge red">Sold out</span></div></div><h3>' + esc(d.title) + '</h3><div class="sub">' + dropLabel(d) + ' · ' + db.totals(d).total + ' pieces</div></button>';
    }).join('');
  }

  /* ---------------- overlays ---------------- */
  function openOverlay(el, opener) {
    state.opener = opener || document.activeElement;
    el.classList.add('show'); el.setAttribute('aria-hidden', 'false');
    $('#scrim').classList.add('show'); document.body.style.overflow = 'hidden';
    const f = el.querySelector('button, input'); if (f) setTimeout(() => f.focus(), 30);
  }
  function closeAll() {
    ['#modal', '#lookbook', '#drawer'].forEach(s => { const e = $(s); e.classList.remove('show'); e.setAttribute('aria-hidden', 'true'); });
    $('#scrim').classList.remove('show'); document.body.style.overflow = '';
    state.modal = null;
    if (state.opener && state.opener.focus) state.opener.focus();
  }

  /* ---------------- product modal ---------------- */
  function openProduct(type, opener) {
    const d = state.hero; if (!d || eff(d) !== 'live') return;
    const p = d.products.find(x => x.type === type); if (!p) return;
    state.modal = { dropId: d.id, type, color: p.colors[0], view: 0, size: null, qty: 1 };
    renderModal();
    openOverlay($('#modal'), opener);
  }
  const curProduct = () => { const m = state.modal; const d = m && state.byId[m.dropId]; return d ? { d, p: d.products.find(x => x.type === m.type) } : {}; };

  function viewLabels(p, color) {
    if (p.views && p.views[color]) return p.views[color];
    if (p.type === 'sticker') return ['Sticker'];
    return p.printSide === 'back' ? ['Back print', 'Front'] : ['Front print', 'Back'];
  }
  function renderModal() {
    const m = state.modal; const { d, p } = curProduct(); if (!p) return;
    const imgs = p.images[m.color] || [];
    m.view = Math.min(m.view, imgs.length - 1);
    $('#zoomImg').src = imgSrc(imgs[m.view]); $('#zoomImg').alt = p.name + ' ' + (viewLabels(p, m.color)[m.view] || '');
    $('#zoom').classList.remove('on');
    const labels = viewLabels(p, m.color);
    $('#thumbs').innerHTML = imgs.length > 1 ? imgs.map((b, i) => '<button data-view="' + i + '" aria-label="' + esc(labels[i] || 'View ' + (i + 1)) + '" aria-current="' + (i === m.view) + '"><img src="' + imgSrc(b) + '" alt=""></button>').join('') : '';
    const swatchCss = { black: '#111', white: '#f2f2f0', teal: '#3e9e9b' };
    const needsSize = p.type !== 'sticker';
    $('#pinfo').innerHTML =
      '<div><div class="drop-label">' + dropLabel(d) + ' · ' + esc(d.title) + '</div><h2 id="mTitle" style="margin-top:12px">' + esc(p.name) + '</h2></div>' +
      '<div class="price">' + money(p.price) + '</div>' +
      '<div class="stock-line" id="stockLine"></div>' +
      (p.colors.length > 1 ? '<div><div class="opt-label"><span>Colour</span><em>' + m.color + '</em></div><div class="swatches">' + p.colors.map(c => '<button class="swatch" data-color="' + c + '" aria-pressed="' + (c === m.color) + '" aria-label="' + c + '" style="background:' + (swatchCss[c] || '#888') + '"></button>').join('') + '</div></div>' : '') +
      (needsSize ? '<div><div class="opt-label"><span>Size</span><em>Oversized fit</em></div><div class="sizes" id="sizes">' + cfg.sizes.map(s => '<button class="size" data-size="' + s + '" aria-pressed="' + (m.size === s) + '">' + s + '</button>').join('') + '</div></div>' : '') +
      '<div><div class="opt-label"><span>Quantity</span><em>Max ' + cfg.maxPerItemPerOrder + ' per customer</em></div><div class="qty"><button data-q="-1" aria-label="Fewer">−</button><span id="qv">' + m.qty + '</span><button data-q="1" aria-label="More">+</button></div></div>' +
      '<button class="btn red block" id="addBtn">Add to cart</button><div class="form-error" id="addErr" role="alert"></div>' +
      (cfg.displayNote ? '<p class="display-note">' + esc(cfg.displayNote) + '</p>' : '') + '<div class="fine"><p><b style="color:var(--fg)">Limited run of ' + p.stock + '.</b> Never restocked.</p><p>' + (needsSize ? 'Heavyweight cotton, boxy oversized cut. Size down for a regular fit.' : 'Premium vinyl, die-cut with a white border. Waterproof and scratch resistant.') + '</p><p>Ships in 3–5 working days across South Africa.</p></div>';
    updateStock();
  }
  function updateStock() {
    const { p } = curProduct(); if (!p || !$('#stockLine')) return;
    const l = left(p), el = $('#stockLine'), btn = $('#addBtn');
    el.innerHTML = l === 0 ? '<span class="badge red">Sold out</span>' : (l <= 5 ? 'Almost gone: <b>Only ' + l + ' of ' + p.stock + ' remaining</b>' : 'Only <b>' + l + ' of ' + p.stock + '</b> remaining');
    btn.disabled = l === 0; btn.textContent = l === 0 ? 'Sold out' : 'Add to cart';
  }

  async function addToCart() {
    const m = state.modal; const { d, p } = curProduct(); const err = $('#addErr'); err.textContent = '';
    if (p.type !== 'sticker' && !m.size) {
      err.textContent = 'Pick a size first.'; $$('.size').forEach(b => { b.classList.remove('err'); void b.offsetWidth; b.classList.add('err'); }); return;
    }
    const fresh = await db.getDrop(d.id); const fp = fresh && fresh.products.find(x => x.type === p.type);
    if (!fp || eff(fresh) !== 'live') { err.textContent = 'This drop is no longer available.'; return; }
    const res = cart.add({ dropId: d.id, type: p.type, name: p.name, color: m.color, size: p.type === 'sticker' ? null : m.size, qty: m.qty, price: p.price }, left(fp));
    if (!res.ok) { err.textContent = res.msg; return; }
    closeAll(); openCart(); toast('Added to cart');
  }

  /* zoom */
  function bindZoom() {
    const z = $('#zoom'), img = $('#zoomImg');
    const move = (e) => { const r = z.getBoundingClientRect(); img.style.transformOrigin = ((e.clientX - r.left) / r.width * 100) + '% ' + ((e.clientY - r.top) / r.height * 100) + '%'; };
    z.addEventListener('click', (e) => { z.classList.toggle('on'); z.style.touchAction = z.classList.contains('on') ? 'none' : ''; move(e); });
    z.addEventListener('pointermove', (e) => { if (z.classList.contains('on')) move(e); });
    z.addEventListener('pointerleave', () => { if (z.classList.contains('on') && !('ontouchstart' in window)) { z.classList.remove('on'); } });
  }

  /* ---------------- lookbook ---------------- */
  function openLookbook(id, opener) {
    const d = state.byId[id]; if (!d) return;
    const all = [];
    d.products.forEach(p => p.colors.forEach(c => (p.images[c] || []).forEach(b => all.push({ src: imgSrc(b), alt: p.name + ' ' + (c === 'none' ? '' : c) }))));
    $('#lookBody').innerHTML = '<div class="lookbook-head"><span class="badge red">Sold out</span> <span class="drop-label" style="margin-left:10px;color:var(--muted);letter-spacing:.14em;text-transform:uppercase;font-size:12px;font-weight:700">' + dropLabel(d) + ' · Archive</span><h2>' + esc(d.title) + '</h2><p style="color:var(--soft);max-width:620px;margin:0;white-space:pre-line">' + esc(d.story || '') + '</p></div><div class="lookbook-grid">' + all.map(i => '<img src="' + i.src + '" alt="' + esc(i.alt) + '" loading="lazy">').join('') + '</div>';
    openOverlay($('#lookbook'), opener);
  }

  /* ---------------- cart drawer ---------------- */
  function resolve(it) { const d = state.byId[it.dropId]; const p = d && d.products.find(x => x.type === it.type); return { d, p }; }
  const shippingFor = (sub) => sub === 0 ? 0 : (cfg.freeShippingOver && sub >= cfg.freeShippingOver ? 0 : cfg.shippingFlat);

  function openCart() { state.view = 'cart'; renderCart(); openOverlay($('#drawer'), $('#cartBtn')); }

  function renderCart() {
    const title = $('#drawerTitle'), body = $('#drawerBody'), foot = $('#drawerFoot');
    const items = cart.items;
    $('#cartCount').textContent = cart.count(); $('#cartCount').classList.toggle('has', cart.count() > 0);
    if (state.view === 'done') return;
    if (state.view === 'checkout' && items.length) return renderCheckout();
    state.view = 'cart'; title.textContent = 'Cart';
    if (!items.length) { body.innerHTML = '<div class="cart-empty"><p style="font-size:18px;color:var(--fg);font-weight:800;text-transform:uppercase;letter-spacing:-.02em">Your cart is empty</p><p>Weekly drops sell out fast.</p></div>'; foot.innerHTML = '<a class="btn block" href="#shop" id="contShop">Shop the drop</a>'; return; }
    let sub = 0, problem = false;
    body.innerHTML = items.map((it, i) => {
      const { p } = resolve(it); const l = p ? left(p) : 0;
      sub += it.price * it.qty;
      const bad = !p || l < it.qty; if (bad) problem = true;
      const img = p ? imgSrc((p.images[it.color] || [])[0]) : '';
      return '<div class="ci"><img src="' + img + '" alt=""><div><h4>' + esc(it.name) + '</h4><div class="opts">' + (it.color && it.color !== 'none' ? it.color : '') + (it.size ? ' · ' + it.size : '') + '</div>' +
        '<div class="row"><div class="qty"><button data-ci="' + i + '" data-d="-1" aria-label="Fewer">−</button><span>' + it.qty + '</span><button data-ci="' + i + '" data-d="1" aria-label="More">+</button></div><b>' + money(it.price * it.qty) + '</b></div>' +
        (bad ? '<div class="warn">' + (l === 0 ? 'Sold out. Remove to continue.' : 'Only ' + l + ' left. Lower the quantity.') + '</div>' : '') +
        '<button class="rm" data-rm="' + i + '">Remove</button></div></div>';
    }).join('');
    const ship = shippingFor(sub);
    foot.innerHTML = '<div class="line"><span>Subtotal</span><span>' + money(sub) + '</span></div><div class="line"><span>Shipping</span><span>' + (ship ? money(ship) : 'Free') + '</span></div><div class="line total"><span>Total</span><span>' + money(sub + ship) + '</span></div><button class="btn red block" id="toCheckout"' + (problem ? ' disabled' : '') + '>Checkout</button>';
  }

  function renderCheckout() {
    const items = cart.items; let sub = items.reduce((s, i) => s + i.price * i.qty, 0); const ship = shippingFor(sub);
    $('#drawerTitle').textContent = 'Checkout';
    $('#drawerBody').innerHTML =
      '<form id="coForm" novalidate style="padding-top:16px">' +
      '<p class="sim-note">Orders are finished on WhatsApp. Tap the button below and your order opens in a chat with ekse bru, already typed out. Hit send and we\'ll sort payment and delivery with you.</p>' +
      '<label class="field"><span>Your name</span><input class="input" name="name" autocomplete="name" required></label>' +
      '<button type="button" class="btn ghost block sm" id="locBtn" style="margin-bottom:14px">📍 Use my current location</button>' +
      '<div class="field addr-wrap"><span>Street address</span><input class="input" name="street" id="streetIn" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="addrList" placeholder="Start typing, e.g. 12 Vilakazi St"><ul class="addr-list" id="addrList" role="listbox" hidden></ul></div>' +
      '<div class="row2"><label class="field"><span>Suburb / city</span><input class="input" name="area" autocomplete="address-level2" placeholder="e.g. Orlando West, Soweto"></label><label class="field"><span>Postal code</span><input class="input" name="zip" inputmode="numeric" autocomplete="postal-code"></label></div>' +
      '<input type="hidden" name="pin">' +
      '<div class="form-error" id="coErr" role="alert"></div></form>';
    $('#drawerFoot').innerHTML = '<div class="line"><span>Subtotal</span><span>' + money(sub) + '</span></div><div class="line"><span>Shipping</span><span>' + (ship ? money(ship) : 'Free') + '</span></div><div class="line total"><span>Total</span><span>' + money(sub + ship) + '</span></div><button class="btn red block" id="payBtn">Order on WhatsApp</button><button class="btn ghost block sm" id="backCart">← Back to cart</button>';
  }

  async function useLocation() {
    const btn = $('#locBtn'), form = $('#coForm'), err = $('#coErr'); err.textContent = '';
    if (!navigator.geolocation) { err.textContent = 'Your browser can\'t share location. Type your address instead.'; return; }
    btn.disabled = true; btn.textContent = 'Finding you…';
    try {
      const pos = await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { enableHighAccuracy: true, timeout: 15000 }));
      const { latitude: lat, longitude: lon } = pos.coords;
      form.elements.pin.value = 'https://maps.google.com/?q=' + lat.toFixed(6) + ',' + lon.toFixed(6);
      try {
        const r = await fetch('https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=' + lat + '&lon=' + lon, { headers: { 'Accept-Language': 'en' } });
        const a = (await r.json()).address || {};
        const street = [a.house_number, a.road].filter(Boolean).join(' ');
        const area = [a.suburb || a.neighbourhood || a.quarter, a.city || a.town || a.village || a.municipality].filter(Boolean).join(', ');
        if (street) form.elements.street.value = street;
        if (area) form.elements.area.value = area;
        if (a.postcode) form.elements.zip.value = a.postcode;
      } catch (e) { /* the map pin still goes in the message */ }
      btn.textContent = '📍 Location added. Check it\'s right';
    } catch (e) {
      err.textContent = e && e.code === 1 ? 'Location blocked. Allow it in your browser, or type your address.' : 'Couldn\'t get your location. Type your address instead.';
      btn.textContent = '📍 Use my current location';
    } finally { btn.disabled = false; }
  }

  /* Address suggestions while typing (Photon / OpenStreetMap, free, no key), limited to South Africa */
  const addr = { timer: 0, ctrl: null, items: [], active: -1 };
  function fmtAddr(pr) {
    const street = [pr.housenumber, pr.street || (pr.type === 'street' ? pr.name : '')].filter(Boolean).join(' ') || pr.name || '';
    const area = [pr.district || pr.locality, pr.city || pr.county].filter((v, i, a) => v && a.indexOf(v) === i).join(', ');
    return { street, area, zip: pr.postcode || '', label: [street, area, pr.postcode].filter(Boolean).join(', ') };
  }
  function closeAddr() { const l = $('#addrList'); if (l) { l.hidden = true; l.innerHTML = ''; } const i = $('#streetIn'); if (i) i.setAttribute('aria-expanded', 'false'); addr.items = []; addr.active = -1; }
  function renderAddr() {
    const l = $('#addrList'); if (!l) return;
    if (!addr.items.length) return closeAddr();
    l.innerHTML = addr.items.map((a, i) => '<li role="option" data-ai="' + i + '"' + (i === addr.active ? ' aria-selected="true"' : '') + '><b>' + esc(a.street || a.area) + '</b><span>' + esc([a.area, a.zip].filter(Boolean).join(', ')) + '</span></li>').join('');
    l.hidden = false; $('#streetIn').setAttribute('aria-expanded', 'true');
  }
  function pickAddr(i) {
    const a = addr.items[i], form = $('#coForm'); if (!a || !form) return;
    form.elements.street.value = a.street; if (a.area) form.elements.area.value = a.area; if (a.zip) form.elements.zip.value = a.zip;
    if (a.lat != null) form.elements.pin.value = 'https://maps.google.com/?q=' + a.lat.toFixed(6) + ',' + a.lon.toFixed(6);
    closeAddr();
  }
  function searchAddr(q) {
    clearTimeout(addr.timer);
    if (q.trim().length < 3) return closeAddr();
    addr.timer = setTimeout(async () => {
      if (addr.ctrl) addr.ctrl.abort(); addr.ctrl = new AbortController();
      try {
        const r = await fetch('https://photon.komoot.io/api/?limit=8&lang=en&bbox=16.3,-35,33,-22&q=' + encodeURIComponent(q), { signal: addr.ctrl.signal });
        const seen = {};
        addr.items = ((await r.json()).features || [])
          .filter(f => (f.properties.countrycode || '').toUpperCase() === 'ZA')
          .map(f => Object.assign(fmtAddr(f.properties), { lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }))
          .filter(a => a.label && !seen[a.label] && (seen[a.label] = 1)).slice(0, 5);
        addr.active = -1; renderAddr();
      } catch (e) { if (e.name !== 'AbortError') closeAddr(); }
    }, 300);
  }

  function waLink(text) { return 'https://wa.me/' + cfg.whatsapp + '?text=' + encodeURIComponent(text); }

  async function pay() {
    const form = $('#coForm'), err = $('#coErr'), btn = $('#payBtn'); err.textContent = '';
    const f = Object.fromEntries(new FormData(form).entries());
    if (!String(f.name || '').trim()) { err.textContent = 'Pop your name in first.'; form.elements.name.focus(); return; }
    const items = cart.items.map(i => ({ ...i }));
    const sub = items.reduce((s, i) => s + i.price * i.qty, 0), ship = shippingFor(sub);
    const lines = items.map(i => '• ' + i.qty + ' x ' + i.name + (i.color && i.color !== 'none' ? ' (' + i.color + ')' : '') + (i.size ? ', size ' + i.size : '') + ' = ' + money(i.price * i.qty));
    const msg = 'Ekse bru! I want to order:\n' + lines.join('\n') +
      '\n\nSubtotal: ' + money(sub) + '\nShipping: ' + (ship ? money(ship) : 'Free') + '\nTotal: ' + money(sub + ship) +
      '\n\nName: ' + f.name.trim() +
      (['street', 'area', 'zip'].some(k => String(f[k] || '').trim()) ? '\nAddress: ' + ['street', 'area', 'zip'].map(k => String(f[k] || '').trim()).filter(Boolean).join(', ') : '') +
      (f.pin ? '\nMap pin: ' + f.pin : '');
    const url = waLink(msg);
    let w = null;
    if (sb.on) {
      // open the tab now (inside the tap) so phones don't block it, then point it at WhatsApp once stock is reserved
      w = window.open('', '_blank'); btn.disabled = true; btn.textContent = 'Reserving yours…';
      const qtyByType = {}; items.forEach(i => qtyByType[i.type] = (qtyByType[i.type] || 0) + i.qty);
      try {
        for (const [type, qty] of Object.entries(qtyByType)) {
          const res = await sb.reserve(type, qty);
          if (!res || !res.ok) {
            if (w) w.close();
            stockAt = 0; await refresh(); state.view = 'cart'; renderCart();
            toast(res && res.left > 0 ? 'Only ' + res.left + ' left. Lower the quantity.' : 'Sorry, that just sold out.', 'error');
            return;
          }
        }
      } catch (e) { if (w) w.close(); err.textContent = e.message; btn.disabled = false; btn.textContent = 'Order on WhatsApp'; return; }
      stockAt = 0;
    }
    if (w) w.location.href = url; else { w = window.open(url, '_blank'); if (!w) location.href = url; }
    cart.clear(); state.view = 'done';
    $('#drawerTitle').textContent = 'Almost yours';
    $('#drawerBody').innerHTML = '<div class="success"><div class="check">✓</div><h3>Send it on WhatsApp</h3><p>Your order is typed out in WhatsApp. Hit send and we\'ll reply with payment and delivery details.</p><p style="color:var(--muted);font-size:13px">WhatsApp didn\'t open? <a href="' + esc(url) + '" target="_blank" rel="noopener">Tap here</a>.</p></div>';
    $('#drawerFoot').innerHTML = '<button class="btn block" id="doneBtn">Keep browsing</button>';
    $('#cartCount').textContent = 0; $('#cartCount').classList.remove('has');
    refresh();
  }

  /* ---------------- events ---------------- */
  function bind() {
    $('#cartBtn').addEventListener('click', openCart);
    $('#scrim').addEventListener('click', closeAll);
    ['#modalX', '#lookX', '#drawerX'].forEach(s => $(s).addEventListener('click', closeAll));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAll(); });

    $('#productGrid').addEventListener('click', (e) => { const c = e.target.closest('.card'); if (c && !c.disabled) openProduct(c.dataset.type, c); });
    $('#archiveGrid').addEventListener('click', (e) => { const c = e.target.closest('.card'); if (c) openLookbook(c.dataset.drop, c); });

    $('#thumbs').addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (!b) return; state.modal.view = +b.dataset.view; renderModal(); });
    $('#pinfo').addEventListener('click', (e) => {
      const m = state.modal; if (!m) return;
      const c = e.target.closest('[data-color]'), s = e.target.closest('[data-size]'), q = e.target.closest('[data-q]');
      if (c) { m.color = c.dataset.color; m.view = 0; renderModal(); }
      else if (s) { m.size = s.dataset.size; renderModal(); }
      else if (q) { const { p } = curProduct(); m.qty = Math.max(1, Math.min(m.qty + +q.dataset.q, cfg.maxPerItemPerOrder, left(p) || 1)); $('#qv').textContent = m.qty; }
      else if (e.target.id === 'addBtn') addToCart();
    });

    $('#drawerBody').addEventListener('click', (e) => {
      const ci = e.target.closest('[data-ci]'), rm = e.target.closest('[data-rm]');
      if (ci) { const i = +ci.dataset.ci, it = cart.items[i], { p } = resolve(it); cart.setQty(i, it.qty + +ci.dataset.d, p ? left(p) : 0); }
      if (rm) cart.remove(+rm.dataset.rm);
    });
    $('#drawerFoot').addEventListener('click', (e) => {
      const id = e.target.id;
      if (id === 'toCheckout') { state.view = 'checkout'; renderCart(); }
      else if (id === 'backCart') { state.view = 'cart'; renderCart(); }
      else if (id === 'payBtn') pay();
      else if (id === 'doneBtn' || id === 'contShop') { state.view = 'cart'; closeAll(); renderCart(); }
    });
    $('#drawerBody').addEventListener('click', (e) => {
      if (e.target.id === 'locBtn') useLocation();
      const li = e.target.closest('[data-ai]'); if (li) pickAddr(+li.dataset.ai);
      else if (!e.target.closest('.addr-wrap')) closeAddr();
    });
    $('#drawerBody').addEventListener('input', (e) => { if (e.target.id === 'streetIn') { $('#coForm').elements.pin.value = ''; searchAddr(e.target.value); } });
    $('#drawerBody').addEventListener('keydown', (e) => {
      if (e.target.id !== 'streetIn' || !addr.items.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); addr.active = (addr.active + (e.key === 'ArrowDown' ? 1 : -1) + addr.items.length) % addr.items.length; renderAddr(); }
      else if (e.key === 'Enter' && addr.active >= 0) { e.preventDefault(); pickAddr(addr.active); }
      else if (e.key === 'Escape') { e.stopPropagation(); closeAddr(); }
    });
    $('#drawerBody').addEventListener('submit', (e) => { e.preventDefault(); pay(); });
    cart.subscribe(renderCart);
    bindZoom();
  }

  /* ---------------- tick + refresh ---------------- */
  function tick() {
    const d = state.hero;
    if (d && d.dropAt && state.hero && db.effectiveStatus(d) === 'soon') {
      const c = countdown(d.dropAt);
      $$('#cd [data-u]').forEach(b => b.textContent = c[b.dataset.u]);
    } else if (d && d.status === 'soon' && d.dropAt && db.effectiveStatus(d) === 'live' && $('#cd')) { refresh(); }
    const n = state.next; if (n && n.dropAt) { const c = countdown(n.dropAt), el = $('[data-nextcd]'); if (el) el.textContent = c.d + 'd ' + c.h + 'h ' + c.m + 'm'; if (new Date(n.dropAt) <= Date.now()) refresh(); }
  }

  let refreshing = false;
  async function refresh() {
    if (refreshing) return; refreshing = true;
    try {
      await load(); renderHero(); renderGrid(); renderArchive();
      if (state.view !== 'checkout') renderCart(); else $('#cartCount').textContent = cart.count();
      if (state.modal) { const { p } = curProduct(); if (!p || eff(state.byId[state.modal.dropId]) !== 'live') closeAll(); else updateStock(); }
    } finally { refreshing = false; }
  }

  async function init() {
    $('#yr').textContent = new Date().getFullYear();
    renderTicker(); bind();
    const grid = $('#productGrid'); grid.innerHTML = '<div class="empty">Loading the drop…</div>';
    try {
      await EB.compositor.ready;
      await EB.seed.ensure();
    } catch (e) { console.error('Seed failed', e); }
    await refresh();
    setInterval(tick, 1000);
    db.subscribe(refresh);
  }
  init().catch(e => { console.error(e); $('#productGrid').innerHTML = '<div class="empty">Couldn\'t load the store. Serve this folder over http://localhost (see README) and reload.</div>'; });
})();
