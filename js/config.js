/* ============================================================
   ekse bru — config
   Everything you'll want to tweak or wire up later lives here.
   ============================================================ */
window.EB = window.EB || {};

EB.config = {
  brand: 'ekse bru',
  currency: 'R',
  locale: 'en-ZA',

  /* ---- Admin gate (PROTOTYPE ONLY) ----
     SHA-256 of the admin password. Default password: ekse2026
     Generate a new hash in any browser console:
       crypto.subtle.digest('SHA-256', new TextEncoder().encode('my-new-pass'))
         .then(b => console.log([...new Uint8Array(b)].map(x => x.toString(16).padStart(2,'0')).join('')))
     This is client-side only: fine for a prototype, NOT real security.
     When you move to Supabase/Firebase, replace with real auth (see db.js). */
  adminPasswordHash: 'b1187a9ef79804e406685ebed022051fa701a8c87213c73b70d938825aa7a442',

  /* ---- WhatsApp checkout: international format, no + or leading 0 ---- */
  whatsapp: '27658925413',

  /* ---- Note shown on every product (set to '' to hide) ---- */
  displayNote: 'Heads up: the shirt in these photos has a spelling mistake. It\'s a display sample only. The shirt you get will have the correct spelling.',

  /* ---- Shop rules ---- */
  maxPerItemPerOrder: 2,        // strict drops: stop one person buying the whole run
  shippingFlat: 99,             // R
  freeShippingOver: 1000,       // R (0 to disable)
  sizes: ['S', 'M', 'L', 'XL'],

  /* ---- Payments (simulated for now) ----
     Set provider to 'payfast' or 'yoco' once you have keys and implement
     the matching function in js/payments.js. Never put secret keys in the
     browser; use a server function / edge function for the signature. */
  payments: {
    provider: 'simulated',
    payfast: { merchantId: '', merchantKey: '', sandbox: true },
    yoco:    { publicKey: '' }
  },

  /* ---- Backend ----
     'indexeddb' = local prototype. See the "REMOTE ADAPTER" block in db.js. */
  backend: 'indexeddb',
  supabase: { url: '', anonKey: '' },

  /* Defaults used by the admin when creating a drop */
  defaults: {
    tee:     { name: 'Oversized Boxy Tee', price: 550, stock: 20 },
    hoodie:  { name: 'Heavyweight Hoodie', price: 950, stock: 15 },
    sticker: { name: 'Die-Cut Sticker',    price: 35,  stock: 50 }
  }
};
