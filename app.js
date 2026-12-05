// OMR checker app: exams, custom sheets, phone scanning, grading, results. All data stays on this device (IndexedDB).
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const main = $('main');
  const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const bn = SHEET.bn;
  const num = v => bn(Math.round(v * 100) / 100);
  const normRoll = r => String(r == null ? '' : r).trim().replace(/^0+(?=\d)/, '');
  function toast(m, ms) { const t = $('toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => t.style.display = 'none', ms || 2500); }

  const DEF = { design: null, lang: 'bn', nQ: 30, nOpt: 4, rollDigits: 6, nSets: 0, codeDigits: 0,
    mark: 1, neg: 0, invalidWrong: true, keepImg: true, autoSave: true };
  let S = Object.assign({}, DEF);

  // ---------- grading ----------
  function grade(exam, answers, set) {
    const key = (exam.keys || {})[set || 0] || [];
    let c = 0, w = 0, b = 0, inv = 0, nKey = 0;
    answers.forEach((a, i) => {
      const k = key[i]; if (k == null || k < 0) return; nKey++;
      if (a === k) c++;
      else if (a === -1) b++;
      else if (a < -1) { inv++; if (exam.invalidWrong) w++; else b++; }
      else w++;
    });
    const score = Math.round((c * exam.mark - w * exam.neg) * 100) / 100;
    return { correct: c, wrong: w, blank: b, invalid: inv, nKey, score, full: Math.round(nKey * exam.mark * 100) / 100 };
  }
  const setName = (exam, i) => exam.sets.length ? exam.sets[i] : '';
  const tplOf = exam => SHEET.layout({ nQ: exam.nQ, nOpt: exam.nOpt, rollDigits: exam.rollDigits, sets: exam.sets, codeDigits: exam.codeDigits || 0, lang: exam.lang });
  const design = () => Object.assign({}, SHEET.DEFAULT_DESIGN, S.design || {});
  // the reader returns roll and code digit columns together, in its own column order: split them back
  function splitDigits(tpl, res) {
    const order = [...new Set(tpl.r.map(p => p[0]))].sort(), at = c => res.rollDigits[order.indexOf(c)];
    const roll = Array.from({ length: tpl.rollDigits }, (_, c) => at(c)), code = Array.from({ length: tpl.codeDigits }, (_, c) => at(tpl.rollDigits + c));
    const ok = a => a.every(d => typeof d === 'number');
    return { roll, code, rollStr: ok(roll) ? roll.join('') : null, codeStr: ok(code) ? code.join('') : null };
  }
  const optLab = (exam, k) => (SHEET.LABELS[exam.lang] || SHEET.LABELS.bn)[k];

  // ---------- routing ----------
  const routes = [];
  const route = (re, fn) => routes.push([re, fn]);
  async function go() {
    const h = location.hash.slice(1) || '/';
    for (const [re, fn] of routes) { const m = h.match(re); if (m) {
      document.querySelectorAll('nav.bottom a').forEach(a => a.classList.toggle('on', h === '/' ? a.dataset.n === 'exams' : h.startsWith('/' + a.dataset.n) || (a.dataset.n === 'exams' && h.startsWith('/exam'))));
      window.scrollTo(0, 0);
      try { await fn(...m.slice(1)); } catch (e) { console.error(e); main.innerHTML = `<div class="card probs bad">সমস্যা: ${esc(e.message)}</div>`; }
      return; } }
    location.hash = '#/';
  }
  function head(title, back) {
    $('title').textContent = title;
    $('back').classList.toggle('hide', !back);
    $('back').onclick = () => { location.hash = back; };
  }
  window.addEventListener('hashchange', go);

  // ---------- exams list ----------
  route(/^\/$/, async () => {
    head(design().title || 'OMR চেকার');
    const [exams, results, batches] = await Promise.all([DB.all('exams'), DB.all('results'), DB.all('batches')]);
    const cnt = {}; results.forEach(r => cnt[r.examId] = (cnt[r.examId] || 0) + 1);
    const bname = id => (batches.find(b => b.id === id) || {}).name || 'সব ব্যাচ';
    exams.sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.created - a.created);
    main.innerHTML = `<a class="btn big" href="#/exam-new">+ নতুন পরীক্ষা</a><div style="height:12px"></div>
      <div class="card list">${exams.length ? exams.map(e => `<div class="item" data-id="${e.id}"><div class="grow"><b>${esc(e.name)}</b>
      <div class="mut">${esc(e.subject || '')} · ${esc(bname(e.batchId))} · ${esc(e.date || '')} · ${bn(e.nQ)} প্রশ্ন</div></div>
      <span class="pill ${cnt[e.id] ? 'ok' : ''}">${bn(cnt[e.id] || 0)} খাতা</span></div>`).join('')
      : '<div class="empty">এখনো কোনো পরীক্ষা নেই।<br>"নতুন পরীক্ষা" চেপে শুরু করো।</div>'}</div>`;
    main.querySelectorAll('.item').forEach(el => el.onclick = () => location.hash = '#/exam/' + el.dataset.id + '/scan');
  });

  // ---------- exam form ----------
  route(/^\/exam-new$/, () => examForm(null));
  route(/^\/exam\/([^/]+)\/edit$/, async id => examForm(await DB.get('exams', id)));
  async function examForm(ex) {
    const batches = await DB.all('batches');
    const isNew = !ex;
    const results = isNew ? [] : await DB.by('results', 'exam', ex.id);
    const locked = results.length > 0;
    ex = ex || { name: '', subject: '', batchId: '', date: new Date().toISOString().slice(0, 10), nQ: S.nQ, nOpt: S.nOpt, rollDigits: S.rollDigits,
      sets: S.nSets ? ['ক', 'খ', 'গ', 'ঘ', 'ঙ', 'চ'].slice(0, S.nSets) : [], lang: S.lang, mark: S.mark, neg: S.neg, invalidWrong: S.invalidWrong, codeDigits: S.codeDigits || 0, code: '', keys: {} };
    head(isNew ? 'নতুন পরীক্ষা' : 'পরীক্ষা সম্পাদনা', isNew ? '#/' : `#/exam/${ex.id}/scan`);
    main.innerHTML = `<div class="card">
      <label>পরীক্ষার নাম</label><input id="f_name" value="${esc(ex.name)}" placeholder="যেমন: সাপ্তাহিক পরীক্ষা ১২">
      <div class="row"><div><label>বিষয়</label><input id="f_subject" value="${esc(ex.subject)}" placeholder="যেমন: রসায়ন"></div>
      <div><label>তারিখ</label><input id="f_date" type="date" value="${esc(ex.date)}"></div></div>
      <label>ব্যাচ</label><select id="f_batch"><option value="">সব ব্যাচ</option>${batches.map(b => `<option value="${b.id}" ${b.id === ex.batchId ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select>
      </div><div class="card"><h3>OMR শিট</h3>${locked ? '<div class="probs">এই পরীক্ষার খাতা স্ক্যান হয়ে গেছে, তাই শিটের মাপ আর বদলানো যাবে না।</div>' : ''}
      <div class="row"><div><label>প্রশ্ন সংখ্যা (১–১০০)</label><input id="f_nQ" type="number" min="1" max="100" value="${ex.nQ}"></div>
      <div><label>প্রতি প্রশ্নে অপশন</label><select id="f_nOpt">${[2, 3, 4, 5, 6].map(n => `<option ${n === ex.nOpt ? 'selected' : ''}>${n}</option>`).join('')}</select></div></div>
      <div class="row"><div><label>রোল নম্বরের ঘর</label><select id="f_roll">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<option ${n === ex.rollDigits ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div><label>সেট (প্রশ্নের সেট কোড)</label><select id="f_sets">${[0, 2, 3, 4, 5, 6].map(n => `<option value="${n}" ${n === ex.sets.length ? 'selected' : ''}>${n ? n + 'টি সেট' : 'সেট নেই'}</option>`).join('')}</select></div></div>
      <div class="row"><div><label>অপশনের অক্ষর</label><select id="f_lang"><option value="bn" ${ex.lang === 'bn' ? 'selected' : ''}>ক খ গ ঘ</option><option value="en" ${ex.lang === 'en' ? 'selected' : ''}>A B C D</option></select></div>
      </div>
      <div class="row"><div><label>${esc(design().codeLabel || 'কোড')} এর ঘর (০ = নেই)</label><select id="f_cd">${[0, 1, 2, 3, 4].map(n => `<option ${n === (ex.codeDigits || 0) ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div><label>এই পরীক্ষার ${esc(design().codeLabel || 'কোড')} (মিলিয়ে দেখা হবে)</label><input id="f_code" inputmode="numeric" value="${esc(ex.code || '')}" placeholder="যেমন: 17"></div></div>
      <p class="mut">শিটের রং, লোগো, শিরোনাম, কোন ঘর থাকবে, এসব <a href="#/design">শিট ডিজাইন</a> থেকে বদলাও।</p>
      </div><div class="card"><h3>নম্বর</h3>
      <div class="row"><div><label>প্রতি সঠিক উত্তরে</label><input id="f_mark" type="number" step="0.01" value="${ex.mark}"></div>
      <div><label>প্রতি ভুল উত্তরে কাটা যাবে</label><input id="f_neg" type="number" step="0.01" min="0" value="${ex.neg}"></div></div>
      <div class="chk"><input type="checkbox" id="f_inv" ${ex.invalidWrong ? 'checked' : ''}><span>একাধিক বা অস্পষ্ট দাগ ভুল হিসেবে ধরা হবে</span></div>
      </div><button class="big" id="f_save">${isNew ? 'পরীক্ষা তৈরি করো' : 'সেভ করো'}</button>
      ${isNew ? '' : '<button class="big btnr" id="f_del">পরীক্ষা মুছে ফেলো</button>'}`;
    if (locked) ['f_nQ', 'f_nOpt', 'f_roll', 'f_sets', 'f_lang', 'f_cd'].forEach(i => $(i).disabled = true);
    $('f_save').onclick = async () => {
      const name = $('f_name').value.trim(); if (!name) return toast('পরীক্ষার নাম লেখো');
      const nQ = +$('f_nQ').value, nOpt = +$('f_nOpt').value, nSets = +$('f_sets').value, lang = $('f_lang').value;
      if (!(nQ >= 1 && nQ <= 100)) return toast('প্রশ্ন সংখ্যা ১ থেকে ১০০ এর মধ্যে দাও');
      const L = SHEET.LABELS[lang];
      const e = Object.assign({}, ex, { id: ex.id || DB.uid(), created: ex.created || Date.now(), name, subject: $('f_subject').value.trim(), date: $('f_date').value,
        batchId: $('f_batch').value, nQ, nOpt, rollDigits: +$('f_roll').value, sets: locked ? ex.sets : L.slice(0, nSets), lang, codeDigits: +$('f_cd').value, code: $('f_code').value.trim(),
        mark: +$('f_mark').value || 0, neg: Math.abs(+$('f_neg').value || 0), invalidWrong: $('f_inv').checked });
      if (e.code && (!/^\d+$/.test(e.code) || e.code.length > e.codeDigits)) return toast(`কোড হবে সর্বোচ্চ ${bn(e.codeDigits)} অঙ্কের সংখ্যা`, 4000);
      if (e.code) e.code = e.code.padStart(e.codeDigits, '0');
      try { tplOf(e); } catch (err) { return toast(err.message, 4000); }
      // trim keys to the new size
      const keys = {}; for (let s = 0; s < Math.max(1, e.sets.length); s++) keys[s] = Array.from({ length: nQ }, (_, i) => { const k = ((ex.keys || {})[s] || [])[i]; return k != null && k < nOpt ? k : null; });
      e.keys = keys;
      await DB.put('exams', e);
      if (!isNew) await regrade(e);
      toast('সেভ হয়েছে');
      location.hash = isNew ? `#/exam/${e.id}/key` : `#/exam/${e.id}/scan`;
    };
    if (!isNew) $('f_del').onclick = async () => {
      if (!confirm(`"${ex.name}" আর এর ${results.length}টি খাতার ফলাফল মুছে যাবে। নিশ্চিত?`)) return;
      for (const r of results) await DB.del('results', r.id);
      await DB.del('exams', ex.id); toast('মুছে ফেলা হয়েছে'); location.hash = '#/';
    };
  }
  async function regrade(exam) {
    const rs = await DB.by('results', 'exam', exam.id);
    rs.forEach(r => Object.assign(r, grade(exam, r.answers, r.set)));
    if (rs.length) await DB.putMany('results', rs);
  }

  // ---------- exam page with tabs ----------
  const TABS = [['scan', 'স্ক্যান'], ['results', 'রেজাল্ট'], ['key', 'উত্তরপত্র'], ['sheet', 'শিট প্রিন্ট'], ['edit', 'সেটিংস']];
  route(/^\/exam\/([^/]+)\/(scan|results|key|sheet)$/, async (id, tab) => {
    const exam = await DB.get('exams', id); if (!exam) { location.hash = '#/'; return; }
    head(exam.name, '#/');
    main.innerHTML = `<div class="tabs noprint">${TABS.map(([k, t]) => `<a href="#/exam/${id}/${k}" class="${k === tab ? 'on' : ''}">${t}</a>`).join('')}</div><div id="tab"></div>`;
    await ({ scan: scanTab, results: resultsTab, key: keyTab, sheet: sheetTab })[tab](exam, $('tab'));
  });

  // ---------- answer key ----------
  function keyMissing(exam) {
    const out = [];
    for (let s = 0; s < Math.max(1, exam.sets.length); s++) { const k = (exam.keys || {})[s] || []; const n = k.filter(v => v != null && v >= 0).length; if (n < exam.nQ) out.push([s, exam.nQ - n]); }
    return out;
  }
  async function keyTab(exam, el) {
    let set = 0;
    const render = () => {
      const key = exam.keys[set] = exam.keys[set] || Array(exam.nQ).fill(null);
      el.innerHTML = `<div class="card">${exam.sets.length ? `<div class="tabs">${exam.sets.map((s, i) => `<a href="javascript:" data-s="${i}" class="${i === set ? 'on' : ''}">সেট ${esc(s)}</a>`).join('')}</div>` : ''}
        <p class="mut">প্রতিটি প্রশ্নের সঠিক উত্তরে চাপ দাও। আবার চাপলে উঠে যাবে। কোনো প্রশ্ন বাতিল করতে চাইলে খালি রাখো, সেটার নম্বর গোনা হবে না।</p>
        <div class="keygrid">${key.map((k, i) => `<div class="kq"><b>${bn(i + 1)}</b>${Array.from({ length: exam.nOpt }, (_, o) => `<button class="op ${k === o ? 'on' : ''}" data-q="${i}" data-o="${o}">${optLab(exam, o)}</button>`).join('')}</div>`).join('')}</div>
        <label>দ্রুত লেখা: সব উত্তর পরপর লেখো (যেমন ${exam.lang === 'en' ? 'ABCDA…' : 'কখগঘক… বা ABCD…'}), খালি রাখতে - দাও</label>
        <textarea id="k_txt">${key.map(k => k == null ? '-' : optLab(exam, k)).join('')}</textarea>
        <div class="row" style="margin-top:8px"><button class="btn2" id="k_apply">লেখা থেকে বসাও</button><button class="btn2" id="k_scan">উত্তর দেওয়া শিট স্ক্যান করে বসাও</button></div>
        </div><button class="big" id="k_save">উত্তরপত্র সেভ করো</button>`;
      el.querySelectorAll('[data-s]').forEach(a => a.onclick = () => { set = +a.dataset.s; render(); });
      el.querySelectorAll('.op').forEach(b => b.onclick = () => {
        const q = +b.dataset.q, o = +b.dataset.o; key[q] = key[q] === o ? null : o;
        b.parentNode.querySelectorAll('.op').forEach(x => x.classList.toggle('on', key[q] === +x.dataset.o));
      });
      $('k_apply').onclick = () => {
        const map = {}; ['bn', 'en'].forEach(l => SHEET.LABELS[l].forEach((c, i) => { map[c] = i; map[c.toLowerCase()] = i; }));
        '123456'.split('').forEach((c, i) => map[c] = i); '১২৩৪৫৬'.split('').forEach((c, i) => map[c] = i);
        const chars = [...$('k_txt').value.replace(/[\s,;|.]/g, '')];
        let bad = 0;
        for (let i = 0; i < exam.nQ; i++) { const c = chars[i]; if (c == null || c === '-' || c === '_' || c === '0') key[i] = null; else if (map[c] != null && map[c] < exam.nOpt) key[i] = map[c]; else { key[i] = null; bad++; } }
        render(); toast(bad ? `${bn(bad)}টি অক্ষর চেনা যায়নি` : 'বসানো হয়েছে');
      };
      $('k_scan').onclick = () => pickImages(false, async files => {
        const tpl = tplOf(exam), img = await loadImg(files[0]), res = OMR.read(img, tpl);
        if (!res.ok) return toast(readErr(res), 4000);
        res.answers.forEach((a, i) => key[i] = a >= 0 ? a : null);
        if (exam.sets.length && res.set != null) set = res.set, exam.keys[set] = key.slice();
        render(); toast('শিট থেকে উত্তর বসানো হয়েছে, মিলিয়ে দেখে সেভ করো', 4000);
      });
      $('k_save').onclick = async () => { await DB.put('exams', exam); await regrade(exam); toast('উত্তরপত্র সেভ হয়েছে');
        const miss = keyMissing(exam); if (!miss.length) location.hash = `#/exam/${exam.id}/sheet`; };
    };
    render();
  }

  // ---------- sheet preview / print ----------
  async function sheetTab(exam, el) {
    const tpl = tplOf(exam), D = design(), examLine = [exam.name, exam.subject].filter(Boolean).join(' · ');
    const fill = exam.code ? { code: exam.code } : {};
    const students = (await DB.all('students')).filter(s => !exam.batchId || s.batchId === exam.batchId).sort((a, b) => (+a.roll || 0) - (+b.roll || 0));
    el.innerHTML = `<div class="card"><p class="mut">A4 কাগজে, "Scale 100%" / "Actual size" দিয়ে প্রিন্ট করো। একটা প্রিন্ট করে ফটোকপিও করা যায়। ${D.color === 'gray' ? 'সাদা-কালো প্রিন্টারে চলবে।' : 'রঙিন প্রিন্ট বা প্রেসের জন্য। সাদা-কালো প্রিন্টারে প্রিন্ট করলে শিট ডিজাইনে রং "ধূসর" করো।'}${exam.code ? ` ${esc(D.codeLabel)} ${esc(exam.code)} আগে থেকেই ভরাট করা থাকবে।` : ''}</p>
      <div class="row"><button id="p_blank">খালি শিট প্রিন্ট</button><button class="btn2" id="p_roll" ${students.length ? '' : 'disabled'}>প্রতি ছাত্রের রোল ভরাট করা শিট (${bn(students.length)}টি)</button><a class="btn btn2" href="#/design">ডিজাইন বদলাও</a></div></div>
      <div class="sheetprev">${SHEET.svg(tpl, D, { exam: examLine, fill })}</div>`;
    $('p_blank').onclick = () => printPages([SHEET.svg(tpl, D, { exam: examLine, fill })]);
    $('p_roll').onclick = () => printPages(students.map(s => {
      const r = normRoll(s.roll).padStart(exam.rollDigits, '0');
      if (r.length > exam.rollDigits) return null;
      return SHEET.svg(tpl, D, { exam: examLine + ' — ' + s.name, fill: Object.assign({ roll: r }, fill) });
    }).filter(Boolean));
  }
  function printPages(svgs) {
    const w = window.open('', '_blank'); if (!w) return toast('পপ-আপ বন্ধ আছে, ব্রাউজারে অনুমতি দাও');
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>OMR Sheet</title><link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Bengali:wght@400;700&display=swap" rel="stylesheet">
      <style>@page{size:A4;margin:0}body{margin:0}.pg{width:210mm;height:297mm;page-break-after:always;overflow:hidden}.pg:last-child{page-break-after:auto}svg{display:block}</style></head>
      <body>${svgs.map(s => `<div class="pg">${s}</div>`).join('')}<script>document.fonts.ready.then(()=>setTimeout(()=>print(),400))<\/script></body></html>`);
    w.document.close();
  }

  // ---------- scanning ----------
  function pickImages(multi, cb) {
    const inp = multi ? $('gal') : $('cam');
    inp.onchange = () => { const f = [...inp.files]; inp.value = ''; if (f.length) cb(f); };
    inp.click();
  }
  function loadImg(file) {
    return new Promise((res, rej) => { const u = URL.createObjectURL(file), i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('ছবি খোলা যায়নি')); i.src = u; });
  }
  function readErr(res) {
    if (res.err === 'small') return 'শিট ছবিতে অনেক ছোট এসেছে। আরেকটু কাছ থেকে তোলো।';
    return 'শিটের চার কোণের কালো ঘর খুঁজে পাওয়া যায়নি। পুরো শিট যেন ছবিতে আসে, আলো ভালো থাকে, আর ক্যামেরা সোজা থাকে।';
  }
  const WHY = { empty: 'ভরাট করা হয়নি', multi: 'একাধিক বৃত্ত ভরাট', partial: 'বৃত্ত পুরো ভরাট হয়নি' };

  async function scanTab(exam, el) {
    const miss = keyMissing(exam);
    const tpl = tplOf(exam);
    const students = (await DB.all('students')).filter(s => !exam.batchId || s.batchId === exam.batchId);
    const byRoll = new Map(students.map(s => [normRoll(s.roll), s]));
    const done = await DB.by('results', 'exam', exam.id);
    const doneRoll = new Map(done.map(r => [normRoll(r.roll), r]));
    const queue = [];
    el.innerHTML = `${miss.length ? `<div class="probs bad">উত্তরপত্রে ${miss.map(([s, n]) => (exam.sets.length ? 'সেট ' + exam.sets[s] + ': ' : '') + bn(n) + 'টি প্রশ্নের উত্তর নেই').join(', ')}। <a href="#/exam/${exam.id}/key">উত্তরপত্র ঠিক করো</a></div>` : ''}
      <div class="card"><div class="row"><button class="big" id="s_cam">📷 ক্যামেরায় খাতা স্ক্যান</button><button class="big btn2" id="s_gal">🖼️ একসাথে অনেক ছবি</button></div>
      <div class="chk"><input type="checkbox" id="s_auto" ${S.autoSave ? 'checked' : ''}><span>কোনো সমস্যা না থাকলে সরাসরি সেভ হবে</span></div>
      <p class="mut">টিপস: খাতা সমতল জায়গায় রাখো, চার কোণের কালো ঘর যেন ছবিতে থাকে, ছায়া যেন না পড়ে। এখন পর্যন্ত ${bn(done.length)}টি খাতা দেখা হয়েছে${students.length ? ` (মোট ছাত্র ${bn(students.length)})` : ''}।</p></div>
      <div id="s_out"></div>`;
    $('s_auto').onchange = async () => { S.autoSave = $('s_auto').checked; await DB.setKV('settings', S); };
    const out = $('s_out');
    const run = async files => {
      for (const f of files) {
        const card = document.createElement('div'); card.className = 'card'; card.innerHTML = `<div class="mut">${esc(f.name || 'ছবি')} পড়া হচ্ছে…</div>`;
        out.prepend(card);
        await new Promise(r => setTimeout(r, 30));
        try { await processOne(f, card); } catch (e) { console.error(e); card.innerHTML = `<div class="probs bad">${esc(e.message)}</div>`; }
      }
    };
    $('s_cam').onclick = () => pickImages(false, run);
    $('s_gal').onclick = () => pickImages(true, run);

    async function processOne(file, card) {
      const img = await loadImg(file);
      const res = OMR.read(img, tpl);
      if (!res.ok) { card.innerHTML = `<div class="probs bad">${esc(file.name || '')}: ${readErr(res)}</div>`; return; }
      const dg = splitDigits(tpl, res);
      const r = { id: DB.uid(), examId: exam.id, roll: dg.rollStr || '', set: exam.sets.length ? res.set : 0, answers: res.answers.slice(), at: Date.now() };
      const issues = [], warns = [];
      dg.roll.forEach((d, i) => { if (typeof d !== 'number') issues.push(`রোলের ${bn(i + 1)} নম্বর ঘরে ${WHY[d]}`); });
      const cl = design().codeLabel || 'কোড';
      dg.code.forEach((d, i) => { if (typeof d !== 'number') issues.push(`${cl}-এর ${bn(i + 1)} নম্বর ঘরে ${WHY[d]}`); });
      if (exam.code && dg.codeStr && dg.codeStr !== exam.code) issues.push(`এই খাতায় ${cl} ${dg.codeStr}, কিন্তু এই পরীক্ষার ${cl} ${exam.code}। অন্য পরীক্ষার খাতা কিনা দেখো।`);
      if (exam.sets.length && res.set == null) issues.push(`সেট কোড: ${WHY[res.setDigit] || 'পড়া যায়নি'}`);
      const qList = (arr, t) => { if (arr.length) warns.push(`${t}: প্রশ্ন ${arr.map(bn).join(', ')}`); };
      qList(res.answers.map((a, i) => a === -2 ? i + 1 : 0).filter(Boolean), 'একাধিক উত্তর');
      qList(res.partial, 'অস্পষ্ট দাগ');
      qList(res.outside, 'দাগ বৃত্তের বাইরে');
      let canvas = OMR.rectify(res, tpl, (exam.keys || {})[r.set || 0]);
      r.img = S.keepImg ? shrink(canvas, 2.5 / 4) : '';
      const view = () => {
        const st = byRoll.get(normRoll(r.roll)), prev = doneRoll.get(normRoll(r.roll));
        const g = grade(exam, r.answers, r.set);
        const probs = issues.slice();
        if (r.roll && !st && students.length) probs.push(`রোল ${r.roll} ছাত্রের তালিকায় নেই`);
        if (prev && prev.id !== r.id) probs.push(`রোল ${r.roll} এর খাতা আগেই সেভ আছে। সেভ করলে আগেরটা বদলে যাবে।`);
        card.innerHTML = `<div class="row" style="align-items:flex-start"><div style="flex:1 1 200px">
          <div class="score">${num(g.score)} <span class="mut">/ ${num(g.full)}</span></div>
          <div>রোল: <input id="rr" value="${esc(r.roll)}" style="width:130px;display:inline-block"> ${st ? `<b>${esc(st.name)}</b>` : ''}</div>
          ${exam.sets.length ? `<div style="margin-top:6px">সেট: <select id="rs" style="width:90px;display:inline-block">${exam.sets.map((s, i) => `<option value="${i}" ${r.set === i ? 'selected' : ''}>${esc(s)}</option>`).join('')}${r.set == null ? '<option selected value="">?</option>' : ''}</select></div>` : ''}
          <div class="mut" style="margin-top:6px">সঠিক ${bn(g.correct)} · ভুল ${bn(g.wrong)} · খালি ${bn(g.blank)}${g.invalid ? ' · অস্পষ্ট ' + bn(g.invalid) : ''}</div>
          ${probs.length ? `<div class="probs bad">${probs.map(esc).join('<br>')}</div>` : ''}${warns.length ? `<div class="probs">${warns.map(esc).join('<br>')}</div>` : ''}
          <div class="row" style="margin-top:8px"><button class="btnok" id="sv">সেভ</button><button class="btn2" id="ed">উত্তর ঠিক করো</button><button class="btnr" id="dc">বাদ দাও</button></div>
          </div><div style="flex:1 1 240px"><img class="scanimg" src="${canvas.toDataURL('image/jpeg', 0.7)}"></div></div><div id="edbox"></div>`;
        card.querySelector('#rr').onchange = e => { r.roll = e.target.value.trim(); issues.splice(0, issues.length, ...issues.filter(x => !x.startsWith('রোলের'))); view(); };
        const rs = card.querySelector('#rs'); if (rs) rs.onchange = e => { r.set = e.target.value === '' ? null : +e.target.value; issues.splice(0, issues.length, ...issues.filter(x => !x.startsWith('সেট'))); canvas = OMR.rectify(res, tpl, exam.keys[r.set || 0]); view(); };
        card.querySelector('#dc').onclick = () => card.remove();
        card.querySelector('#ed').onclick = () => answerEditor(exam, r, card.querySelector('#edbox'), view);
        card.querySelector('#sv').onclick = () => save(true);
        return probs.length;
      };
      const save = async manual => {
        if (!r.roll) return toast('রোল নম্বর দাও');
        if (exam.sets.length && r.set == null) return toast('সেট বেছে নাও');
        const prev = doneRoll.get(normRoll(r.roll));
        if (prev && prev.id !== r.id) { r.id = prev.id; }
        const st = byRoll.get(normRoll(r.roll));
        Object.assign(r, grade(exam, r.answers, r.set), { name: st ? st.name : (prev && prev.name) || '', studentId: st ? st.id : '' });
        await DB.put('results', r); doneRoll.set(normRoll(r.roll), r);
        card.innerHTML = `<div class="row"><div class="grow"><b>রোল ${esc(r.roll)}</b> ${esc(r.name)} ${exam.sets.length ? '· সেট ' + esc(exam.sets[r.set]) : ''}</div><span class="pill ok">${num(r.score)} নম্বর · সেভ হয়েছে</span></div>`;
        if (manual) toast('সেভ হয়েছে');
      };
      const nProb = view();
      if ($('s_auto') && $('s_auto').checked && !nProb && !warns.length && !miss.length) await save(false);
    }
  }
  function shrink(canvas, f) {
    const c = document.createElement('canvas'); c.width = Math.round(canvas.width * f); c.height = Math.round(canvas.height * f);
    c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.6);
  }
  function answerEditor(exam, r, box, after) {
    const key = (exam.keys || {})[r.set || 0] || [];
    const ACode = { '-2': 'একাধিক', '-3': 'অস্পষ্ট', '-4': 'বাইরে' };
    box.innerHTML = `<p class="mut">ছাত্রের দাগ ঠিকমতো পড়া না হলে এখানে ঠিক করো। নীল বর্ডার = সঠিক উত্তর।</p><div class="keygrid">${r.answers.map((a, i) => `<div class="kq ${a < -1 ? 'flag' : ''}" title="${ACode[a] || ''}"><b>${bn(i + 1)}</b>${Array.from({ length: exam.nOpt }, (_, o) =>
      `<button class="op ${a === o ? (key[i] === o ? 'good' : 'wrong') : ''} ${key[i] === o ? 'key' : ''}" data-q="${i}" data-o="${o}">${optLab(exam, o)}</button>`).join('')}</div>`).join('')}</div>
      <button class="big btn2" id="edok">ঠিক আছে</button>`;
    box.querySelectorAll('.op').forEach(b => b.onclick = () => { const q = +b.dataset.q, o = +b.dataset.o; r.answers[q] = r.answers[q] === o ? -1 : o; r.edited = true; answerEditor(exam, r, box, after); });
    box.querySelector('#edok').onclick = () => { box.innerHTML = ''; after(); };
  }

  // ---------- results ----------
  async function resultsTab(exam, el) {
    const rs = await DB.by('results', 'exam', exam.id);
    const students = (await DB.all('students')).filter(s => !exam.batchId || s.batchId === exam.batchId);
    rs.sort((a, b) => b.score - a.score || (+a.roll || 0) - (+b.roll || 0));
    let rank = 0, last = null; rs.forEach((r, i) => { if (r.score !== last) { rank = i + 1; last = r.score; } r.rank = rank; });
    if (!rs.length) { el.innerHTML = '<div class="card empty">এখনো কোনো খাতা স্ক্যান হয়নি।</div>'; return; }
    const sc = rs.map(r => r.score), avg = sc.reduce((a, b) => a + b, 0) / sc.length;
    const seen = new Set(rs.map(r => normRoll(r.roll))), absent = students.filter(s => !seen.has(normRoll(s.roll)));
    // per question analysis
    const qa = Array.from({ length: exam.nQ }, (_, i) => { let c = 0, n = 0; rs.forEach(r => { const k = ((exam.keys || {})[r.set || 0] || [])[i]; if (k == null) return; n++; if (r.answers[i] === k) c++; }); return n ? c / n : null; });
    el.innerHTML = `<div class="card"><div class="stat"><div><b>${bn(rs.length)}</b>খাতা</div><div><b>${num(Math.max(...sc))}</b>সর্বোচ্চ</div><div><b>${num(avg)}</b>গড়</div><div><b>${num(Math.min(...sc))}</b>সর্বনিম্ন</div><div><b>${num(rs[0].full)}</b>পূর্ণমান</div></div>
      <div class="row noprint" style="margin-top:10px"><button id="r_csv">Excel (CSV) ডাউনলোড</button><button class="btn2" id="r_print">মেধাতালিকা প্রিন্ট</button></div></div>
      <div class="card"><h3>মেধাতালিকা</h3><div class="scroll"><table><tr><th>মেধা</th><th>রোল</th><th>নাম</th>${exam.sets.length ? '<th>সেট</th>' : ''}<th class="n">সঠিক</th><th class="n">ভুল</th><th class="n">খালি</th><th class="n">নম্বর</th></tr>
      ${rs.map(r => `<tr data-id="${r.id}" style="cursor:pointer"><td>${bn(r.rank)}</td><td>${esc(r.roll)}</td><td>${esc(r.name)}</td>${exam.sets.length ? `<td>${esc(exam.sets[r.set] || '')}</td>` : ''}<td class="n">${bn(r.correct)}</td><td class="n">${bn(r.wrong)}</td><td class="n">${bn(r.blank)}</td><td class="n"><b>${num(r.score)}</b></td></tr>`).join('')}</table></div></div>
      ${absent.length ? `<div class="card"><h3>অনুপস্থিত / খাতা স্ক্যান হয়নি (${bn(absent.length)})</h3><div class="mut">${absent.map(s => esc(s.roll + ' ' + s.name)).join(', ')}</div></div>` : ''}
      <div class="card noprint"><h3>প্রশ্নভিত্তিক বিশ্লেষণ</h3><p class="mut">কত শতাংশ ছাত্র সঠিক করেছে। কম হলে সেই টপিক আবার পড়ানো দরকার।</p>
      <div class="keygrid">${qa.map((p, i) => `<div class="kq"><b>${bn(i + 1)}</b><div class="bar" style="flex:1"><i style="width:${p == null ? 0 : Math.round(p * 100)}%;background:${p == null ? '#ccc' : p < 0.4 ? 'var(--bad)' : p < 0.7 ? 'var(--warn)' : 'var(--ok)'}"></i></div><span class="mut" style="width:38px;text-align:right">${p == null ? '–' : bn(Math.round(p * 100)) + '%'}</span></div>`).join('')}</div></div>`;
    el.querySelectorAll('tr[data-id]').forEach(tr => tr.onclick = () => location.hash = `#/result/${tr.dataset.id}`);
    $('r_print').onclick = () => print();
    $('r_csv').onclick = () => {
      const L = q => q;
      const head = ['মেধা', 'রোল', 'নাম'].concat(exam.sets.length ? ['সেট'] : [], ['সঠিক', 'ভুল', 'খালি', 'নম্বর'], Array.from({ length: exam.nQ }, (_, i) => 'প্র' + (i + 1)));
      const ans = a => a >= 0 ? optLab(exam, a) : a === -1 ? '' : '*';
      const rows = rs.map(r => [r.rank, r.roll, r.name].concat(exam.sets.length ? [exam.sets[r.set] || ''] : [], [r.correct, r.wrong, r.blank, r.score], r.answers.map(ans)));
      absent.forEach(s => rows.push(['অনুপস্থিত', s.roll, s.name]));
      const csv = '﻿' + [head].concat(rows).map(row => row.map(v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
      download(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${exam.name} রেজাল্ট.csv`.replace(/[\\/:*?"<>|]/g, '_'));
      void L;
    };
  }
  function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }

  route(/^\/result\/([^/]+)$/, async id => {
    const r = await DB.get('results', id); if (!r) { location.hash = '#/'; return; }
    const exam = await DB.get('exams', r.examId);
    head(`রোল ${r.roll}`, `#/exam/${exam.id}/results`);
    const render = () => {
      Object.assign(r, grade(exam, r.answers, r.set));
      main.innerHTML = `<div class="card"><div class="score">${num(r.score)} <span class="mut">/ ${num(r.full)}</span></div><div><b>${esc(r.name)}</b> · রোল ${esc(r.roll)} ${exam.sets.length ? '· সেট ' + esc(exam.sets[r.set]) : ''}</div>
        <div class="mut">সঠিক ${bn(r.correct)} · ভুল ${bn(r.wrong)} · খালি ${bn(r.blank)} · ${esc(exam.name)}</div>${r.edited ? '<div class="mut">হাতে সংশোধন করা হয়েছে</div>' : ''}</div>
        <div class="card" id="edbox"></div>
        ${r.img ? `<div class="card"><img class="scanimg" src="${r.img}"></div>` : ''}
        <div class="row"><button class="btnok" id="sv">পরিবর্তন সেভ করো</button><button class="btnr" id="dl">এই খাতা মুছে ফেলো</button></div>`;
      answerEditor(exam, r, $('edbox'), render);
      $('edbox').querySelector('#edok').remove();
      $('sv').onclick = async () => { await DB.put('results', r); toast('সেভ হয়েছে'); location.hash = `#/exam/${exam.id}/results`; };
      $('dl').onclick = async () => { if (!confirm('এই খাতার ফলাফল মুছে যাবে। নিশ্চিত?')) return; await DB.del('results', r.id); location.hash = `#/exam/${exam.id}/results`; };
    };
    const orig = answerEditor;
    render();
    void orig;
  });

  // ---------- batches & students ----------
  route(/^\/batches$/, async () => {
    head('ব্যাচ ও ছাত্র');
    const [bs, st] = await Promise.all([DB.all('batches'), DB.all('students')]);
    main.innerHTML = `<div class="card"><h3>নতুন ব্যাচ</h3><div class="row"><input id="b_name" placeholder="যেমন: HSC 2027 সকাল"><button id="b_add" style="flex:0 0 auto">যোগ করো</button></div></div>
      <div class="card list">${bs.length ? bs.map(b => `<div class="item" data-id="${b.id}"><div class="grow"><b>${esc(b.name)}</b></div><span class="pill">${bn(st.filter(s => s.batchId === b.id).length)} জন</span></div>`).join('') : '<div class="empty">কোনো ব্যাচ নেই।</div>'}</div>`;
    $('b_add').onclick = async () => { const n = $('b_name').value.trim(); if (!n) return; await DB.put('batches', { id: DB.uid(), name: n }); go(); };
    main.querySelectorAll('.item').forEach(el => el.onclick = () => location.hash = '#/batch/' + el.dataset.id);
  });
  route(/^\/batch\/([^/]+)$/, async id => {
    const b = await DB.get('batches', id); if (!b) { location.hash = '#/batches'; return; }
    head(b.name, '#/batches');
    const list = (await DB.by('students', 'batch', id)).sort((x, y) => (+x.roll || 0) - (+y.roll || 0) || String(x.roll).localeCompare(y.roll));
    main.innerHTML = `<div class="card"><h3>ছাত্র যোগ করো</h3><div class="row"><input id="s_roll" placeholder="রোল" inputmode="numeric" style="flex:0 1 110px"><input id="s_name" placeholder="নাম"><input id="s_phone" placeholder="অভিভাবকের ফোন (ঐচ্ছিক)"><button id="s_add" style="flex:0 0 auto">যোগ</button></div>
      <label>একসাথে অনেকজন: প্রতি লাইনে রোল, নাম, ফোন (Excel থেকে কপি করে বসানো যাবে)</label><textarea id="s_bulk" placeholder="101, রহিম, 017...&#10;102, করিম"></textarea><button class="btn2" id="s_bulkadd" style="margin-top:6px">সব যোগ করো</button></div>
      <div class="card"><h3>ছাত্র (${bn(list.length)})</h3><div class="scroll"><table><tr><th>রোল</th><th>নাম</th><th>ফোন</th><th></th></tr>${list.map(s => `<tr><td>${esc(s.roll)}</td><td>${esc(s.name)}</td><td>${esc(s.phone || '')}</td><td><button class="btnr" data-del="${s.id}" style="padding:4px 9px">✕</button></td></tr>`).join('')}</table></div></div>
      <div class="row"><input id="b_rename" value="${esc(b.name)}"><button class="btn2" id="b_ren" style="flex:0 0 auto">নাম বদলাও</button><button class="btnr" id="b_del" style="flex:0 0 auto">ব্যাচ মুছে ফেলো</button></div>`;
    const exists = r => list.find(s => normRoll(s.roll) === normRoll(r));
    $('s_add').onclick = async () => {
      const roll = $('s_roll').value.trim(), name = $('s_name').value.trim(); if (!roll || !name) return toast('রোল আর নাম দুটোই দাও');
      if (!/^\d+$/.test(roll)) return toast('রোল শুধু সংখ্যা হবে');
      const ex = exists(roll); await DB.put('students', { id: ex ? ex.id : DB.uid(), batchId: id, roll, name, phone: $('s_phone').value.trim() }); go();
    };
    $('s_bulkadd').onclick = async () => {
      const rows = $('s_bulk').value.split(/\r?\n/).map(l => l.split(/\t|,|;/).map(x => x.trim())).filter(x => x[0]);
      const toEn = s => s.replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d));
      const add = []; let bad = 0;
      for (const [r0, name, phone] of rows) { const roll = toEn(r0); if (!/^\d+$/.test(roll) || !name) { bad++; continue; } const ex = exists(roll); add.push({ id: ex ? ex.id : DB.uid(), batchId: id, roll, name, phone: phone || '' }); }
      await DB.putMany('students', add); toast(`${bn(add.length)} জন যোগ হয়েছে${bad ? `, ${bn(bad)}টি লাইন বাদ` : ''}`); go();
    };
    main.querySelectorAll('[data-del]').forEach(x => x.onclick = async () => { await DB.del('students', x.dataset.del); go(); });
    $('b_ren').onclick = async () => { b.name = $('b_rename').value.trim() || b.name; await DB.put('batches', b); go(); };
    $('b_del').onclick = async () => { if (!confirm(`"${b.name}" ব্যাচ আর এর ${list.length} জন ছাত্র মুছে যাবে। নিশ্চিত?`)) return;
      for (const s of list) await DB.del('students', s.id); await DB.del('batches', id); location.hash = '#/batches'; };
  });

  // ---------- settings ----------
  route(/^\/settings$/, async () => {
    head('সেটিংস');
    main.innerHTML = `<a class="card" href="#/design" style="display:flex;align-items:center;gap:12px;text-decoration:none;color:inherit"><span style="font-size:28px">🎨</span><div class="grow"><b>OMR শিট ডিজাইন</b><div class="mut">কোচিংয়ের নাম, লোগো, রং, কোন ঘর থাকবে, নির্দেশনা</div></div><span>›</span></a>
      <div class="card"><h3>নতুন পরীক্ষার ডিফল্ট</h3>
      <div class="row"><div><label>প্রশ্ন সংখ্যা</label><input id="g_nQ" type="number" value="${S.nQ}"></div><div><label>অপশন</label><input id="g_nOpt" type="number" min="2" max="6" value="${S.nOpt}"></div><div><label>রোলের ঘর</label><input id="g_roll" type="number" min="1" max="10" value="${S.rollDigits}"></div><div><label>কোডের ঘর</label><input id="g_cd" type="number" min="0" max="4" value="${S.codeDigits || 0}"></div></div>
      <div class="row"><div><label>সেট সংখ্যা (০ = নেই)</label><input id="g_sets" type="number" min="0" max="6" value="${S.nSets}"></div><div><label>সঠিকে নম্বর</label><input id="g_mark" type="number" step="0.01" value="${S.mark}"></div><div><label>ভুলে কাটা</label><input id="g_neg" type="number" step="0.01" value="${S.neg}"></div></div>
      <div class="row"><div><label>অপশনের অক্ষর</label><select id="g_lang"><option value="bn" ${S.lang === 'bn' ? 'selected' : ''}>ক খ গ ঘ</option><option value="en" ${S.lang === 'en' ? 'selected' : ''}>A B C D</option></select></div>
</div>
      <div class="chk"><input type="checkbox" id="g_inv" ${S.invalidWrong ? 'checked' : ''}><span>একাধিক/অস্পষ্ট দাগ ভুল ধরা হবে</span></div>
      <div class="chk"><input type="checkbox" id="g_img" ${S.keepImg ? 'checked' : ''}><span>স্ক্যান করা খাতার ছবি রেখে দাও</span></div>
      <button class="big" id="g_save">সেভ করো</button></div>
      <div class="card"><h3>ব্যাকআপ</h3><p class="mut">সব ডাটা শুধু এই ফোন/কম্পিউটারে থাকে। নিয়মিত ব্যাকআপ ফাইল নামিয়ে রাখো, অন্য ডিভাইসে "ফেরত আনো" দিয়ে খোলা যাবে।</p>
      <div class="row"><button id="g_exp">ব্যাকআপ ফাইল নামাও</button><button class="btn2" id="g_imp">ব্যাকআপ থেকে ফেরত আনো</button></div></div>
      <p class="mut" style="text-align:center">ফোনে অ্যাপের মতো রাখতে: ব্রাউজারের মেনু থেকে "Add to Home screen"।</p>`;
    $('g_save').onclick = async () => {
      Object.assign(S, { codeDigits: Math.min(4, Math.max(0, +$('g_cd').value || 0)), nQ: +$('g_nQ').value || 30, nOpt: Math.min(6, Math.max(2, +$('g_nOpt').value || 4)), rollDigits: Math.min(10, Math.max(1, +$('g_roll').value || 6)),
        nSets: Math.min(6, Math.max(0, +$('g_sets').value || 0)), mark: +$('g_mark').value || 1, neg: Math.abs(+$('g_neg').value || 0), lang: $('g_lang').value,
        invalidWrong: $('g_inv').checked, keepImg: $('g_img').checked });
      await DB.setKV('settings', S); toast('সেভ হয়েছে');
    };
    $('g_exp').onclick = async () => { const d = await DB.exportAll(); download(new Blob([JSON.stringify(d)], { type: 'application/json' }), `omr-backup-${new Date().toISOString().slice(0, 10)}.json`); };
    $('g_imp').onclick = () => { const i = $('anyfile'); i.accept = '.json,application/json'; i.onchange = async () => { const f = i.files[0]; i.value = ''; if (!f) return;
      try { const d = JSON.parse(await f.text()); if (!confirm('এখনকার সব ডাটা মুছে ব্যাকআপের ডাটা বসবে। নিশ্চিত?')) return; await DB.importAll(d); S = Object.assign({}, DEF, await DB.getKV('settings', {})); toast('ফেরত আনা হয়েছে'); location.hash = '#/'; }
      catch (e) { toast(e.message, 4000); } }; i.click(); };
  });

  // ---------- sheet designer ----------
  route(/^\/design$/, async () => {
    head('OMR শিট ডিজাইন', '#/settings');
    const D = design();
    const prev = { nQ: S.nQ, nOpt: S.nOpt, rollDigits: S.rollDigits, sets: SHEET.LABELS[S.lang].slice(0, S.nSets || 0), codeDigits: S.codeDigits || 0, lang: S.lang };
    const exams = (await DB.all('exams')).sort((a, b) => b.created - a.created);
    main.innerHTML = `<div class="row" style="align-items:flex-start"><div style="flex:1 1 300px">
      <div class="card"><h3>উপরের অংশ</h3>
      <label>কোচিংয়ের নাম</label><input id="d_title" value="${esc(D.title)}">
      <label>দ্বিতীয় লাইন (ঐচ্ছিক)</label><input id="d_subtitle" value="${esc(D.subtitle)}" placeholder="যেমন: এইচএসসি ও এডমিশন প্রস্তুতি">
      <label>ঠিকানা / ফোন (ঐচ্ছিক)</label><input id="d_address" value="${esc(D.address)}">
      <label>লোগো</label><div class="row"><div style="flex:0 0 56px">${D.logo ? `<img src="${D.logo}" style="width:48px;height:48px;object-fit:contain;border-radius:50%">` : '<span class="mut">নেই</span>'}</div><button class="btn2" id="d_logo">লোগো বেছে নাও</button>${D.logo ? '<button class="btnr" id="d_nologo">সরাও</button>' : ''}</div>
      <label>রং</label><div class="row" id="d_colors">${Object.entries(SHEET.THEMES).map(([k, t]) => `<button class="btn2" data-c="${k}" style="flex:0 0 auto;border:2px solid ${k === D.color ? '#1f4e79' : 'transparent'}"><span style="display:inline-block;width:14px;height:14px;border-radius:50%;background:${t.band};border:1px solid #999;vertical-align:-2px"></span> ${t.name}</button>`).join('')}</div>
      <p class="mut">নীল বা সবুজ রং রাখা হয়নি, কারণ ওই রঙে ছাপা ঘর স্ক্যানারে দাগের মতো দেখায়।</p></div>
      <div class="card"><h3>লেখার ঘর</h3>${Object.entries(SHEET.FIELDS).map(([k, l]) => `<label class="chk" style="color:inherit;font-size:15px"><input type="checkbox" data-f="${k}" ${D.fields.includes(k) ? 'checked' : ''}> ${l}</label>`).join('')}
      <label>আরও ঘর (কমা দিয়ে আলাদা করো, সব মিলিয়ে সর্বোচ্চ ৬টা)</label><input id="d_extra" value="${esc(D.extra)}" placeholder="যেমন: কলেজ, শাখা"></div>
      <div class="card"><h3>নাম আর নির্দেশনা</h3>
      <div class="row"><div><label>রোলের ঘরের নাম</label><input id="d_rollLabel" value="${esc(D.rollLabel)}"></div><div><label>সেটের ঘরের নাম</label><input id="d_setLabel" value="${esc(D.setLabel)}"></div><div><label>কোডের ঘরের নাম</label><input id="d_codeLabel" value="${esc(D.codeLabel)}"></div></div>
      <label>নির্দেশনা (প্রতি লাইনে একটা)</label><textarea id="d_instructions" style="min-height:120px">${esc(D.instructions)}</textarea>
      <label>নিচের লাইন (ঐচ্ছিক)</label><input id="d_footer" value="${esc(D.footer)}" placeholder="যেমন: সফলতার পথে আমরা"></div>
      <button class="big" id="d_save">ডিজাইন সেভ করো</button><button class="big btn2" id="d_reset">আগের মতো (ডিফল্ট) করো</button>
      </div><div style="flex:1 1 340px;position:sticky;top:64px">
      <div class="card"><label style="margin-top:0">কোন পরীক্ষার মাপে দেখাবে</label><select id="d_exam"><option value="">ডিফল্ট সেটিংস</option>${exams.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></div>
      <div class="sheetprev" id="d_prev"></div></div></div>`;
    const cur = Object.assign({}, D);
    let pv = prev, pvLine = 'সাপ্তাহিক পরীক্ষা · বিষয়';
    const read = () => {
      ['title', 'subtitle', 'address', 'extra', 'rollLabel', 'setLabel', 'codeLabel', 'instructions', 'footer'].forEach(k => cur[k] = $('d_' + k).value);
      cur.fields = [...main.querySelectorAll('[data-f]')].filter(x => x.checked).map(x => x.dataset.f);
    };
    const draw = () => { read(); try { $('d_prev').innerHTML = SHEET.svg(SHEET.layout(pv), cur, { exam: pvLine }); } catch (e) { $('d_prev').innerHTML = `<div class="probs bad">${esc(e.message)}</div>`; } };
    main.querySelectorAll('input,textarea').forEach(x => x.addEventListener('input', draw));
    main.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { cur.color = b.dataset.c; main.querySelectorAll('[data-c]').forEach(x => x.style.borderColor = x === b ? '#1f4e79' : 'transparent'); draw(); });
    $('d_exam').onchange = async () => { const e = exams.find(x => x.id === $('d_exam').value);
      pv = e ? { nQ: e.nQ, nOpt: e.nOpt, rollDigits: e.rollDigits, sets: e.sets, codeDigits: e.codeDigits || 0, lang: e.lang } : prev;
      pvLine = e ? [e.name, e.subject].filter(Boolean).join(' · ') : 'সাপ্তাহিক পরীক্ষা · বিষয়'; draw(); };
    $('d_logo').onclick = () => { const i = $('anyfile'); i.accept = 'image/*'; i.onchange = async () => { const f = i.files[0]; i.value = ''; if (!f) return;
      const img = await loadImg(f), c = document.createElement('canvas'), k = Math.min(1, 300 / Math.max(img.width, img.height)); c.width = img.width * k; c.height = img.height * k;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); read(); S.design = Object.assign({}, cur, { logo: c.toDataURL('image/png') }); await DB.setKV('settings', S); go(); }; i.click(); };
    if ($('d_nologo')) $('d_nologo').onclick = async () => { read(); S.design = Object.assign({}, cur, { logo: '' }); await DB.setKV('settings', S); go(); };
    $('d_save').onclick = async () => { read(); S.design = Object.assign({}, cur); await DB.setKV('settings', S); toast('ডিজাইন সেভ হয়েছে'); };
    $('d_reset').onclick = async () => { if (!confirm('ডিজাইন আগের মতো হয়ে যাবে (লোগো আর নাম থাকবে)। নিশ্চিত?')) return;
      S.design = Object.assign({}, SHEET.DEFAULT_DESIGN, { title: cur.title, logo: cur.logo }); await DB.setKV('settings', S); go(); };
    draw();
  });

  // ---------- start ----------
  (async () => {
    S = Object.assign({}, DEF, await DB.getKV('settings', {}));
    if (!S.design) { S.design = Object.assign({}, SHEET.DEFAULT_DESIGN, S.org ? { title: S.org } : {}, S.logo ? { logo: S.logo } : {}, S.color === 'gray' ? { color: 'gray' } : {}); }
    go();
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  })();
  window.APP = { grade };
})();
