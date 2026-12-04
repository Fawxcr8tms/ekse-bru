# ekse bru

Weekly limited drops. Live shop on GitHub Pages; checkout goes to WhatsApp (065 892 5413).

- Change the WhatsApp number: `js/config.js` → `whatsapp`.
- Shop page: `index.html` (same as `store.html`).
- Current drop data: `EB.seed` in `js/common.js`.

## Automatic stock (Supabase)
Run `supabase.sql` in Supabase → SQL Editor, then put the Project URL and anon/publishable key in `js/config.js` → `supabase`.
Each tap on "Order on WhatsApp" reserves stock. If someone doesn't pay, lower `sold` in Supabase → Table Editor → stock.

## Updating stock manually (only used when Supabase isn't set up)
Edit `stock.json` on GitHub (pencil icon), bump `"sold"` by the number sold, and commit.
Every visitor sees the new count within about a minute. `"total"` is the full run size.

## Display note
The spelling-mistake note on products lives in `js/config.js` → `displayNote` (set to '' to hide).
