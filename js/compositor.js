/* ============================================================
   ekse bru — mockup compositor
   Draws blank apparel templates procedurally on <canvas> (so there are
   no template files to load), overlays the artwork with placement
   controls, then flattens to JPEG blobs for the storefront.

   All garment geometry lives in a 1000 x 1250 design space.
   render() scales it to whatever pixel width you ask for.

   To use real photo templates later: in drawGarment(), replace the
   procedural fill with ctx.drawImage(templateImg, ...) and keep the
   same print-area numbers in PRINT_AREAS below.
   ============================================================ */
window.EB = window.EB || {};

EB.compositor = (function () {
  const DW = 1000, DH = 1250;

  /* Where the artwork sits at scale 100 / offset 0 (design-space units). */
  const PRINT_AREAS = {
    tee:    { front: { cx: 500, cy: 440, w: 340 }, back: { cx: 500, cy: 470, w: 440 } },
    hoodie: { front: { cx: 500, cy: 520, w: 300 }, back: { cx: 500, cy: 500, w: 440 } }
  };
  const STICKER_BOX = 600;

  const COLORS = {
    black: { base: '#17171a', rib: '#101012', inner: '#08080a', stitch: 'rgba(255,255,255,.13)', cord: '#cfcfcf', dark: true },
    white: { base: '#f2f2f0', rib: '#e4e4e1', inner: '#bdbdba', stitch: 'rgba(0,0,0,.14)', cord: '#a9a9a6', dark: false }
  };

  /* ---------- silhouettes ---------- */
  const TEE_BODY = 'M395 92 L170 165 L35 435 L190 505 L212 470 L196 1150 Q500 1178 804 1150 L788 470 L810 505 L965 435 L830 165 L605 92';
  const TEE_FRONT = new Path2D(TEE_BODY + ' Q500 196 395 92 Z');
  const TEE_BACK  = new Path2D(TEE_BODY + ' Q500 120 395 92 Z');

  const HOOD_BODY = new Path2D(
    'M372 118 L222 168 Q128 205 100 330 L48 880 L150 905 L226 520 L214 1090 L214 1165 Q500 1188 786 1165 L786 1090 L774 520 L850 905 L952 880 L900 330 Q872 205 778 168 L628 118 Z');
  const HOOD_FRONT = new Path2D('M330 150 C360 192 420 218 500 218 C580 218 640 192 670 150 C704 40 580 -8 500 -8 C420 -8 296 40 330 150 Z');
  const HOOD_BACK  = new Path2D('M336 140 L370 156 Q500 182 630 156 L664 140 C702 30 580 -12 500 -12 C420 -12 298 30 336 140 Z');
  const HOOD_OPENING = new Path2D('M392 128 C392 200 448 238 500 238 C552 238 608 200 608 128 C560 98 440 98 392 128 Z');

  // NB: all silhouette paths wind counter-clockwise so union() (nonzero fill) never cancels overlaps
  function union(...paths) { const p = new Path2D(); paths.forEach(x => p.addPath(x)); return p; }
  const HOOD_SIL_FRONT = union(HOOD_BODY, HOOD_FRONT);
  const HOOD_SIL_BACK  = union(HOOD_BODY, HOOD_BACK);

  /* ---------- assets (logos for the back-neck tag) ---------- */
  const assets = {};
  const logosReady = Promise.all(['white', 'black'].map(c => new Promise(res => {
    const im = new Image();
    im.onload = () => { assets['roundel-' + c] = im; res(); };
    im.onerror = () => res();
    im.src = 'assets/logo-roundel-' + c + '.png';
  })));

  /* ---------- photo templates ----------
     Files: assets/templates/{type}-{color}-{side}.png (transparent, trimmed to the garment).
     Print areas are fractions of the trimmed image: cx/cy = centre, w = width at scale 100.
     Missing files fall back to the drawn garments below. */
  const TPL_AREAS = {
    tee:    { front: { cx: .50, cy: .33, w: .40 }, back: { cx: .50, cy: .36, w: .46 } },
    hoodie: { front: { cx: .50, cy: .45, w: .30 }, back: { cx: .50, cy: .45, w: .42 } }
  };
  const TPL_TAG = { tee: { cy: .12, w: .075 }, hoodie: { cy: .30, w: .09 } };
  const tpls = {};
  const tplsReady = Promise.all(['tee', 'hoodie'].flatMap(t => ['black', 'white'].flatMap(c => ['front', 'back'].map(sd => new Promise(res => {
    const im = new Image();
    im.onload = () => { tpls[t + '-' + c + '-' + sd] = prepTemplate(im); res(); };
    im.onerror = () => res();
    im.src = 'assets/templates/' + t + '-' + c + '-' + sd + '.png';
  })))));
  const ready = Promise.all([logosReady, tplsReady]);

  // Turn the template's own shading into an overlay (shadows black, highlights white)
  // so folds and fabric show through the printed artwork, on light AND dark garments.
  function prepTemplate(img) {
    const w = img.naturalWidth, h = img.naturalHeight;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    let d; try { d = x.getImageData(0, 0, w, h); } catch (e) { return { img, w, h, shade: null }; }
    let sum = 0, n = 0;
    for (let i = 0; i < d.data.length; i += 4) if (d.data[i + 3] > 250) { sum += d.data[i] * .3 + d.data[i + 1] * .59 + d.data[i + 2] * .11; n++; }
    const mean = Math.max(8, sum / Math.max(1, n));
    for (let i = 0; i < d.data.length; i += 4) {
      const a = d.data[i + 3]; if (!a) continue;
      const rel = (d.data[i] * .3 + d.data[i + 1] * .59 + d.data[i + 2] * .11) / mean;
      if (rel < 1) { d.data[i] = d.data[i + 1] = d.data[i + 2] = 0; d.data[i + 3] = a * Math.min(.55, (1 - rel) * 1.3); }
      else { d.data[i] = d.data[i + 1] = d.data[i + 2] = 255; d.data[i + 3] = a * Math.min(.35, (rel - 1) * 1.1); }
    }
    const sc = document.createElement('canvas'); sc.width = w; sc.height = h; sc.getContext('2d').putImageData(d, 0, 0);
    return { img, w, h, shade: sc };
  }

  function drawTemplate(ctx, o, k) {
    const t = tpls[o.type + '-' + o.color + '-' + o.side]; if (!t) return false;
    const s = Math.min(900 / t.w, (o.type === 'tee' ? 960 : 1000) / t.h);
    const dw = t.w * s, dh = t.h * s, dx = (DW - dw) / 2, dy = (DH - dh) / 2 + 12;
    withShadow(ctx, k, () => ctx.drawImage(t.img, dx, dy, dw, dh));
    ctx.drawImage(t.img, dx, dy, dw, dh);
    const pl = o.placement, printed = (pl.side === o.side || o.forcePrint) && o.art;
    if (printed) {
      const A = TPL_AREAS[o.type][o.side], p = pl[o.side];
      const W = ctx.canvas.width, H = ctx.canvas.height;
      const L = document.createElement('canvas'); L.width = W; L.height = H;
      const lx = L.getContext('2d'); lx.setTransform(k, 0, 0, k, 0, 0); lx.imageSmoothingQuality = 'high';
      drawArt(lx, o.art, { cx: dx + A.cx * dw, cy: dy + A.cy * dh, w: A.w * dw }, p);
      lx.globalCompositeOperation = 'destination-in'; lx.drawImage(t.img, dx, dy, dw, dh);   // keep ink on the cloth only
      if (t.shade) { lx.globalCompositeOperation = 'source-atop'; lx.drawImage(t.shade, dx, dy, dw, dh); }
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = .97; ctx.drawImage(L, 0, 0); ctx.restore();
    } else if (o.side === 'back') {
      const g = TPL_TAG[o.type]; drawTag(ctx, o, 500, dy + g.cy * dh, g.w * dw);
    }
    return true;
  }

  /* ---------- fabric noise (deterministic) ---------- */
  let noisePattern = null;
  function getNoise(ctx) {
    if (noisePattern) return noisePattern;
    const c = document.createElement('canvas'); c.width = c.height = 160;
    const x = c.getContext('2d'); const d = x.createImageData(160, 160);
    let s = 1337; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < d.data.length; i += 4) {
      const v = rnd() > .5 ? 255 : 0;
      d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = Math.floor(rnd() * 26);
    }
    x.putImageData(d, 0, 0);
    noisePattern = ctx.createPattern(c, 'repeat');
    return noisePattern;
  }

  /* ---------- helpers ---------- */
  function backdrop(ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, DH);
    g.addColorStop(0, '#dcdce0'); g.addColorStop(1, '#bfbfc5');
    ctx.fillStyle = g; ctx.fillRect(0, 0, DW, DH);
    const r = ctx.createRadialGradient(500, 520, 80, 500, 600, 820);
    r.addColorStop(0, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = r; ctx.fillRect(0, 0, DW, DH);
  }

  function fold(ctx, f, dark) {
    // soft elliptical crease: no hard rectangle edges
    ctx.save();
    ctx.translate(f.x, f.y + f.len / 2); ctx.rotate(f.rot || 0);
    ctx.scale(f.w / 2, f.len / 2);
    const a = f.a * (dark ? .6 : 1.1);
    let g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, 'rgba(0,0,0,' + a + ')'); g.addColorStop(.6, 'rgba(0,0,0,' + a * .45 + ')'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(-1, -1, 2, 2);
    ctx.translate(.95, 0); ctx.scale(.6, .92);
    g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    const h = dark ? .07 : .4;
    g.addColorStop(0, 'rgba(255,255,255,' + h + ')'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  function finish(ctx, sil, pal, bounds, folds) {
    const dark = pal.dark, w = bounds.x1 - bounds.x0;
    ctx.save(); ctx.clip(sil);
    // side falloff
    let g = ctx.createLinearGradient(bounds.x0, 0, bounds.x1, 0);
    const e = dark ? .35 : .24;
    g.addColorStop(0, 'rgba(0,0,0,' + e + ')'); g.addColorStop(.14, 'rgba(0,0,0,0)');
    g.addColorStop(.86, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,' + e + ')');
    ctx.fillStyle = g; ctx.fillRect(0, 0, DW, DH);
    // bottom falloff
    g = ctx.createLinearGradient(0, 600, 0, 1200);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,' + (dark ? .30 : .12) + ')');
    ctx.fillStyle = g; ctx.fillRect(0, 0, DW, DH);
    // soft chest highlight
    g = ctx.createRadialGradient(500, 420, 20, 500, 480, 460);
    g.addColorStop(0, 'rgba(255,255,255,' + (dark ? .10 : .30) + ')'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, DW, DH);
    (folds || []).forEach(f => fold(ctx, f, dark));
    // fabric grain
    ctx.fillStyle = getNoise(ctx); ctx.globalAlpha = dark ? .9 : .7; ctx.fillRect(0, 0, DW, DH);
    ctx.restore();
  }

  function drawArt(ctx, art, area, pl, clip) {
    if (!art) return;
    const w = area.w * (pl.scale / 100), h = w * art.height / art.width;
    ctx.save();
    if (clip) ctx.clip(clip);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(art, area.cx + pl.x - w / 2, area.cy + pl.y - h / 2, w, h);
    ctx.restore();
  }

  function stitchLine(ctx, pal, pts, dash) {
    ctx.save(); ctx.strokeStyle = pal.stitch; ctx.lineWidth = 1.6; ctx.setLineDash(dash || [7, 5]);
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke(); ctx.restore();
  }

  function ribFill(ctx, path, pal, vertical) {
    ctx.save(); ctx.clip(path);
    ctx.fillStyle = pal.rib; ctx.fillRect(0, 0, DW, DH);
    ctx.strokeStyle = pal.dark ? 'rgba(255,255,255,.06)' : 'rgba(0,0,0,.07)'; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = -100; i < 1100; i += 9) { ctx.moveTo(i, 0); ctx.lineTo(i, DH); }
    ctx.stroke(); ctx.restore();
  }

  function withShadow(ctx, k, fn) {
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.30)'; ctx.shadowBlur = 42 * k; ctx.shadowOffsetY = 20 * k; fn(); ctx.restore();
  }

  /* ---------- garments ---------- */
  function drawTee(ctx, o, k) {
    if (drawTemplate(ctx, o, k)) return;
    const pal = COLORS[o.color], back = o.side === 'back';
    const body = back ? TEE_BACK : TEE_FRONT;
    ctx.save(); ctx.translate(0, 105);
    withShadow(ctx, k, () => { ctx.fillStyle = pal.base; ctx.fill(body); });
    ctx.fillStyle = pal.base; ctx.fill(body);
    ctx.lineJoin = 'round'; ctx.lineWidth = 8; ctx.strokeStyle = pal.base; ctx.stroke(body);

    // inside of the back neck seen through the front neckline
    ctx.fillStyle = pal.inner;
    ctx.beginPath(); ctx.moveTo(395, 92); ctx.quadraticCurveTo(500, back ? 84 : 72, 605, 92);
    ctx.quadraticCurveTo(500, back ? 120 : 196, 395, 92); ctx.fill();

    // collar rib (clipped so it never pokes above the shoulder line)
    const hole = new Path2D(); hole.moveTo(395, 92); hole.quadraticCurveTo(500, back ? 84 : 72, 605, 92); hole.quadraticCurveTo(500, back ? 120 : 196, 395, 92);
    ctx.save(); ctx.clip(union(body, hole)); ctx.lineCap = 'butt'; ctx.lineWidth = 26; ctx.strokeStyle = pal.rib;
    ctx.beginPath(); ctx.moveTo(392, 94); ctx.quadraticCurveTo(500, back ? 124 : 200, 608, 94); ctx.stroke();
    ctx.lineWidth = 1.5; ctx.strokeStyle = pal.stitch; ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.moveTo(394, 106); ctx.quadraticCurveTo(500, back ? 136 : 212, 606, 106); ctx.stroke(); ctx.restore();

    // seams
    ctx.save(); ctx.clip(body);
    ctx.strokeStyle = pal.stitch; ctx.lineWidth = 1.6; ctx.setLineDash([7, 5]);
    ctx.beginPath(); ctx.moveTo(180, 168); ctx.quadraticCurveTo(208, 330, 212, 470);
    ctx.moveTo(820, 168); ctx.quadraticCurveTo(792, 330, 788, 470); ctx.stroke();
    ctx.restore();
    stitchLine(ctx, pal, [[198, 1120], [802, 1120]]);
    stitchLine(ctx, pal, [[44, 418], [186, 488]]); stitchLine(ctx, pal, [[956, 418], [814, 488]]);

    // artwork
    const side = o.placement[o.side];
    if (o.placement.side === o.side || o.forcePrint) drawArt(ctx, o.art, PRINT_AREAS.tee[o.side], side, body);
    else if (back) drawTag(ctx, o, 500, 215, 74);

    finish(ctx, body, pal, { x0: 35, x1: 965 }, [
      { x: 330, y: 330, len: 760, w: 90, a: .10, rot: .04 }, { x: 665, y: 360, len: 740, w: 100, a: .09, rot: -.03 },
      { x: 500, y: 880, len: 260, w: 420, a: .05, rot: 0 }, { x: 420, y: 760, len: 300, w: 300, a: .05, rot: .08 },
      { x: 118, y: 250, len: 230, w: 60, a: .16, rot: -.38 }, { x: 882, y: 250, len: 230, w: 60, a: .16, rot: .38 }
    ]);
    // neckline shadow
    ctx.save(); ctx.clip(body);
    const g = ctx.createRadialGradient(500, back ? 110 : 180, 10, 500, back ? 110 : 180, 150);
    g.addColorStop(0, 'rgba(0,0,0,.28)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(250, 60, 500, 300); ctx.restore();
    ctx.restore();
  }

  function drawHoodie(ctx, o, k) {
    if (drawTemplate(ctx, o, k)) return;
    const pal = COLORS[o.color], back = o.side === 'back';
    const sil = back ? HOOD_SIL_BACK : HOOD_SIL_FRONT;
    ctx.save(); ctx.translate(0, 95);
    withShadow(ctx, k, () => { ctx.fillStyle = pal.base; ctx.fill(sil); });
    ctx.fillStyle = pal.base; ctx.fill(sil);
    ctx.lineJoin = 'round'; ctx.lineWidth = 8; ctx.strokeStyle = pal.base; ctx.stroke(sil);

    // ribbed hem + cuffs
    ribFill(ctx, new Path2D('M205 1092 L795 1092 L795 1200 L205 1200 Z'), pal);
    ctx.save(); ctx.clip(HOOD_BODY);
    ribFill(ctx, new Path2D('M30 852 L168 880 L150 925 L30 905 Z'), pal);
    ribFill(ctx, new Path2D('M970 852 L832 880 L850 925 L970 905 Z'), pal);
    ctx.restore();

    // hood: darker lining + hood seam
    if (!back) {
      ctx.fillStyle = pal.inner; ctx.fill(HOOD_OPENING);
      ctx.save(); ctx.clip(HOOD_FRONT); ctx.strokeStyle = pal.stitch; ctx.lineWidth = 2; ctx.setLineDash([7, 5]);
      ctx.beginPath(); ctx.moveTo(500, -8); ctx.quadraticCurveTo(488, 60, 498, 100); ctx.stroke(); ctx.restore();
      // kangaroo pocket
      ctx.save(); ctx.clip(HOOD_BODY);
      ctx.fillStyle = pal.dark ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.035)';
      ctx.beginPath(); ctx.moveTo(300, 800); ctx.lineTo(700, 800); ctx.lineTo(742, 1092); ctx.lineTo(258, 1092); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = pal.stitch; ctx.lineWidth = 2; ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(300, 800); ctx.lineTo(258, 1092); ctx.moveTo(700, 800); ctx.lineTo(742, 1092); ctx.stroke();
      ctx.setLineDash([7, 5]); ctx.beginPath(); ctx.moveTo(306, 806); ctx.lineTo(694, 806); ctx.stroke();
      ctx.restore();
    } else {
      ctx.save(); ctx.clip(HOOD_BACK); ctx.strokeStyle = pal.stitch; ctx.lineWidth = 2; ctx.setLineDash([7, 5]);
      ctx.beginPath(); ctx.moveTo(500, -12); ctx.lineTo(500, 170); ctx.stroke(); ctx.restore();
    }
    // seams
    ctx.save(); ctx.clip(HOOD_BODY); ctx.strokeStyle = pal.stitch; ctx.lineWidth = 1.6; ctx.setLineDash([7, 5]);
    ctx.beginPath(); ctx.moveTo(232, 178); ctx.quadraticCurveTo(250, 360, 226, 520);
    ctx.moveTo(768, 178); ctx.quadraticCurveTo(750, 360, 774, 520); ctx.stroke(); ctx.restore();

    // artwork
    if (o.placement.side === o.side || o.forcePrint) drawArt(ctx, o.art, PRINT_AREAS.hoodie[o.side], o.placement[o.side], HOOD_BODY);
    else if (back) drawTag(ctx, o, 500, 330, 76);

    finish(ctx, sil, pal, { x0: 40, x1: 960 }, [
      { x: 330, y: 300, len: 760, w: 90, a: .09, rot: .03 }, { x: 668, y: 320, len: 740, w: 100, a: .09, rot: -.03 },
      { x: 500, y: 880, len: 200, w: 420, a: .05, rot: 0 },
      { x: 120, y: 380, len: 480, w: 60, a: .16, rot: .06 }, { x: 880, y: 380, len: 480, w: 60, a: .16, rot: -.06 },
      { x: 90, y: 700, len: 160, w: 120, a: .07, rot: .1 }, { x: 910, y: 700, len: 160, w: 120, a: .07, rot: -.1 }
    ]);

    // drawstrings sit on top of everything
    if (!back) {
      ctx.save(); ctx.lineCap = 'round'; ctx.strokeStyle = pal.cord; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.moveTo(464, 222); ctx.quadraticCurveTo(450, 330, 456, 430);
      ctx.moveTo(536, 222); ctx.quadraticCurveTo(552, 330, 544, 436); ctx.stroke();
      ctx.lineWidth = 12; ctx.strokeStyle = pal.dark ? '#8a8a8a' : '#777';
      ctx.beginPath(); ctx.moveTo(455, 418); ctx.lineTo(456, 440); ctx.moveTo(544, 424); ctx.lineTo(544, 446); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  function drawTag(ctx, o, cx, cy, w) {
    if (o.tag === false) return;
    const im = assets['roundel-' + (o.color === 'black' ? 'white' : 'black')]; if (!im) return;
    const h = w * im.height / im.width;
    ctx.save(); ctx.globalAlpha = .92; ctx.drawImage(im, cx - w / 2, cy - h / 2, w, h); ctx.restore();
  }

  /* ---------- sticker (die-cut with white border) ---------- */
  function drawSticker(ctx, o, k) {
    const pl = o.placement;
    const art = o.art;
    const cx = 500 + pl.x, cy = 610 + pl.y;
    const fit = STICKER_BOX * (pl.scale / 100);
    let aw = fit, ah = fit;
    if (art) { const r = art.width / art.height; if (r >= 1) ah = fit / r; else aw = fit * r; }
    const bd = Math.max(0, pl.border);
    const pad = Math.ceil((bd + 12) * k);
    const pw = Math.ceil(aw * k), ph = Math.ceil(ah * k);

    // artwork at final pixel size
    const A = document.createElement('canvas'); A.width = pw + pad * 2; A.height = ph + pad * 2;
    const ax = A.getContext('2d'); ax.imageSmoothingQuality = 'high';
    if (art) ax.drawImage(art, pad, pad, pw, ph);

    // silhouette in white
    const S = document.createElement('canvas'); S.width = A.width; S.height = A.height;
    const sx = S.getContext('2d'); sx.drawImage(A, 0, 0);
    sx.globalCompositeOperation = 'source-in'; sx.fillStyle = '#fff'; sx.fillRect(0, 0, S.width, S.height);

    // dilate by stamping around a circle (multiple radii closes small gaps)
    const O = document.createElement('canvas'); O.width = A.width; O.height = A.height;
    const ox = O.getContext('2d');
    const R = bd * k;
    [.3, .55, .8, 1].forEach(f => {
      const steps = Math.max(24, Math.round(R * f * 1.1));
      for (let i = 0; i < steps; i++) {
        const a = i / steps * Math.PI * 2;
        ox.drawImage(S, Math.cos(a) * R * f, Math.sin(a) * R * f);
      }
    });
    ox.drawImage(S, 0, 0);

    // fill small interior holes: blur+threshold-free trick — draw a slightly bigger blurred copy underneath
    const dx = cx * k - A.width / 2, dy = cy * k - A.height / 2;
    ctx.save(); ctx.scale(1 / k, 1 / k);
    // floor shadow
    ctx.shadowColor = 'rgba(0,0,0,.38)'; ctx.shadowBlur = 36 * k; ctx.shadowOffsetY = 18 * k;
    ctx.drawImage(O, dx, dy);
    ctx.shadowColor = 'transparent';
    // vinyl edge tint
    ctx.globalAlpha = .12; ctx.save(); ctx.drawImage(O, dx, dy + 1.5 * k); ctx.restore(); ctx.globalAlpha = 1;
    // sheen across the white border only
    const sheen = document.createElement('canvas'); sheen.width = O.width; sheen.height = O.height;
    const hx = sheen.getContext('2d'); hx.drawImage(O, 0, 0); hx.globalCompositeOperation = 'source-in';
    const lg = hx.createLinearGradient(0, 0, sheen.width, sheen.height);
    lg.addColorStop(0, '#ffffff'); lg.addColorStop(.5, '#ececef'); lg.addColorStop(1, '#d9d9de');
    hx.fillStyle = lg; hx.fillRect(0, 0, sheen.width, sheen.height);
    ctx.drawImage(sheen, dx, dy);
    ctx.drawImage(A, dx, dy);
    // gloss streak clipped to the sticker
    const gl = document.createElement('canvas'); gl.width = O.width; gl.height = O.height;
    const gx = gl.getContext('2d'); gx.drawImage(O, 0, 0); gx.globalCompositeOperation = 'source-in';
    const gg = gx.createLinearGradient(0, 0, gl.width, gl.height);
    gg.addColorStop(0, 'rgba(255,255,255,0)'); gg.addColorStop(.38, 'rgba(255,255,255,0)');
    gg.addColorStop(.5, 'rgba(255,255,255,.22)'); gg.addColorStop(.62, 'rgba(255,255,255,0)'); gg.addColorStop(1, 'rgba(255,255,255,0)');
    gx.fillStyle = gg; gx.fillRect(0, 0, gl.width, gl.height);
    ctx.drawImage(gl, dx, dy);
    ctx.restore();
  }

  /* ---------- public render ---------- */
  /* o = { type:'tee'|'hoodie'|'sticker', color:'black'|'white', side:'front'|'back',
           art: drawable, placement, width, tag } */
  function render(o) {
    const W = o.width || 1000, H = Math.round(W * DH / DW), k = W / DW;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    ctx.setTransform(k, 0, 0, k, 0, 0);
    backdrop(ctx);
    if (o.type === 'tee') drawTee(ctx, o, k);
    else if (o.type === 'hoodie') drawHoodie(ctx, o, k);
    else if (o.type === 'sticker') drawSticker(ctx, o, k);
    return c;
  }
  function renderBlob(o, quality) {
    const c = render(o);
    return new Promise(res => c.toBlob(res, 'image/jpeg', quality || .92));
  }

  /* Load a File/Blob/URL into a drawable (downscaled if enormous). */
  async function loadArt(src) {
    const url = (typeof src === 'string') ? src : URL.createObjectURL(src);
    const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not read that image')); i.src = url; });
    const max = 2600, r = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * r); c.height = Math.round(im.naturalHeight * r);
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, c.width, c.height);
    if (typeof src !== 'string') URL.revokeObjectURL(url);
    return c;
  }

  function defaultPlacement(type) {
    if (type === 'sticker') return { scale: 100, x: 0, y: 0, border: 18 };
    return { side: 'front', front: { scale: 100, x: 0, y: 0 }, back: { scale: 100, x: 0, y: 0 } };
  }

  return { render, renderBlob, loadArt, defaultPlacement, ready, PRINT_AREAS, DW, DH };
})();
