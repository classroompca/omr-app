// OMR reader: pure JS, runs fully on the phone. No server. Works with any layout from sheet.js.
// Red channel: pink print disappears, only pen/black marks remain (used for fill + corner marks).
// Green channel: pink rings are dark (used to fine-align each bubble block).
(function () {
  'use strict';

  function toCanvas(img, maxSide) {
    const s = Math.min(1, maxSide / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0, c.width, c.height);
    return c;
  }

  function channels(canvas) {
    const { width: w, height: h } = canvas;
    const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    const R = new Uint8Array(w * h), G = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < w * h; i++, j += 4) { R[i] = d[j]; G[i] = d[j + 1]; }
    return { w, h, R, G };
  }

  // ---------- corner squares ----------
  function findMarks(R, w, h) {
    // adaptive threshold via integral image
    const I = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let row = 0;
      for (let x = 0; x < w; x++) { row += R[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; }
    }
    const rad = Math.max(8, Math.round(Math.max(w, h) / 20));
    const B = new Uint8Array(w * h);
    const hist = new Uint32Array(256); for (let i = 0; i < w * h; i++) hist[R[i]]++;
    let acc = 0, p90 = 255; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= 0.9 * w * h) { p90 = v; break; } }
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - rad), y1 = Math.min(h, y + rad + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - rad), x1 = Math.min(w, x + rad + 1);
        const s = I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0];
        const m = s / ((y1 - y0) * (x1 - x0));
        const v = R[y * w + x];
        B[y * w + x] = ((v < m * 0.6 || v < p90 * 0.5) && v < m * 0.9 && v < Math.max(130, p90 * 0.55)) ? 1 : 0;
      }
    }
    // connected components (4-neighbour, iterative)
    const L = new Int32Array(w * h), stack = new Int32Array(w * h);
    const comps = [];
    let lab = 0;
    for (let p = 0; p < w * h; p++) {
      if (!B[p] || L[p]) continue;
      lab++; let sp = 0; stack[sp++] = p; L[p] = lab;
      let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, minx = w, maxx = 0, miny = h, maxy = 0;
      while (sp) {
        const q = stack[--sp]; const qx = q % w, qy = (q / w) | 0;
        n++; sx += qx; sy += qy; sxx += qx * qx; syy += qy * qy; sxy += qx * qy;
        if (qx < minx) minx = qx; if (qx > maxx) maxx = qx; if (qy < miny) miny = qy; if (qy > maxy) maxy = qy;
        if (qx > 0 && B[q - 1] && !L[q - 1]) { L[q - 1] = lab; stack[sp++] = q - 1; }
        if (qx < w - 1 && B[q + 1] && !L[q + 1]) { L[q + 1] = lab; stack[sp++] = q + 1; }
        if (qy > 0 && B[q - w] && !L[q - w]) { L[q - w] = lab; stack[sp++] = q - w; }
        if (qy < h - 1 && B[q + w] && !L[q + w]) { L[q + w] = lab; stack[sp++] = q + w; }
      }
      const bw = maxx - minx + 1, bh = maxy - miny + 1;
      if (bw < 6 || bh < 6 || n < 30) continue;
      const mx = sx / n, my = sy / n;
      const vxx = sxx / n - mx * mx + 1 / 12, vyy = syy / n - my * my + 1 / 12, vxy = sxy / n - mx * my;
      const tr = vxx + vyy, det = vxx * vyy - vxy * vxy;
      const l1 = tr / 2 + Math.sqrt(Math.max(0, tr * tr / 4 - det)), l2 = tr / 2 - Math.sqrt(Math.max(0, tr * tr / 4 - det));
      if (l2 <= 0 || l1 / l2 > 1.8) continue;           // elongated
      const compact = n / (12 * Math.sqrt(det));          // ~1 for solid square or disc
      if (compact < 0.85 || compact > 1.15) continue;
      if (n / (bw * bh) < 0.5) continue;
      comps.push({ x: mx, y: my, s: Math.sqrt(n) });
    }
    return comps;
  }

  function pickCorners(comps, w, h, tpl) {
    const minS = Math.min(w, h) * 0.012, maxS = Math.max(w, h) * 0.08;
    const c = comps.filter(k => k.s >= minS && k.s <= maxS);
    const dir = { tl: k => -(k.x + k.y), tr: k => k.x - k.y, bl: k => k.y - k.x, br: k => k.x + k.y };
    const q = {};
    for (const key in dir) { q[key] = c.slice().sort((a, b) => dir[key](b) - dir[key](a)).slice(0, 8); if (!q[key].length) return null; }
    const mw = tpl.marks.tr[0] - tpl.marks.tl[0], want = (tpl.marks.bl[1] - tpl.marks.tl[1]) / mw; // height/width between mark centres
    let best = null, bs = -1e9;
    for (const a of q.tl) for (const b of q.tr) for (const d of q.bl) for (const e of q.br) {
      if (a === b || a === d || a === e || b === d || b === e || d === e) continue;
      // must be a convex quad in the right orientation
      const cr = (p, q2, r) => (q2.x - p.x) * (r.y - p.y) - (q2.y - p.y) * (r.x - p.x);
      if (cr(a, b, e) <= 0 || cr(b, e, d) <= 0 || cr(e, d, a) <= 0 || cr(d, a, b) <= 0) continue;
      const ss = [a.s, b.s, d.s, e.s], smax = Math.max(...ss), smin = Math.min(...ss);
      if (smax / smin > 2.2) continue;
      const top = Math.hypot(b.x - a.x, b.y - a.y), bot = Math.hypot(e.x - d.x, e.y - d.y);
      const lef = Math.hypot(d.x - a.x, d.y - a.y), rig = Math.hypot(e.x - b.x, e.y - b.y);
      const ratio = ((lef + rig) / 2) / ((top + bot) / 2);
      if (ratio < want * 0.7 || ratio > want * 1.4) continue;
      // mark size should be ~7/165 of the sheet width
      const exp = ((top + bot) / 2) * (tpl.MS || 7) / mw;
      const sizeErr = Math.abs(Math.log(((smax + smin) / 2) / exp));
      if (sizeErr > 0.8) continue;
      const area = (top + bot) * (lef + rig);
      const score = Math.log(area) - 3 * Math.abs(Math.log(ratio / want)) - 2 * sizeErr - Math.log(smax / smin);
      if (score > bs) { bs = score; best = { tl: a, tr: b, bl: d, br: e }; }
    }
    return best;
  }

  // ---------- homography ----------
  function solve(A, b) {
    const n = b.length;
    for (let i = 0; i < n; i++) {
      let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
      for (let r = i + 1; r < n; r++) { const f = A[r][i] / A[i][i]; for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
    }
    const x = new Array(n);
    for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c]; x[i] = s / A[i][i]; }
    return x;
  }
  function homography(src, dst) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    const h = solve(A, b);
    return (x, y) => { const z = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / z, (h[3] * x + h[4] * y + h[5]) / z]; };
  }

  function sampler(C, w, h) {
    return (x, y) => {
      if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return 255;
      const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * w + x0;
      return (C[i] * (1 - fx) + C[i + 1] * fx) * (1 - fy) + (C[i + w] * (1 - fx) + C[i + w + 1] * fx) * fy;
    };
  }

  const RING = [], DISK = [], RING64 = [];
  for (let k = 0; k < 64; k++) RING64.push([Math.cos(k * Math.PI / 32), Math.sin(k * Math.PI / 32)]);
  for (let k = 0; k < 16; k++) RING.push([Math.cos(k * Math.PI / 8), Math.sin(k * Math.PI / 8)]);
  for (let yy = -2; yy <= 2; yy++) for (let xx = -2; xx <= 2; xx++) if (xx * xx + yy * yy <= 5) DISK.push([xx / 2.3, yy / 2.3]);

  // ---------- main ----------
  function read(img, tpl, opts) {
    opts = opts || {};
    const small = toCanvas(img, 900);
    const sc = channels(small);
    const comps = findMarks(sc.R, sc.w, sc.h);
    const m = pickCorners(comps, sc.w, sc.h, tpl);
    if (!m) return { ok: false, err: 'corners' };
    const big = toCanvas(img, 2000);
    const bc = channels(big);
    const f = big.width / small.width;
    const dst = ['tl', 'tr', 'bl', 'br'].map(k => [m[k].x * f, m[k].y * f]);
    const H = homography(['tl', 'tr', 'bl', 'br'].map(k => tpl.marks[k]), dst);
    const sR = sampler(bc.R, bc.w, bc.h), sG = sampler(bc.G, bc.w, bc.h);

    // pixel per mm (for sanity)
    const ppm = Math.hypot(dst[1][0] - dst[0][0], dst[1][1] - dst[0][1]) / (tpl.marks.tr[0] - tpl.marks.tl[0]);
    if (ppm < 2.2) return { ok: false, err: 'small' };

    function ringScore(list, r, dx, dy) {
      let s = 0;
      for (const p of list) {
        const cx = p[2] + dx, cy = p[3] + dy;
        let a = 0, o = 0;
        for (const [ux, uy] of RING) {
          let q = H(cx + ux * (r - 0.15), cy + uy * (r - 0.15)); a += sG(q[0], q[1]);
          q = H(cx + ux * (r + 0.7), cy + uy * (r + 0.7)); o += sG(q[0], q[1]);
        }
        s += (o - a);
      }
      return s;
    }
    function align(list, r) {
      let best = [0, 0], bs = -1e18;
      for (let dy = -3; dy <= 3.001; dy += 0.5) for (let dx = -3; dx <= 3.001; dx += 0.5) {
        const s = ringScore(list, r, dx, dy); if (s > bs) { bs = s; best = [dx, dy]; }
      }
      const c = best.slice();
      for (let dy = c[1] - 0.375; dy <= c[1] + 0.376; dy += 0.125) for (let dx = c[0] - 0.375; dx <= c[0] + 0.376; dx += 0.125) {
        const s = ringScore(list, r, dx, dy); if (s > bs) { bs = s; best = [dx, dy]; }
      }
      return best;
    }
    // Professional OMR rule: a bubble counts only if it is (almost) fully dark.
    // coverage = share of sample points inside the bubble that are clearly darker than the paper around it.
    const COV = [];
    for (let yy = -4; yy <= 4; yy++) for (let xx = -4; xx <= 4; xx++) if (xx * xx + yy * yy <= 16) COV.push([xx / 4, yy / 4]);
    const RAW = new Map();   // plain ink coverage of each bubble
    // Sheet-wide ink level: on a blurry / low-contrast phone photo the pen marks are grey, not black.
    // Measure how dark the inked bubbles really are on THIS photo and set the "dark" line between ink and paper.
    let DELTA = null, OMED = 200;
    function levels(list, r) {
      const os = [], inks = [];
      for (const p of list) {
        const off = offs.get(p) || [0, 0], cx = p[2] + off[0], cy = p[3] + off[1];
        let o = 0; for (const [ux, uy] of RING) { const q = H(cx + ux * (r + 0.9), cy + uy * (r + 0.9)); o += sR(q[0], q[1]); }
        o /= RING.length; const iv = [];
        for (const [ux, uy] of COV) if (ux * ux + uy * uy <= 0.5) { const q = H(cx + ux * r * 0.72, cy + uy * r * 0.72); iv.push(sR(q[0], q[1])); }
        iv.sort((a, b) => a - b); os.push(o); if (o - iv[Math.floor(iv.length * 0.3)] > 55) inks.push(iv[Math.floor(iv.length * 0.3)]);
      }
      const med = a => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
      return { o: med(os), ink: inks.length >= 2 ? med(inks) : null };
    }
    function fillOf(p, r, off, spill) {
      const cx = p[2] + off[0], cy = p[3] + off[1];
      let o = 0;
      for (const [ux, uy] of RING) { const q = H(cx + ux * (r + 0.9), cy + uy * (r + 0.9)); o += sR(q[0], q[1]); }
      o = Math.max(o / RING.length, 60);
      // dark = clearly darker than the paper around this bubble; the line moves toward the paper when ink is grey
      const dl = Math.min(o * (1 - (opts.dk || 0.62)), DELTA == null ? 1e9 : Math.max(opts.dmin || 32, DELTA * o / OMED));
      let dark = 0, idk = 0, inn = 0; const sd = new Float64Array(8), sn = new Float64Array(8);
      for (const [ux, uy] of COV) {
        const q = H(cx + ux * r * 0.72, cy + uy * r * 0.72), v = sR(q[0], q[1]), d = (o - v > dl && o - v > 30) ? 1 : 0;
        dark += d; if (ux * ux + uy * uy <= 0.5) { idk += d; inn++; }
        if (ux * ux + uy * uy > 0.2 && ux * ux + uy * uy <= 0.65) { const k = Math.floor(((Math.atan2(uy, ux) + Math.PI) / (2 * Math.PI)) * 8) % 8; sd[k] += d; sn[k]++; }
      }
      let mn = 1; for (let k = 0; k < 8; k++) mn = Math.min(mn, sd[k] / sn[k]);
      // solidity: inner points close to the ink's own darkness (blurred white gaps are mid-grey, not ink)
      const iv = []; for (const [ux, uy] of COV) if (ux * ux + uy * uy <= 0.5) { const q = H(cx + ux * r * 0.72, cy + uy * r * 0.72); iv.push(sR(q[0], q[1])); }
      iv.sort((a, b) => a - b); const ink = iv[Math.floor(iv.length * 0.1)];
      const sol = t => iv.filter(v => v < ink + t * (o - ink)).length / iv.length;
      const cov = dark / COV.length; RAW.set(p, cov);
      // ink running outside the bubble (a stroke or spikes): a dark ray that crosses two rings just outside the circle
      if (spill) {
        const ring = rr => { const v = RING64.map(([ux, uy]) => { const q = H(cx + ux * rr, cy + uy * rr); return sR(q[0], q[1]); });
          const ref = v.slice().sort((a, b) => a - b)[Math.floor(v.length * 0.8)];
          return v.map(x => x < ref * (opts.sk || 0.65) && ref - x > 30); };
        const R = [0.8, 1.2, 1.6, 2.1].map(d => ring(r + d)), n = 64;
        // reach[j][k]: a dark path runs from ring 0 out to ring j at angle k (angle may drift by 1 step per ring)
        let reach = R[0].slice(); const depth = R[0].map(d => d ? 1 : 0);
        for (let j = 1; j < R.length; j++) {
          const nx = R[j].map((d, k) => d && (reach[k] || reach[(k + 1) % n] || reach[(k + n - 1) % n]));
          // carry depth back to the starting angles
          for (let k = 0; k < n; k++) if (nx[k]) depth[k] = Math.max(depth[k], j + 1);
          reach = nx;
        }
        const short = R[0].map((d, k) => d && (R[1][k] || R[1][(k + 1) % n] || R[1][(k + n - 1) % n]));
        let rays = 0; for (let k = 0; k < n; k++) if (short[k] && !short[(k + n - 1) % n]) rays++;
        if (rays === 0 && short.every(Boolean)) rays = 1;
        const long = reach.some(Boolean);
        // spill = a long stroke going well outside the bubble (struck through / line to another bubble).
        // Short spikes from a quick scribble fill are normal and do not count.
        rays = long || (opts.spikes && rays >= 3) ? Math.max(rays, 1) : 0;
        spill.set(p, rays);
        if (opts.dbg) opts.dbg.set(p, [+(dark / COV.length).toFixed(2), +(idk / inn).toFixed(2), rays, +sol(0.3).toFixed(2), +sol(0.4).toFixed(2), +sol(0.5).toFixed(2), Math.round(ink), Math.round(o)]);
      }
      // a bubble with a whole empty side (half filled, tick, crescent) cannot count as filled.
      // Two neighbouring sectors must be empty: a small glare spot from shiny pen ink empties at most one.
      let mn2 = 1; for (let k = 0; k < 8; k++) mn2 = Math.min(mn2, (sd[k] + sd[(k + 1) % 8]) / (sn[k] + sn[(k + 1) % 8]));
      if (mn2 < 0.25) return Math.min(cov, 0.5);
      return cov;
    }

    // alignment blocks: answers per column in groups of 5 rows; roll digits in two halves; set column
    const offs = new Map();
    const blocks = [];
    const groups = new Map();
    tpl.a.forEach(p => { const row = (p[0] - 1) % tpl.rows, k = tpl.col[p[0]] + ':' + Math.floor(row / 5);
      if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); });
    groups.forEach(list => blocks.push({ list, r: tpl.ra }));
    blocks.push({ list: tpl.r.filter(p => p[1] < 5), r: tpl.rd });
    blocks.push({ list: tpl.r.filter(p => p[1] >= 5), r: tpl.rd });
    if (tpl.s.length) blocks.push({ list: tpl.s, r: tpl.rd });
    const pg = tpl.pg || [];
    if (pg.length) blocks.push({ list: pg, r: tpl.rd });
    let qual = 0;
    for (const b of blocks) { const o = align(b.list, b.r); b.list.forEach(p => offs.set(p, o));
      qual += ringScore(b.list, b.r, o[0], o[1]) / (b.list.length * RING.length); }
    qual /= blocks.length;
    if (qual < (opts.minQual || 12)) return { ok: false, err: 'corners', qual };

    const lv = levels(tpl.a, tpl.ra);
    OMED = lv.o || 200; if (lv.ink != null) DELTA = 0.5 * (OMED - lv.ink);
    const fills = new Map(), spill = new Map();
    tpl.a.forEach(p => fills.set(p, fillOf(p, tpl.ra, offs.get(p), spill)));
    tpl.r.concat(tpl.s, pg).forEach(p => fills.set(p, fillOf(p, tpl.rd, offs.get(p))));

    // A bubble is taken when most of it is dark (a small white glare spot or an uneven edge is fine).
    // The clearly filled bubble wins over a faint stray mark in the same row; two well-inked bubbles = double.
    const FULL = opts.full || 0.62, PART = opts.part || 0.25, DBL = opts.dbl || 0.5;
    const answers = [], partial = [], outside = [];
    for (let q = 1; q <= tpl.nQ; q++) {
      const ps = tpl.a.filter(p => p[0] === q), v = ps.map(p => fills.get(p));
      const full = ps.filter((p, i) => v[i] >= FULL), heavy = v.filter(x => x >= DBL).length;
      let a;
      if (full.length > 1 || (full.length === 1 && heavy > 1)) a = -2;    // more than one answer: invalid
      else if (full.length === 1) {
        if (spill.get(full[0]) > 0) { a = -4; outside.push(q); }        // ink spilled well outside the bubble: invalid
        else a = full[0][1];
      } else if (v.some(x => x >= PART)) { a = -3; partial.push(q); }    // half filled / unclear: check by hand
      else a = -1;                                                        // blank
      answers.push(a);
    }
    // roll / set / page digits: about 80% filled is enough; each column must have exactly one such bubble
    const DFULL = opts.dfull || 0.62;
    function digits(list) {
      const cols = [...new Set(list.map(p => p[0]))].sort();
      return cols.map(c => {
        const ps = list.filter(p => p[0] === c), v = ps.map(p => Math.max(fills.get(p), RAW.get(p) || 0));
        const full = ps.filter((p, i) => v[i] >= DFULL);
        if (full.length > 1) return 'multi';
        if (full.length === 1) return ps.some((p, i) => v[i] < DFULL && v[i] >= 0.5) ? 'multi' : full[0][1];
        if (v.some(x => x >= PART)) return 'partial';
        return 'empty';
      });
    }
    const T = FULL;
    const roll = digits(tpl.r), sd = tpl.s.length ? digits(tpl.s)[0] : 0;
    const okd = d => typeof d === 'number';
    const pd = pg.length ? digits(pg)[0] : 0;
    return { ok: true, pageDigit: pd, page: okd(pd) ? pd : null, qual, corners: dst, answers, partial, outside, spill, rollDigits: roll,
      roll: roll.every(okd) ? roll.join('') : null, setDigit: sd, set: okd(sd) ? sd : null, T, PART, H, offs, fills, canvas: big, ppm };
  }

  // draw result overlay: green = right, red = your wrong mark, blue ring = the correct answer
  function annotate(res, tpl, key) {
    const c = res.canvas, x = c.getContext('2d');
    const H = res.H;
    const circle = (p, r, col, lw) => {
      const o = res.offs.get(p) || [0, 0];
      x.beginPath();
      for (let k = 0; k <= 24; k++) {
        const a = k * Math.PI / 12, q = H(p[2] + o[0] + Math.cos(a) * r, p[3] + o[1] + Math.sin(a) * r);
        k ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]);
      }
      x.strokeStyle = col; x.lineWidth = lw; x.stroke();
    };
    const lw = Math.max(2, res.ppm * 0.5);
    for (let q = 1; q <= tpl.nQ; q++) {
      const ans = res.answers[q - 1], k = key && key[q - 1] != null && key[q - 1] >= 0 ? +key[q - 1] : null;
      const ps = tpl.a.filter(p => p[0] === q);
      if (k === null) { if (ans >= 0) circle(ps[ans], tpl.ra + 0.6, '#1565c0', lw); continue; }
      if (ans === k) circle(ps[k], tpl.ra + 0.6, '#2e7d32', lw);
      else {
        ps.forEach((p, i) => { if (res.fills.get(p) >= res.T) circle(p, tpl.ra + 0.6, '#d32f2f', lw); });
        circle(ps[k], tpl.ra + 0.6, '#1565c0', lw);
      }
    }
    return c;
  }

  // flattened, annotated copy of the sheet (4 px per mm)
  function rectify(res, tpl, key) {
    const k = 4, W = Math.round(tpl.W * k), Hh = Math.round(tpl.H * k);
    const out = document.createElement('canvas'); out.width = W; out.height = Hh;
    const ox = out.getContext('2d'), od = ox.createImageData(W, Hh);
    const src = res.canvas, sd = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, src.width, src.height).data;
    const sw = src.width, sh = src.height;
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
      const q = res.H(x / k, y / k), sx = Math.round(q[0]), sy = Math.round(q[1]), o = (y * W + x) * 4;
      if (sx >= 0 && sy >= 0 && sx < sw && sy < sh) { const i = (sy * sw + sx) * 4; od.data[o] = sd[i]; od.data[o + 1] = sd[i + 1]; od.data[o + 2] = sd[i + 2]; }
      od.data[o + 3] = 255;
    }
    ox.putImageData(od, 0, 0);
    const circle = (p, col) => { const o = res.offs.get(p) || [0, 0]; ox.beginPath(); ox.arc((p[2] + o[0]) * k, (p[3] + o[1]) * k, (tpl.ra + 0.7) * k, 0, 7); ox.strokeStyle = col; ox.lineWidth = 3; ox.stroke(); };
    for (let q = 1; q <= tpl.nQ; q++) {
      const ans = res.answers[q - 1], c = key && key[q - 1] != null && key[q - 1] >= 0 ? +key[q - 1] : null, ps = tpl.a.filter(p => p[0] === q);
      if (c === null) { if (ans >= 0) circle(ps[ans], '#1565c0'); continue; }
      if (ans === c) circle(ps[c], '#2e7d32');
      else { ps.forEach(p => { const f = res.fills.get(p); if (f >= res.PART && (f < res.T || res.spill.get(p) > 0)) circle(p, '#ef6c00'); else if (f >= res.T) circle(p, '#d32f2f'); }); circle(ps[c], '#1565c0'); }
    }
    return out;
  }

  // quick check on a live camera frame: are the four corner squares in view, and how big is the sheet?
  function detect(img, tpl) {
    const small = toCanvas(img, 720), sc = channels(small);
    const m = pickCorners(findMarks(sc.R, sc.w, sc.h), sc.w, sc.h, tpl);
    if (!m) return null;
    const f = img.width / small.width, pts = ['tl', 'tr', 'bl', 'br'].map(k => [m[k].x * f, m[k].y * f]);
    const span = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]) / Math.min(img.width, img.height);
    return { pts, span };
  }
  window.OMR = { read, detect, annotate, rectify };
})();
