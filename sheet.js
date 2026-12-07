// OMR sheet layout + printable SVG. All sizes in mm on an A4 page (210 x 297).
// Geometry depends only on the exam structure (questions, options, roll/code digits, sets), never on the design text,
// so changing the design later never breaks sheets that are already printed.
(function () {
  'use strict';
  const BN_DIG = '০১২৩৪৫৬৭৮৯';
  const bn = n => String(n).replace(/\d/g, d => BN_DIG[d]);
  const LABELS = { bn: ['ক', 'খ', 'গ', 'ঘ', 'ঙ', 'চ'], en: ['A', 'B', 'C', 'D', 'E', 'F'] };
  // Print colours must have a high red value: the reader looks at the red channel, where these colours disappear
  // and only pen marks remain.
  const THEMES = {
    pink: { name: 'গোলাপি', ink: '#ee5c96', txt: '#e0457f', band: '#e94683', bandTxt: '#fff', tint: '#fdeef4', line: '#f6b3cd' },
    red: { name: 'লাল', ink: '#f0625a', txt: '#e53935', band: '#e53935', bandTxt: '#fff', tint: '#fdeceb', line: '#f8b4b0' },
    orange: { name: 'কমলা', ink: '#f5973a', txt: '#ef7d0f', band: '#f57c00', bandTxt: '#fff', tint: '#fff2e2', line: '#fbcf9f' },
    gray: { name: 'ধূসর (সাদা-কালো প্রিন্টার)', ink: '#a9a9a9', txt: '#9a9a9a', band: '#ececec', bandTxt: '#111', tint: '#f5f5f5', line: '#cfcfcf' }
  };
  const FIELDS = { name: 'নাম', batch: 'শ্রেণি / ব্যাচ', date: 'তারিখ', subject: 'বিষয়', mobile: 'মোবাইল', sign: 'স্বাক্ষর', inv: 'পরিদর্শকের স্বাক্ষর' };
  const DEFAULT_DESIGN = {
    color: 'pink', title: 'আমার কোচিং', subtitle: '', address: '', logo: '',
    fields: ['name', 'batch', 'mobile', 'date', 'sign'], extra: '',
    rollLabel: 'রোল নম্বর', setLabel: 'সেট', codeLabel: 'বিষয় কোড',
    instructions: 'শুধু কালো বা নীল বলপেন ব্যবহার করুন।\nবৃত্ত সম্পূর্ণ ভরাট করুন, দাগ যেন বাইরে না যায়।\nপ্রতি প্রশ্নে একটি মাত্র বৃত্ত ভরাট করুন।\nরোল নম্বর লিখে নিচের ঘরে ভরাট করুন।\nখাতা ভাঁজ করবেন না, কোণের কালো ঘরে দাগ দেবেন না।',
    footer: ''
  };

  // cfg: { nQ, nOpt, rollDigits, sets: ['ক','খ',...] or [], codeDigits, lang: 'bn'|'en' }
  function layout(cfg) {
    const nQ = Math.max(1, Math.min(100, cfg.nQ | 0)), nOpt = Math.max(2, Math.min(6, cfg.nOpt | 0));
    const rollDigits = Math.max(1, Math.min(10, cfg.rollDigits | 0)), sets = cfg.sets || [];
    const codeDigits = Math.max(0, Math.min(4, cfg.codeDigits | 0));
    const W = 210, H = 297, M = 12, MS = 7;
    const marks = { tl: [M, M], tr: [W - M, M], bl: [M, H - M], br: [W - M, H - M] };
    const rd = 2.1, ra = 2.4;
    const idTop = 56, idY0 = 70, dx = 5.6, dy = 4.8;

    // boxes are placed left to right; roll digits are columns 0..rollDigits-1 of block r, code digits follow as extra columns
    const r = [], s = [], boxes = {};
    let edge = 20, GAP = 2;
    // sheet type 2 (cfg.mobile): a mobile-number box ("01" printed + 9 digits) takes the instructions' place; the boxes spread over the full width
    const mobDigits = cfg.mobile ? 9 : 0, mobW = mobDigits ? (mobDigits - 1) * dx + 8 + 9 : 0;
    if (mobDigits) { const dw = n => Math.max((n - 1) * dx + 8, 20), ws = [dw(rollDigits), sets.length ? 17 : 0, (cfg.pages | 0) > 1 ? 13 : 0, codeDigits ? dw(codeDigits) : 0, mobW].filter(Boolean);
      GAP = Math.max(2, Math.min(10, (170 - ws.reduce((a, b) => a + b, 0)) / (ws.length - 1))); }
    const digitBox = n => { const inner = (n - 1) * dx + 8, w = Math.max(inner, 20), left = edge, x0 = left + (w - inner) / 2 + 4; edge = left + w + GAP; return { x: left, w, x0 }; };
    boxes.roll = digitBox(rollDigits);
    const rollX0 = boxes.roll.x0;
    for (let c = 0; c < rollDigits; c++) for (let d = 0; d < 10; d++) r.push([c, d, rollX0 + c * dx, idY0 + d * dy]);
    let setX = null;
    if (sets.length) { boxes.set = { x: edge, w: 17 }; setX = edge + 8.5; edge += 17 + GAP; sets.forEach((lab, i) => s.push([0, i, setX, idY0 + i * dy])); }
    const pages = Math.max(1, Math.min(6, cfg.pages | 0 || 1)), pg = [];
    let pgX = null;
    if (pages > 1) { boxes.page = { x: edge, w: 13 }; pgX = edge + 6.5; edge += 13 + GAP; for (let i = 0; i < pages; i++) pg.push([0, i, pgX, idY0 + i * dy]); }
    let codeX0 = null;
    if (codeDigits) { boxes.code = digitBox(codeDigits); codeX0 = boxes.code.x0; for (let c = 0; c < codeDigits; c++) for (let d = 0; d < 10; d++) r.push([rollDigits + c, d, codeX0 + c * dx, idY0 + d * dy]); }
    let mobX0 = null;
    if (mobDigits) { boxes.mob = { x: edge, w: mobW, x0: edge + 13 }; mobX0 = edge + 13; edge += mobW + GAP;
      for (let c = 0; c < mobDigits; c++) for (let d = 0; d < 10; d++) r.push([rollDigits + codeDigits + c, d, mobX0 + c * dx, idY0 + d * dy]); }
    if (edge - GAP > 190.5) throw new Error('মোবাইলের ঘরসহ রোল/কোডের ঘর এক লাইনে আঁটছে না। রোল বা কোডের অঙ্ক কমান।');
    const infoX = Math.max(edge + 1, 104);
    boxes.info = mobDigits ? null : { x: infoX, w: 190 - infoX };

    // answers
    const top = 126, bottom = 281, left = 18, right = 192;
    const optDx = nOpt >= 5 ? 6.0 : 6.3, numW = 9;
    const colW = numW + nOpt * optDx + 2;
    const maxCols = Math.max(1, Math.floor((right - left + 2) / (colW + 2))), minPitch = 6.2;
    let cols = Math.min(maxCols, Math.max(1, Math.ceil(nQ / 25)));
    while (cols < maxCols && Math.ceil(nQ / cols) * minPitch > bottom - top) cols++;
    const rows = Math.ceil(nQ / cols);
    if (rows * minPitch > bottom - top) throw new Error('এত প্রশ্ন এক পাতায় আঁটবে না। প্রশ্ন বা অপশন কমান।');
    const pitch = Math.min(8.4, (bottom - top) / rows);
    const gap = cols > 1 ? Math.min(16, (right - left - cols * colW) / (cols - 1)) : 0;
    const used = cols * colW + (cols - 1) * gap, x0 = left + (right - left - used) / 2;
    const a = [], col = [];
    for (let q = 1; q <= nQ; q++) {
      const c = Math.floor((q - 1) / rows), row = (q - 1) % rows;
      for (let o = 0; o < nOpt; o++) a.push([q, o, x0 + c * (colW + gap) + numW + ra + o * optDx, top + ra + row * pitch]);
      col[q] = c;
    }
    return { v: 2, pages, pg, pgX, totalQ: Math.max(nQ, cfg.totalQ | 0), W, H, MS, marks, a, r, s, ra, rd, nQ, nOpt, rollDigits, codeDigits, mobDigits, mobile: !!mobDigits, sets, rows, cols, pitch, col, optDx,
      lang: cfg.lang || 'bn', top, x0, colW, gap, numW, setX, codeX0, rollX0, idTop, idY0, dy, dx, infoX, boxes };
  }

  // whole exam (up to 300 questions) -> one page template; pages share geometry, each holds perPage questions
  function paged(cfg) {
    const total = Math.max(1, Math.min(300, cfg.nQ | 0));
    let err;
    for (let pages = Math.ceil(total / 100); pages <= 6; pages++) {
      const perPage = Math.ceil(total / pages);
      if (pages > 1 && (pages - 1) * perPage >= total) continue;
      try { const t = layout(Object.assign({}, cfg, { nQ: perPage, pages, totalQ: total })); t.perPage = perPage; return t; } catch (e) { err = e; }
    }
    throw err || new Error('শিট বানানো গেল না');
  }

  const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // design: see DEFAULT_DESIGN. info: { exam: 'line under the title', fill: {roll, code, set, answers} (prefilled / preview) }
  function svg(t, design, info) {
    const D = Object.assign({}, DEFAULT_DESIGN, design || {});
    info = info || {};
    const T = THEMES[D.color] || THEMES.pink;
    const L = LABELS[t.lang] || LABELS.bn, num = t.lang === 'en' ? String : bn;
    const o = [];
    o.push(`<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 210 297" font-family="'Noto Sans Bengali','Hind Siliguri',Arial,sans-serif">`);
    o.push('<rect width="210" height="297" fill="#fff"/>');
    for (const k in t.marks) { const [x, y] = t.marks[k]; o.push(`<rect x="${x - t.MS / 2}" y="${y - t.MS / 2}" width="${t.MS}" height="${t.MS}" fill="#000"/>`); }

    // ---- header band ----
    const bandH = D.address && D.subtitle ? 28 : 25;
    o.push(`<rect x="20" y="8" width="170" height="${bandH}" rx="3.5" fill="${T.band}"/>`);
    const ly0 = 8 + bandH / 2;
    if (D.logo) {
      o.push(`<circle cx="33" cy="${ly0}" r="9.4" fill="#fff"/>`);
      o.push(`<clipPath id="lc"><circle cx="33" cy="${ly0}" r="8.7"/></clipPath><image href="${D.logo}" x="24.3" y="${ly0 - 8.7}" width="17.4" height="17.4" clip-path="url(#lc)" preserveAspectRatio="xMidYMid meet"/>`);
    }
    const cx = D.logo ? 112 : 105;
    let ty = 17.5;
    o.push(`<text x="${cx}" y="${ty}" text-anchor="middle" font-size="7.2" font-weight="700" fill="${T.bandTxt}">${esc(D.title || 'কোচিং সেন্টার')}</text>`);
    if (D.subtitle) { ty += 5.2; o.push(`<text x="${cx}" y="${ty}" text-anchor="middle" font-size="3.5" fill="${T.bandTxt}">${esc(D.subtitle)}</text>`); }
    if (D.address) { ty += 4.4; o.push(`<text x="${cx}" y="${ty}" text-anchor="middle" font-size="3" fill="${T.bandTxt}">${esc(D.address)}</text>`); }
    const examLine = info.exam || 'বহুনির্বাচনি প্রশ্নের উত্তরপত্র';
    const pw = D.logo ? 112 : 130, efs = Math.max(2, Math.min(3.3, (pw - 6) / (examLine.length * 0.55)));
    o.push(`<rect x="${cx - pw / 2}" y="${8 + bandH - 7.4}" width="${pw}" height="5.6" rx="2.8" fill="#fff" opacity="0.95"/>`);
    o.push(`<text x="${cx}" y="${8 + bandH - 4.6 + efs * 0.34}" text-anchor="middle" font-size="${efs.toFixed(2)}" font-weight="700" fill="#333">${esc(examLine)}</text>`);

    // ---- write-in fields ----
    const fl = fieldList(D, t.mobile);
    if (fl.length) {
      const perRow = t.mobile ? fl.length : fl.length <= 3 ? fl.length : Math.ceil(fl.length / 2), rowsN = Math.ceil(fl.length / perRow);
      const fw = (170 - (perRow - 1) * 3) / perRow, fh = 7;
      const fy0 = t.mobile ? 37 : rowsN === 1 ? 41.5 : 37;
      fl.forEach((lab, i) => {
        const rI = Math.floor(i / perRow), cI = i % perRow, x = 20 + cI * (fw + 3), y = fy0 + rI * (fh + 2);
        o.push(`<rect x="${x}" y="${y}" width="${fw}" height="${fh}" rx="1.6" fill="#fff" stroke="${T.line}" stroke-width="0.35"/>`);
        o.push(`<text x="${x + 2}" y="${y + 4.6}" font-size="3" font-weight="700" fill="#444">${esc(lab)}:</text>`);
      });
    }

    // ---- identity block (roll / set / code) ----
    const blockH = t.idY0 + 9 * t.dy + 4.2 - t.idTop;
    const box = (x, w, label) => {
      o.push(`<rect x="${x}" y="${t.idTop}" width="${w}" height="${blockH}" rx="2.2" fill="#fff" stroke="${T.line}" stroke-width="0.4"/>`);
      o.push(`<path d="M${x} ${t.idTop + 5.4} v-3.2 a2.2 2.2 0 0 1 2.2 -2.2 h${w - 4.4} a2.2 2.2 0 0 1 2.2 2.2 v3.2 z" fill="${T.tint}"/>`);
      o.push(`<text x="${x + w / 2}" y="${t.idTop + 4}" text-anchor="middle" font-size="3" font-weight="700" fill="#333">${esc(label)}</text>`);
    };
    const bubble = (x, y, r, lab, fs, filled) => {
      o.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="${filled ? '#111' : '#fff'}" stroke="${T.ink}" stroke-width="0.3"/>`);
      if (!filled) o.push(`<text x="${x}" y="${y + fs * 0.36}" text-anchor="middle" font-size="${fs}" fill="${T.txt}">${lab}</text>`);
    };
    const digitCols = (bx, n, label, filled) => {
      const x0 = bx.x0;
      box(bx.x, bx.w, label);
      for (let c = 0; c < n; c++) o.push(`<rect x="${x0 + c * t.dx - 2.5}" y="${t.idTop + 7}" width="5" height="5.6" rx="0.8" fill="#fff" stroke="${T.ink}" stroke-width="0.3"/>`);
      if (filled) for (let c = 0; c < n; c++) o.push(`<text x="${x0 + c * t.dx}" y="${t.idTop + 11.3}" text-anchor="middle" font-size="3.4" fill="#111">${filled[c] || ''}</text>`);
      for (let c = 0; c < n; c++) for (let d = 0; d < 10; d++) bubble(x0 + c * t.dx, t.idY0 + d * t.dy, t.rd, num(d), 2.6, filled && +filled[c] === d);
    };
    const fill = info.fill || {};
    digitCols(t.boxes.roll, t.rollDigits, D.rollLabel || 'রোল নম্বর', fill.roll);
    if (t.sets.length) {
      box(t.boxes.set.x, t.boxes.set.w, D.setLabel || 'সেট');
      t.s.forEach(([, i, x, y]) => bubble(x, y, t.rd, esc(t.sets[i]), 2.6, fill.set === i));
    }
    const page = info.page | 0;
    if (t.pages > 1) {
      box(t.boxes.page.x, t.boxes.page.w, 'পাতা');
      t.pg.forEach(([, i, x, y]) => bubble(x, y, t.rd, num(i + 1), 2.6, i === page));
    }
    if (t.codeDigits) digitCols(t.boxes.code, t.codeDigits, D.codeLabel || 'কোড', fill.code);
    if (t.mobile) {
      const bx = t.boxes.mob, f = fill.mobile ? String(fill.mobile).replace(/^01/, '') : '';
      box(bx.x, bx.w, 'মোবাইল নম্বর');
      o.push(`<rect x="${bx.x + 2.5}" y="${t.idTop + 7}" width="8.6" height="5.6" rx="0.8" fill="${T.tint}" stroke="${T.ink}" stroke-width="0.3"/><text x="${bx.x + 6.8}" y="${t.idTop + 11.3}" text-anchor="middle" font-size="3.6" font-weight="700" fill="#111">01</text>`);
      for (let c = 0; c < t.mobDigits; c++) o.push(`<rect x="${bx.x0 + c * t.dx - 2.5}" y="${t.idTop + 7}" width="5" height="5.6" rx="0.8" fill="#fff" stroke="${T.ink}" stroke-width="0.3"/>`);
      if (f) for (let c = 0; c < t.mobDigits; c++) o.push(`<text x="${bx.x0 + c * t.dx}" y="${t.idTop + 11.3}" text-anchor="middle" font-size="3.4" fill="#111">${f[c] || ''}</text>`);
      for (let c = 0; c < t.mobDigits; c++) for (let d = 0; d < 10; d++) bubble(bx.x0 + c * t.dx, t.idY0 + d * t.dy, t.rd, num(d), 2.6, f && +f[c] === d);
      // instructions go in a full-width strip under the write-in boxes
      const sy = 45.8, sh = 9, lines = String(D.instructions || '').split('\n').map(x => x.trim().replace(/[।.]$/, '')).filter(Boolean);
      o.push(`<rect x="20" y="${sy}" width="170" height="${sh}" rx="1.6" fill="#fff" stroke="${T.line}" stroke-width="0.35"/>`);
      o.push(`<text x="22.5" y="${sy + 3.2}" font-size="2.7" font-weight="700" fill="#333">নির্দেশনা:</text>`);
      const words = lines.join(' · ').split(' '), maxCh = 100; let cur = '', ln = 0;
      const put = () => { o.push(`<text x="36" y="${sy + 2.9 + ln * 2.6}" font-size="2.3" fill="#333">${esc(cur)}</text>`); ln++; cur = ''; };
      for (const w of words) { if ((cur + ' ' + w).trim().length > maxCh && cur) { put(); if (ln > 2) break; } cur = (cur + ' ' + w).trim(); }
      if (cur && ln < 3) put();
      const ex = 145.5, ey = sy + sh / 2;
      o.push(`<line x1="${ex - 2.5}" x2="${ex - 2.5}" y1="${sy + 1.3}" y2="${sy + sh - 1.3}" stroke="${T.line}" stroke-width="0.3"/>`);
      o.push(`<text x="${ex}" y="${ey + 1}" font-size="2.7" font-weight="700" fill="#2e7d32">সঠিক</text><circle cx="${ex + 10}" cy="${ey}" r="1.9" fill="#111"/>`);
      o.push(`<text x="${ex + 14}" y="${ey + 1}" font-size="2.7" font-weight="700" fill="#c62828">ভুল</text>`);
      [0, 1, 2, 3].forEach(i => { const x = ex + 21.5 + i * 5.2;
        o.push(`<circle cx="${x}" cy="${ey}" r="1.9" fill="#fff" stroke="${T.ink}" stroke-width="0.3"/>`);
        if (i === 0) o.push(`<path d="M${x - 1.1} ${ey} l0.9 0.9 l1.7 -1.9" stroke="#555" stroke-width="0.45" fill="none"/>`);
        if (i === 1) o.push(`<path d="M${x - 1.1} ${ey - 1.1} l2.2 2.2 M${x + 1.1} ${ey - 1.1} l-2.2 2.2" stroke="#555" stroke-width="0.45"/>`);
        if (i === 2) o.push(`<circle cx="${x}" cy="${ey}" r="0.7" fill="#555"/>`);
        if (i === 3) o.push(`<path d="M${x - 1.9} ${ey} a1.9 1.9 0 0 1 3.8 0 z" fill="#555"/>`); });
    }

    // ---- instructions ----
    if (t.boxes.info) {
    const ix = t.boxes.info.x, iw = t.boxes.info.w;
    box(ix, iw, 'নির্দেশনা');
    const lines = String(D.instructions || '').split('\n').map(x => x.trim()).filter(Boolean).slice(0, 8);
    const fsI = iw < 60 ? 2.55 : 2.8;
    const maxCh = Math.floor((iw - 7) / (fsI * 0.5));
    let ly = t.idTop + 10.5;
    const stopY = t.idTop + blockH - 11;
    outer: for (const l of lines) {
      const words = l.split(/\s+/); let cur = '', first = true;
      const flush = () => { o.push(`<text x="${ix + 3}" y="${ly}" font-size="${fsI}" fill="#333">${first ? '•' : ''}</text><text x="${ix + 5.6}" y="${ly}" font-size="${fsI}" fill="#333">${esc(cur)}</text>`); ly += fsI * 1.42; cur = ''; first = false; };
      for (const w of words) { if ((cur + ' ' + w).trim().length > maxCh && cur) { flush(); if (ly > stopY) break outer; } cur = (cur + ' ' + w).trim(); }
      if (cur) flush();
      ly += 0.7;
      if (ly > stopY) break;
    }
    // right / wrong examples
    const ey2 = t.idTop + blockH - 5;
    o.push(`<line x1="${ix + 3}" x2="${ix + iw - 3}" y1="${ey2 - 4.2}" y2="${ey2 - 4.2}" stroke="${T.line}" stroke-width="0.3"/>`);
    o.push(`<text x="${ix + 3}" y="${ey2 + 1}" font-size="2.8" font-weight="700" fill="#2e7d32">সঠিক</text><circle cx="${ix + 13.5}" cy="${ey2}" r="2" fill="#111"/>`);
    o.push(`<text x="${ix + 19}" y="${ey2 + 1}" font-size="2.8" font-weight="700" fill="#c62828">ভুল</text>`);
    [0, 1, 2, 3].forEach(i => {
      const x = ix + 27.5 + i * 5.6;
      o.push(`<circle cx="${x}" cy="${ey2}" r="2" fill="#fff" stroke="${T.ink}" stroke-width="0.3"/>`);
      if (i === 0) o.push(`<path d="M${x - 1.2} ${ey2} l1 1 l1.8 -2" stroke="#555" stroke-width="0.45" fill="none"/>`);
      if (i === 1) o.push(`<path d="M${x - 1.2} ${ey2 - 1.2} l2.4 2.4 M${x + 1.2} ${ey2 - 1.2} l-2.4 2.4" stroke="#555" stroke-width="0.45"/>`);
      if (i === 2) o.push(`<circle cx="${x}" cy="${ey2}" r="0.7" fill="#555"/>`);
      if (i === 3) o.push(`<path d="M${x - 2} ${ey2} a2 2 0 0 1 4 0 z" fill="#555"/>`);
    });
    }

    // ---- answers ----
    const off = page * t.nQ, onPage = Math.max(0, Math.min(t.nQ, (t.totalQ || t.nQ) - off));
    const ansTop = t.top - 6.6, last = t.top + t.ra + (t.rows - 1) * t.pitch + t.ra + 1.8;
    for (let c = 0; c < t.cols; c++) {
      if (c * t.rows >= onPage) break;
      const x = t.x0 + c * (t.colW + t.gap) - 1.5, w = t.colW + 1.5;
      o.push(`<rect x="${x}" y="${ansTop}" width="${w}" height="${last - ansTop}" rx="2.2" fill="#fff" stroke="${T.line}" stroke-width="0.4"/>`);
      o.push(`<path d="M${x} ${ansTop + 5.2} v-3 a2.2 2.2 0 0 1 2.2 -2.2 h${w - 4.4} a2.2 2.2 0 0 1 2.2 2.2 v3 z" fill="${T.tint}"/>`);
      for (let k = 0; k < t.nOpt; k++) o.push(`<text x="${x + 1.5 + t.numW + t.ra + k * t.optDx}" y="${ansTop + 3.9}" text-anchor="middle" font-size="2.8" font-weight="700" fill="#555">${L[k]}</text>`);
      for (let row = 0; row < t.rows; row++) if (row % 2 === 1 && c * t.rows + row < onPage)
        o.push(`<rect x="${x + 0.5}" y="${t.top + t.ra + row * t.pitch - t.pitch / 2}" width="${w - 1}" height="${t.pitch}" fill="${T.tint}"/>`);
    }
    const fa = fill.answers;
    for (let q = 1; q <= onPage; q++) {
      const ps = t.a.filter(p => p[0] === q), Q = off + q;
      o.push(`<text x="${ps[0][2] - t.ra - 1.6}" y="${ps[0][3] + 1.15}" text-anchor="end" font-size="${Q > 99 ? 2.7 : 3.1}" font-weight="700" fill="#444">${num(Q)}</text>`);
      ps.forEach(([, k, x, y]) => bubble(x, y, t.ra, L[k], 2.8, fa && fa[Q - 1] === k));
    }
    // ---- footer ----
    const code = `${t.totalQ || t.nQ}-${t.nOpt}-${t.rollDigits}-${t.sets.length}${t.codeDigits ? '-' + t.codeDigits : ''}${t.mobile ? '-M' : ''}`;
    o.push(`<text x="105" y="289.8" text-anchor="middle" font-size="2.6" fill="#777">${esc(D.footer || '')}${D.footer ? '   ·   ' : ''}শিট ${code}${t.pages > 1 ? `   ·   পাতা ${num(page + 1)}/${num(t.pages)}` : ''}</text>`);
    o.push('</svg>');
    return o.join('');
  }

  // write-in boxes; the mobile-number sheet has bubbles for the number, so no written mobile box and at most 4 boxes in one row
  function fieldList(D, mobile) {
    const fl = (D.fields || []).filter(k => !mobile || k !== 'mobile').map(k => FIELDS[k]).filter(Boolean).concat(String(D.extra || '').split(',').map(x => x.trim()).filter(Boolean));
    return fl.slice(0, mobile ? 4 : 6);
  }
  function nameBox(D) {
    D = Object.assign({}, DEFAULT_DESIGN, D || {});
    const fl = fieldList(D, false);
    const i = fl.indexOf(FIELDS.name); if (i < 0) return null;
    const perRow = fl.length <= 3 ? fl.length : Math.ceil(fl.length / 2), rowsN = Math.ceil(fl.length / perRow);
    const fw = (170 - (perRow - 1) * 3) / perRow, fh = 7, fy0 = rowsN === 1 ? 41.5 : 37;
    return { x: 20 + (i % perRow) * (fw + 3), y: fy0 + Math.floor(i / perRow) * (fh + 2), w: fw, h: fh };
  }
  window.SHEET = { layout, paged, svg, nameBox, LABELS, THEMES, FIELDS, DEFAULT_DESIGN, bn };
})();
