/* ============================================================
   ekse bru — admin (Mockup Studio + Drop Manager)
   ============================================================ */
(function () {
  const { $, $$, esc, money, imgSrc, toast, toLocalInput } = EB.ui;
  const C = EB.compositor, db = EB.db, cfg = EB.config;
  const TYPES = ['tee', 'hoodie', 'sticker'];
  const NAMES = { tee: 'T-shirt', hoodie: 'Hoodie', sticker: 'Sticker' };

  const S = { art: null, artBlob: null, artName: '', placements: {}, product: 'tee', color: 'black', view: 'front', cfgs: {}, editingId: null, existing: null };

  function resetState() {
    TYPES.forEach(t => {
      S.placements[t] = C.defaultPlacement(t);
      const d = cfg.defaults[t];
      S.cfgs[t] = { enabled: true, price: d.price, stock: d.stock, colors: t === 'sticker' ? ['none'] : ['black', 'white'], name: d.name };
    });
    S.art = null; S.artBlob = null; S.artName = ''; S.editingId = null; S.existing = null;
    S.product = 'tee'; S.color = 'black'; S.view = 'front';
    S.theme = Object.assign({}, EB.theme.DEF); S.keepTheme = false;
  }
  resetState();

  /* ---------------- login ---------------- */
  async function sha256(s) {
    const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
  }
  function enter() { $('#login').hidden = true; $('#app').hidden = false; startApp(); }
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const h = await sha256($('#pw').value);
    if (h === cfg.adminPasswordHash) { try { sessionStorage.setItem('eb:admin', '1'); } catch (_) {} enter(); }
    else { $('#loginErr').textContent = 'Wrong password.'; $('#pw').select(); }
  });
  $('#logout').addEventListener('click', () => { try { sessionStorage.removeItem('eb:admin'); } catch (_) {} location.reload(); });
  let authed = false; try { authed = sessionStorage.getItem('eb:admin') === '1'; } catch (_) {}
  if (authed) enter();

  /* ---------------- tabs ---------------- */
  function showTab(name) {
    $$('.tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === name));
    $$('.tab').forEach(t => t.hidden = t.id !== 'tab-' + name);
    if (name === 'drops') renderDrops();
    if (name === 'orders') renderOrders();
    if (name === 'studio') scheduleDraw();
  }
  $('.tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) showTab(b.dataset.tab); });

  /* ---------------- stage ---------------- */
  let raf = 0, stripT = 0;
  function scheduleDraw() { cancelAnimationFrame(raf); raf = requestAnimationFrame(drawStage); clearTimeout(stripT); stripT = setTimeout(drawStrip, 220); }
  const opts = (type, color, side, w) => ({ type, color: color === 'none' ? 'black' : color, side, art: S.art, placement: S.placements[type], width: w });

  function drawStage() {
    const st = $('#stage'), ctx = st.getContext('2d');
    ctx.drawImage(C.render(opts(S.product, S.color, S.view, 800)), 0, 0);
  }
  function stripEntries() {
    const out = [];
    TYPES.forEach(t => {
      const c = S.cfgs[t]; if (!c.enabled) return;
      if (t === 'sticker') { out.push({ t, color: 'none', side: 'front', label: 'Sticker' }); return; }
      const ps = S.placements[t].side, os = ps === 'front' ? 'back' : 'front';
      c.colors.forEach(col => [ps, os].forEach(side => out.push({ t, color: col, side, label: NAMES[t] + ' ' + col + ' ' + side })));
    });
    return out;
  }
  function drawStrip() {
    const host = $('#strip'); host.innerHTML = '';
    stripEntries().forEach(en => {
      const b = document.createElement('button');
      b.title = en.label; b.dataset.t = en.t; b.dataset.c = en.color; b.dataset.s = en.side;
      const cur = en.t === S.product && (en.t === 'sticker' || (en.color === S.color && en.side === S.view));
      b.setAttribute('aria-current', cur);
      b.appendChild(C.render(opts(en.t, en.color, en.side, 180)));
      const sp = document.createElement('span'); sp.textContent = (en.t === 'sticker' ? 'stkr' : en.t) + (en.t === 'sticker' ? '' : ' · ' + en.color[0] + en.side[0]); b.appendChild(sp);
      host.appendChild(b);
    });
    if (!host.children.length) host.innerHTML = '<div class="empty" style="grid-column:1/-1;padding:18px">Enable at least one item.</div>';
  }
  $('#strip').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    S.product = b.dataset.t; if (b.dataset.c !== 'none') S.color = b.dataset.c; S.view = b.dataset.s;
    syncAll(); scheduleDraw();
  });

  /* ---------------- toolbar + controls ---------------- */
  function pressed(group, attr, val) { $$('#' + group + ' button').forEach(b => b.setAttribute('aria-pressed', b.dataset[attr] === val)); }
  function syncToolbar() {
    pressed('segProduct', 'p', S.product); pressed('segColor', 'c', S.color); pressed('segView', 'v', S.view);
    const stk = S.product === 'sticker';
    $('#segColor').hidden = stk; $('#segView').hidden = stk;
  }
  function curPlacement() { const p = S.placements[S.product]; return S.product === 'sticker' ? p : p[p.side]; }
  function syncControls() {
    const p = S.placements[S.product], stk = S.product === 'sticker', t = curPlacement();
    $('#plFor').textContent = NAMES[S.product];
    $('#plSide').hidden = stk; $('#plBorderRow').hidden = !stk;
    if (!stk) pressed('plSide', 's', p.side);
    [['Scale', 'scale', '%'], ['X', 'x', ''], ['Y', 'y', '']].forEach(([id, k, u]) => { $('#pl' + id).value = t[k]; $('#pl' + id + 'V').textContent = t[k] + u; });
    if (stk) { $('#plBorder').value = t.border; $('#plBorderV').textContent = t.border; }
  }
  function syncAll() { syncToolbar(); syncControls(); }

  $('#segProduct').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.product = b.dataset.p; if (S.product !== 'sticker') S.view = S.placements[S.product].side; syncAll(); scheduleDraw(); });
  $('#segColor').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.color = b.dataset.c; syncToolbar(); scheduleDraw(); });
  $('#segView').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.view = b.dataset.v; syncToolbar(); scheduleDraw(); });
  $('#plSide').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; S.placements[S.product].side = b.dataset.s; S.view = b.dataset.s; syncAll(); scheduleDraw(); });
  [['Scale', 'scale', '%'], ['X', 'x', ''], ['Y', 'y', ''], ['Border', 'border', '']].forEach(([id, k, u]) => {
    $('#pl' + id).addEventListener('input', (e) => { const t = curPlacement(); t[k] = +e.target.value; $('#pl' + id + 'V').textContent = t[k] + u; scheduleDraw(); });
  });
  $('#plReset').addEventListener('click', () => { const keepSide = S.placements[S.product].side; S.placements[S.product] = C.defaultPlacement(S.product); if (keepSide) S.placements[S.product].side = keepSide; syncControls(); scheduleDraw(); });

  /* ---------------- artwork ---------------- */
  const dz = $('#dz'), fileIn = $('#file');
  dz.addEventListener('click', () => fileIn.click());
  dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileIn.click(); } });
  ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('over'); }));
  dz.addEventListener('drop', (e) => handleFile(e.dataTransfer.files[0]));
  fileIn.addEventListener('change', () => handleFile(fileIn.files[0]));
  // also allow dropping anywhere on the stage
  const sw = $('#stageWrap');
  sw.addEventListener('dragover', (e) => e.preventDefault());
  sw.addEventListener('drop', (e) => { e.preventDefault(); handleFile(e.dataTransfer.files[0]); });

  async function handleFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) { toast('That isn\'t an image file.', 'error'); return; }
    try { setArt(await C.loadArt(file), file, file.name); }
    catch (e) { toast(e.message, 'error'); }
  }
  function setArt(canvas, blob, name) {
    S.art = canvas; S.artBlob = blob; S.artName = name;
    $('#dzIdle').hidden = true; $('#dzDone').hidden = false; $('#clearArt').hidden = false;
    $('#dzThumb').src = URL.createObjectURL(blob); $('#dzName').textContent = name;
    $('#dzMeta').textContent = canvas.width + ' × ' + canvas.height + ' px';
    // transparency sanity check
    const x = canvas.getContext('2d'); const w = canvas.width - 1, h = canvas.height - 1;
    const solid = [[0, 0], [w, 0], [0, h], [w, h]].every(([a, b]) => x.getImageData(a, b, 1, 1).data[3] === 255);
    const note = $('#artNote'); note.hidden = !solid;
    if (solid) note.textContent = 'This image looks fully opaque (no transparent corners). The whole rectangle will print and the sticker will be square. Use a transparent PNG for best results.';
    scheduleDraw();
    if (!S.keepTheme) { S.theme = EB.theme.extract(canvas); syncTheme(); }
  }
  function clearArt() {
    S.art = null; S.artBlob = null; S.artName = '';
    $('#dzIdle').hidden = false; $('#dzDone').hidden = true; $('#clearArt').hidden = true; $('#artNote').hidden = true; fileIn.value = '';
    scheduleDraw();
  }
  $('#clearArt').addEventListener('click', clearArt);
  $('#demoArt').addEventListener('click', async () => {
    const c = await C.loadArt('assets/logo-hand-red.png');
    setArt(c, await new Promise(r => c.toBlob(r, 'image/png')), 'demo-hand.png');
  });

  /* ---------------- site theme ---------------- */
  function syncTheme() {
    $$('#themeGrid input').forEach(i => { i.value = S.theme[i.dataset.k]; });
    const v = EB.theme.vars(S.theme).v, pv = $('#themePrev');
    pv.style.background = v['--bg']; pv.style.color = v['--fg'];
    const b = pv.querySelector('.tp-btn'); b.style.background = v['--red']; b.style.color = v['--on-accent'];
    const t = pv.querySelector('.tp-tick'); t.style.background = v['--ticker-bg']; t.style.color = v['--ticker-fg'];
    const low = EB.theme.contrast(S.theme.ink, S.theme.bg) < 4.5;
    $('#themeNote').hidden = !low;
    if (low) $('#themeNote').textContent = 'Heads up: the text colour is hard to read on this background. Pick a lighter text or darker background.';
  }
  $('#themeGrid').addEventListener('input', (e) => { const k = e.target.dataset.k; if (!k) return; S.theme[k] = e.target.value; syncTheme(); });
  $('#themePull').addEventListener('click', () => {
    if (!S.art) { toast('Upload artwork first.', 'error'); return; }
    S.theme = EB.theme.extract(S.art); syncTheme(); toast('Colours pulled from the artwork');
  });

  /* ---------------- drop details + items ---------------- */
  function renderItems() {
    $('#items').innerHTML = TYPES.map(t => {
      const c = S.cfgs[t], sold = S.existing ? ((S.existing.products.find(p => p.type === t) || {}).sold || 0) : 0;
      return '<div class="item' + (c.enabled ? '' : ' off') + '" data-t="' + t + '"><div class="item-top"><label class="check"><input type="checkbox" data-f="enabled"' + (c.enabled ? ' checked' : '') + '><b>' + NAMES[t] + '</b></label></div>' +
        '<div class="item-cols"><label class="field"><span>Price (R)</span><input class="input" type="number" min="0" step="1" data-f="price" value="' + c.price + '"></label>' +
        '<label class="field"><span>Stock</span><input class="input" type="number" min="' + sold + '" step="1" data-f="stock" value="' + c.stock + '"></label>' +
        (t === 'sticker' ? '<div></div>' : '<div class="colors"><label class="check"><input type="checkbox" data-col="black"' + (c.colors.includes('black') ? ' checked' : '') + '> Black</label><label class="check"><input type="checkbox" data-col="white"' + (c.colors.includes('white') ? ' checked' : '') + '> White</label></div>') +
        '</div>' + (sold ? '<div class="sold-note">' + sold + ' already sold · stock can\'t go below this</div>' : '') + '</div>';
    }).join('');
  }
  $('#items').addEventListener('input', (e) => {
    const it = e.target.closest('.item'); if (!it) return; const c = S.cfgs[it.dataset.t], f = e.target.dataset.f;
    if (f === 'price' || f === 'stock') c[f] = e.target.value === '' ? 0 : Number(e.target.value);
  });
  $('#items').addEventListener('change', (e) => {
    const it = e.target.closest('.item'); if (!it) return; const t = it.dataset.t, c = S.cfgs[t];
    if (e.target.dataset.f === 'enabled') { c.enabled = e.target.checked; it.classList.toggle('off', !c.enabled); }
    if (e.target.dataset.col) { const col = e.target.dataset.col; c.colors = e.target.checked ? Array.from(new Set(c.colors.concat(col))) : c.colors.filter(x => x !== col); if (!c.colors.length) { c.colors = [col]; e.target.checked = true; toast('Keep at least one colour.'); } }
    scheduleDraw();
  });
  async function refreshArchiveOption() {
    const others = (await db.getDrops()).filter(d => d.id !== S.editingId && db.effectiveStatus(d) === 'live');
    $('#archPrevRow').hidden = !(others.length && $('#dStatus').value === 'live');
  }
  function syncStatus() { $('#dAtRow').hidden = $('#dStatus').value !== 'soon'; refreshArchiveOption(); }
  $('#dStatus').addEventListener('change', syncStatus);

  /* ---------------- publish ---------------- */
  async function publish() {
    const err = $('#pubErr'); err.textContent = '';
    const title = $('#dTitle').value.trim(), status = $('#dStatus').value, at = $('#dAt').value;
    if (!S.art) return err.textContent = 'Upload (or use demo) artwork first.';
    if (!title) { $('#dTitle').focus(); return err.textContent = 'Give the drop a title.'; }
    if (!TYPES.some(t => S.cfgs[t].enabled)) return err.textContent = 'Enable at least one item.';
    if (status === 'soon' && !at) { $('#dAt').focus(); return err.textContent = 'Pick a drop date and time for "Coming soon".'; }
    if (location.protocol === 'file:') return err.textContent = 'Publishing needs http://localhost (see the red bar at the top).';

    const btn = $('#publish'), prog = $('#prog'), bar = $('#progBar');
    btn.disabled = true; btn.textContent = 'Rendering mockups…'; prog.hidden = false; bar.style.width = '4%';
    try {
      const cfgs = TYPES.map(t => Object.assign({ type: t }, S.cfgs[t]));
      const products = await EB.publish.buildProducts(S.art, cfgs, S.placements, (f) => { bar.style.width = Math.round(f * 90 + 5) + '%'; });
      const ex = S.existing;
      if (ex) products.forEach(p => { const o = ex.products.find(x => x.type === p.type); p.sold = o ? o.sold : 0; if (p.stock < p.sold) p.stock = p.sold; });
      const drop = Object.assign({}, ex || {}, {
        id: S.editingId || undefined, title, story: $('#dStory').value.trim(), status,
        dropAt: status === 'soon' ? new Date(at).toISOString() : null, products, theme: Object.assign({}, S.theme), demo: false
      });
      const saved = await db.saveDrop(drop, { blob: S.artBlob, placements: S.placements });
      if (status === 'live' && !$('#archPrevRow').hidden && $('#archPrev').checked) {
        for (const d of await db.getDrops()) if (d.id !== saved.id && db.effectiveStatus(d) === 'live') await db.patchDrop(d.id, { status: 'archived' });
      }
      bar.style.width = '100%';
      toast('Published: ' + title);
      newDrop(); showTab('drops');
    } catch (e) {
      console.error(e); err.textContent = 'Publish failed: ' + (e.message || e);
    } finally { btn.disabled = false; btn.textContent = 'Publish weekly drop'; setTimeout(() => { prog.hidden = true; bar.style.width = '0'; }, 400); }
  }
  $('#publish').addEventListener('click', publish);

  /* ---------------- new / edit ---------------- */
  function fillForm(d) {
    $('#dTitle').value = d ? d.title : ''; $('#dStory').value = d ? (d.story || '') : '';
    $('#dStatus').value = d ? d.status : 'live'; $('#dAt').value = d && d.dropAt ? toLocalInput(d.dropAt) : '';
    $('#editing').hidden = !d; if (d) $('#editingTxt').textContent = 'Editing Drop ' + String(d.number).padStart(2, '0') + ' · ' + d.title + ' (sales are preserved)';
    renderItems(); syncStatus(); syncAll(); syncTheme();
  }
  function newDrop() { resetState(); clearArt(); fillForm(null); drawStrip(); scheduleDraw(); }
  async function editDrop(id) {
    const d = await db.getDrop(id); if (!d) return;
    resetState(); S.editingId = id; S.existing = d;
    S.theme = Object.assign({}, EB.theme.DEF, d.theme || {}); S.keepTheme = !!d.theme;
    TYPES.forEach(t => {
      const p = d.products.find(x => x.type === t);
      S.cfgs[t] = p ? { enabled: true, price: p.price, stock: p.stock, colors: p.colors, name: p.name } : Object.assign({}, S.cfgs[t], { enabled: false });
    });
    const aw = await db.getArtwork(id);
    if (aw) { S.placements = aw.placements; setArt(await C.loadArt(aw.blob), aw.blob, 'artwork (saved)'); }
    else { clearArt(); toast('No saved artwork for this drop. Upload it again to re-render.'); }
    S.keepTheme = false;
    fillForm(d); showTab('studio'); drawStrip();
  }
  $('#cancelEdit').addEventListener('click', newDrop);
  $('#newDrop').addEventListener('click', () => { newDrop(); showTab('studio'); });

  /* ---------------- drops list ---------------- */
  async function renderDrops() {
    const list = await db.getDrops(), host = $('#dropList');
    if (!list.length) { host.innerHTML = '<div class="empty">No drops yet. Build one in the Studio.</div>'; return; }
    host.innerHTML = list.map(d => {
      const p0 = d.products[0], im = imgSrc((p0.images[p0.colors[0]] || [])[0]), t = db.totals(d), st = db.effectiveStatus(d);
      return '<div class="drow" data-id="' + d.id + '"><img src="' + im + '" alt=""><div><h4>Drop ' + String(d.number).padStart(2, '0') + ' · ' + esc(d.title) + (d.demo ? ' <span class="badge outline">demo</span>' : '') + '</h4>' +
        '<div class="stats"><span class="badge ' + (st === 'live' ? 'red' : 'outline') + '">' + (st === 'soon' ? 'Coming soon' : st) + '</span>' +
        d.products.map(p => '<span>' + NAMES[p.type] + ' <b>' + Math.max(0, p.stock - p.sold) + '/' + p.stock + '</b> left · ' + money(p.price) + '</span>').join('') +
        '<span><b>' + t.sold + '</b> sold of ' + t.total + '</span>' + (d.dropAt && st === 'soon' ? '<span>drops ' + new Date(d.dropAt).toLocaleString(cfg.locale, { dateStyle: 'medium', timeStyle: 'short' }) + '</span>' : '') + '</div></div>' +
        '<div class="acts"><select class="input" data-status aria-label="Status"><option value="live"' + (d.status === 'live' ? ' selected' : '') + '>Live</option><option value="soon"' + (d.status === 'soon' ? ' selected' : '') + '>Coming soon</option><option value="archived"' + (d.status === 'archived' ? ' selected' : '') + '>Archived</option></select>' +
        '<button class="btn sm" data-edit>Edit</button><button class="btn sm ghost" data-del>Delete</button></div></div>';
    }).join('');
  }
  $('#dropList').addEventListener('click', async (e) => {
    const row = e.target.closest('.drow'); if (!row) return; const id = row.dataset.id;
    if (e.target.closest('[data-edit]')) editDrop(id);
    if (e.target.closest('[data-del]') && confirm('Delete this drop and its images? Orders are kept.')) { await db.deleteDrop(id); renderDrops(); toast('Drop deleted'); }
  });
  $('#dropList').addEventListener('change', async (e) => {
    if (!e.target.matches('[data-status]')) return; const id = e.target.closest('.drow').dataset.id, v = e.target.value;
    const d = await db.getDrop(id); const patch = { status: v };
    if (v === 'soon' && (!d.dropAt || new Date(d.dropAt) < Date.now())) { patch.dropAt = new Date(Date.now() + 864e5).toISOString(); toast('Set to drop in 24h. Use Edit to pick the exact time.'); }
    else toast('Status updated');
    await db.patchDrop(id, patch); renderDrops();
  });
  $('#wipe').addEventListener('click', async () => {
    if (!confirm('Delete ALL drops, artwork and orders? This cannot be undone.')) return;
    await db.wipe(); renderDrops(); renderOrders(); toast('Everything deleted');
  });

  /* ---------------- orders ---------------- */
  let ordersCache = [];
  async function renderOrders() {
    ordersCache = await db.getOrders(); const host = $('#orderList');
    $('#orderN').textContent = ordersCache.length || '';
    if (!ordersCache.length) { host.innerHTML = '<div class="empty">No orders yet. They\'ll appear here as customers check out.</div>'; return; }
    host.innerHTML = '<div class="scroll-x"><table class="otable"><thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Total</th><th>Status</th></tr></thead><tbody>' + ordersCache.map(o =>
      '<tr data-id="' + o.id + '"><td><b>' + esc(o.id) + '</b><small>' + new Date(o.createdAt).toLocaleString(cfg.locale, { dateStyle: 'medium', timeStyle: 'short' }) + '</small></td>' +
      '<td>' + esc(o.customer.name) + '<small>' + esc(o.customer.email) + ' · ' + esc(o.customer.phone) + '</small><small>' + esc(o.customer.address) + ', ' + esc(o.customer.city) + ' ' + esc(o.customer.zip) + '</small></td>' +
      '<td>' + o.items.map(i => i.qty + '× ' + esc(i.name) + (i.size ? ' (' + i.size + ')' : '') + (i.color && i.color !== 'none' ? ' · ' + i.color : '')).join('<br>') + '</td>' +
      '<td>' + money(o.total) + '<small>incl. ' + (o.shipping ? money(o.shipping) + ' shipping' : 'free shipping') + '</small></td>' +
      '<td><select class="input" data-ost>' + ['paid', 'packed', 'shipped', 'delivered'].map(s => '<option' + (o.status === s ? ' selected' : '') + '>' + s + '</option>').join('') + '</select></td></tr>').join('') + '</tbody></table></div>';
  }
  $('#orderList').addEventListener('change', async (e) => { if (e.target.matches('[data-ost]')) { await db.updateOrder(e.target.closest('tr').dataset.id, { status: e.target.value }); toast('Order updated'); } });
  $('#csv').addEventListener('click', () => {
    const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const rows = [['order', 'date', 'name', 'email', 'phone', 'address', 'city', 'zip', 'items', 'shipping', 'total', 'status']];
    ordersCache.forEach(o => rows.push([o.id, o.createdAt, o.customer.name, o.customer.email, o.customer.phone, o.customer.address, o.customer.city, o.customer.zip, o.items.map(i => i.qty + 'x ' + i.name + (i.size ? ' ' + i.size : '') + ' ' + (i.color || '')).join('; '), o.shipping, o.total, o.status]));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([rows.map(r => r.map(q).join(',')).join('\n')], { type: 'text/csv' })); a.download = 'ekse-bru-orders.csv'; a.click();
  });

  /* ---------------- boot ---------------- */
  async function startApp() {
    if (location.protocol === 'file:') $('#fileWarn').hidden = false;
    await C.ready;
    fillForm(null); drawStrip(); drawStage();
    db.getOrders().then(o => { $('#orderN').textContent = o.length || ''; });
    db.subscribe(() => {
      if (!$('#tab-drops').hidden) renderDrops();
      if (!$('#tab-orders').hidden) renderOrders(); else db.getOrders().then(o => { $('#orderN').textContent = o.length || ''; });
    });
  }
})();
