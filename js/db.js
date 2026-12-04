/* ============================================================
   ekse bru — data layer (IndexedDB)

   Every call is async and returns plain objects, so swapping this
   file for Supabase/Firebase later only means re-implementing the
   same methods. The storefront + admin never touch IndexedDB directly.

   Data shapes
   -----------
   drop = {
     id, title, story, status: 'live'|'soon'|'archived', dropAt (ISO|null),
     number, createdAt, updatedAt,
     products: [{
       type: 'tee'|'hoodie'|'sticker', name, price, stock, sold,
       colors: ['black','white'] | ['none'],
       images: { black: [blobFront, blobBack], white: [...], none: [blob] }
     }]
   }
   order = { id, createdAt, customer, items[], subtotal, shipping, total, status, payment }
   ============================================================ */
window.EB = window.EB || {};

EB.db = (function () {
  const DB_NAME = 'ekse-bru';
  const VERSION = 1;
  let dbp = null;
  const channel = ('BroadcastChannel' in window) ? new BroadcastChannel('ekse-bru') : null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('drops'))    db.createObjectStore('drops',    { keyPath: 'id' });
        if (!db.objectStoreNames.contains('artworks')) db.createObjectStore('artworks', { keyPath: 'dropId' });
        if (!db.objectStoreNames.contains('orders'))   db.createObjectStore('orders',   { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbp;
  }

  function wrap(req) {
    return new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
  }
  function done(tx) {
    return new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('Transaction aborted')); });
  }
  const uid = (p) => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  function notify(kind) { if (channel) channel.postMessage({ kind }); try { localStorage.setItem('eb:tick', String(Date.now())); } catch (e) {} }

  /* ---------------- Drops ---------------- */
  async function getDrops() {
    const db = await open();
    const all = await wrap(db.transaction('drops').objectStore('drops').getAll());
    return all.sort((a, b) => (b.number || 0) - (a.number || 0));
  }
  async function getDrop(id) {
    const db = await open();
    return wrap(db.transaction('drops').objectStore('drops').get(id));
  }
  async function saveDrop(drop, artwork) {
    const db = await open();
    const tx = db.transaction(['drops', 'artworks'], 'readwrite');
    const existing = drop.id ? await wrap(tx.objectStore('drops').get(drop.id)) : null;
    if (!drop.id) {
      drop.id = uid('drop');
      const all = await wrap(tx.objectStore('drops').getAll());
      drop.number = all.reduce((m, d) => Math.max(m, d.number || 0), 0) + 1;
      drop.createdAt = new Date().toISOString();
    }
    drop.updatedAt = new Date().toISOString();
    // never let an edit wipe out sales already recorded
    if (existing) drop.products.forEach(p => {
      const old = existing.products.find(o => o.type === p.type);
      if (old && p.sold == null) p.sold = old.sold || 0;
    });
    drop.products.forEach(p => { if (p.sold == null) p.sold = 0; });
    tx.objectStore('drops').put(drop);
    if (artwork) tx.objectStore('artworks').put({ dropId: drop.id, blob: artwork.blob, placements: artwork.placements });
    await done(tx);
    notify('drops');
    return drop;
  }
  async function patchDrop(id, patch) {
    const d = await getDrop(id);
    if (!d) return null;
    Object.assign(d, patch);
    return saveDrop(d);
  }
  async function deleteDrop(id) {
    const db = await open();
    const tx = db.transaction(['drops', 'artworks'], 'readwrite');
    tx.objectStore('drops').delete(id);
    tx.objectStore('artworks').delete(id);
    await done(tx);
    notify('drops');
  }
  async function getArtwork(dropId) {
    const db = await open();
    return wrap(db.transaction('artworks').objectStore('artworks').get(dropId));
  }

  /* ---------------- Orders ----------------
     placeOrder is the ONLY place stock is decremented. It runs in a single
     readwrite transaction so two tabs can't oversell the last piece.
     On a real backend do this in a Postgres function / Firestore transaction. */
  async function placeOrder({ customer, items, shipping, payment }) {
    const db = await open();
    const tx = db.transaction(['drops', 'orders'], 'readwrite');
    const drops = tx.objectStore('drops');
    const touched = {};
    try {
      for (const it of items) {
        const d = touched[it.dropId] || (touched[it.dropId] = await wrap(drops.get(it.dropId)));
        if (!d) throw new Error('This drop is no longer available.');
        const p = d.products.find(x => x.type === it.type);
        if (!p) throw new Error(it.name + ' is no longer available.');
        const left = p.stock - p.sold;
        if (it.qty > left) {
          throw Object.assign(new Error(left <= 0 ? it.name + ' just sold out.' : 'Only ' + left + ' of ' + it.name + ' left.'),
            { code: 'STOCK', type: it.type, dropId: it.dropId, left });
        }
        p.sold += it.qty;
      }
      Object.values(touched).forEach(d => { d.updatedAt = new Date().toISOString(); drops.put(d); });
      const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);
      const order = {
        id: 'EB-' + Math.random().toString(36).slice(2, 7).toUpperCase() + Date.now().toString(36).slice(-3).toUpperCase(),
        createdAt: new Date().toISOString(),
        customer,
        items: items.map(i => ({ dropId: i.dropId, type: i.type, name: i.name, color: i.color, size: i.size, qty: i.qty, price: i.price })),
        subtotal, shipping, total: subtotal + shipping, status: 'paid', payment
      };
      tx.objectStore('orders').put(order);
      await done(tx);
      notify('stock');
      return order;
    } catch (e) { try { tx.abort(); } catch (_) {} throw e; }
  }
  async function getOrders() {
    const db = await open();
    const all = await wrap(db.transaction('orders').objectStore('orders').getAll());
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async function updateOrder(id, patch) {
    const db = await open();
    const tx = db.transaction('orders', 'readwrite');
    const o = await wrap(tx.objectStore('orders').get(id));
    if (o) { Object.assign(o, patch); tx.objectStore('orders').put(o); }
    await done(tx);
  }

  async function wipe() {
    const db = await open();
    const tx = db.transaction(['drops', 'artworks', 'orders'], 'readwrite');
    ['drops', 'artworks', 'orders'].forEach(s => tx.objectStore(s).clear());
    await done(tx);
    notify('drops');
  }

  /* Live updates: call cb whenever another tab (or this one) changes data. */
  function subscribe(cb) {
    if (channel) channel.onmessage = () => cb();
    window.addEventListener('storage', (e) => { if (e.key === 'eb:tick') cb(); });
    setInterval(cb, 15000); // safety net / future remote polling
  }

  /* Status helper: a 'soon' drop whose time has passed is effectively live. */
  function effectiveStatus(drop) {
    if (!drop) return null;
    if (drop.status === 'soon' && drop.dropAt && new Date(drop.dropAt).getTime() <= Date.now()) return 'live';
    return drop.status;
  }
  function totals(drop) {
    const total = drop.products.reduce((s, p) => s + p.stock, 0);
    const sold = drop.products.reduce((s, p) => s + Math.min(p.sold, p.stock), 0);
    return { total, sold, left: total - sold };
  }

  return { getDrops, getDrop, saveDrop, patchDrop, deleteDrop, getArtwork, placeOrder, getOrders, updateOrder, wipe, subscribe, effectiveStatus, totals };

  /* ============================================================
     REMOTE ADAPTER (Supabase sketch): implement the same methods:
       getDrops    -> supabase.from('drops').select('*, products(*)').order('number', {ascending:false})
       saveDrop    -> upsert drop + products; upload images to Storage bucket 'mockups'
                      and store the public URLs in products.images (instead of Blobs)
       placeOrder  -> supabase.rpc('place_order', {...})  // SQL function that checks
                      and decrements stock atomically (SELECT ... FOR UPDATE)
       subscribe   -> supabase.channel('drops').on('postgres_changes', ...) for live counters
     Images: the storefront accepts either a Blob or a URL string (see EB.ui.imgSrc).
     ============================================================ */
})();
