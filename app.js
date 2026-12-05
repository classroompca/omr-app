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
  // per-student papers carry their own key, stored by roll when the papers are made
  const keyOf = (exam, set, roll) => exam.perStudent ? ((exam.pkeys || {})[normRoll(roll)] || []) : ((exam.keys || {})[set || 0] || []);
  function grade(exam, answers, set, roll) {
    const key = keyOf(exam, set, roll);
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
  const tplOf = exam => SHEET.paged({ nQ: exam.nQ, nOpt: exam.nOpt, rollDigits: exam.rollDigits, sets: exam.sets, codeDigits: exam.codeDigits || 0, lang: exam.lang });
  const design = () => Object.assign({}, SHEET.DEFAULT_DESIGN, S.design || {});
  // the reader returns roll and code digit columns together, in its own column order: split them back
  function splitDigits(tpl, res) {
    const order = [...new Set(tpl.r.map(p => p[0]))].sort(), at = c => res.rollDigits[order.indexOf(c)];
    const roll = Array.from({ length: tpl.rollDigits }, (_, c) => at(c)), code = Array.from({ length: tpl.codeDigits }, (_, c) => at(tpl.rollDigits + c));
    const ok = a => a.every(d => typeof d === 'number');
    return { roll, code, rollStr: ok(roll) ? roll.join('') : null, codeStr: ok(code) ? code.join('') : null };
  }
  // classes and their usual subjects (the institution picks what it teaches at registration and can add its own)
  const CLASSES = [['5', '৫ম শ্রেণি'], ['6', '৬ষ্ঠ শ্রেণি'], ['7', '৭ম শ্রেণি'], ['8', '৮ম শ্রেণি'], ['9', '৯ম শ্রেণি'], ['10', '১০ম শ্রেণি'], ['HSC', 'এইচএসসি (একাদশ-দ্বাদশ)'], ['ADM', 'এডমিশন']];
  const clsName = c => (CLASSES.find(x => x[0] === c) || [c, c])[1];
  const JR = ['বাংলা', 'ইংরেজি', 'গণিত', 'বিজ্ঞান', 'বাংলাদেশ ও বিশ্বপরিচয়', 'ধর্ম'];
  const SUBJ = {
    '5': JR, '6': JR.concat('তথ্য ও যোগাযোগ প্রযুক্তি'), '7': JR.concat('তথ্য ও যোগাযোগ প্রযুক্তি'), '8': JR.concat('তথ্য ও যোগাযোগ প্রযুক্তি'),
    '9': ['বাংলা', 'ইংরেজি', 'গণিত', 'উচ্চতর গণিত', 'পদার্থবিজ্ঞান', 'রসায়ন', 'জীববিজ্ঞান', 'তথ্য ও যোগাযোগ প্রযুক্তি', 'বাংলাদেশ ও বিশ্বপরিচয়', 'হিসাববিজ্ঞান', 'ব্যবসায় উদ্যোগ', 'ফিন্যান্স ও ব্যাংকিং', 'ভূগোল', 'ইতিহাস', 'পৌরনীতি', 'অর্থনীতি', 'ধর্ম'],
    'HSC': ['বাংলা', 'ইংরেজি', 'পদার্থবিজ্ঞান ১ম পত্র', 'পদার্থবিজ্ঞান ২য় পত্র', 'রসায়ন ১ম পত্র', 'রসায়ন ২য় পত্র', 'উচ্চতর গণিত ১ম পত্র', 'উচ্চতর গণিত ২য় পত্র', 'জীববিজ্ঞান ১ম পত্র', 'জীববিজ্ঞান ২য় পত্র', 'তথ্য ও যোগাযোগ প্রযুক্তি', 'হিসাববিজ্ঞান', 'ব্যবসায় সংগঠন ও ব্যবস্থাপনা', 'ফিন্যান্স', 'অর্থনীতি', 'পৌরনীতি', 'ইতিহাস', 'ভূগোল'],
    'ADM': ['মেডিকেল', 'ইঞ্জিনিয়ারিং', 'বিশ্ববিদ্যালয় ক ইউনিট', 'বিশ্ববিদ্যালয় খ ইউনিট', 'বিশ্ববিদ্যালয় গ ইউনিট', 'পদার্থবিজ্ঞান', 'রসায়ন', 'জীববিজ্ঞান', 'গণিত', 'বাংলা', 'ইংরেজি', 'সাধারণ জ্ঞান']
  };
  SUBJ['10'] = SUBJ['9'];
  const instClasses = () => ((S.inst || {}).classes) || {};
  const examLine = exam => [exam.name, exam.cls ? clsName(exam.cls) : '', exam.subject, exam.examCode].filter(Boolean).join(' · ');
  const toEn = v => String(v == null ? '' : v).replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d)).trim();
  async function examStudents(exam) {
    const [st, bs] = await Promise.all([DB.all('students'), DB.all('batches')]);
    if (exam.batchId) return st.filter(s => s.batchId === exam.batchId);
    const ok = new Set(bs.filter(b => !exam.cls || !b.cls || b.cls === exam.cls).map(b => b.id));
    return st.filter(s => ok.has(s.batchId));
  }
  // file name for saved sheets: OMR_<exam code or name>
  const omrName = exam => 'OMR_' + String(exam.examCode || exam.name || 'Sheet').trim().replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '_').replace(/_+/g, '_');
  const optLab = (exam, k) => (SHEET.LABELS[exam.lang] || SHEET.LABELS.bn)[k];

  // ---------- routing ----------
  const routes = [];
  const route = (re, fn) => routes.push([re, fn]);
  async function go() {
    let h = location.hash.slice(1) || '/';
    if (!S.inst && !/^\/(register|settings)/.test(h)) { h = '/register'; history.replaceState(null, '', '#/register'); }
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
      <div class="mut">${esc([e.cls ? clsName(e.cls) : '', e.subject, e.examCode].filter(Boolean).join(' · '))} · ${esc(bname(e.batchId))} · ${esc(e.date || '')} · ${bn(e.nQ)} প্রশ্ন</div></div>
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
    ex = ex || { name: '', cls: Object.keys(instClasses())[0] || '', subject: '', examCode: '', batchId: '', date: new Date().toISOString().slice(0, 10), nQ: S.nQ, nOpt: S.nOpt, rollDigits: S.rollDigits,
      sets: S.nSets ? ['ক', 'খ', 'গ', 'ঘ', 'ঙ', 'চ'].slice(0, S.nSets) : [], lang: S.lang, mark: S.mark, neg: S.neg, invalidWrong: S.invalidWrong, codeDigits: S.codeDigits || 0, code: '', keys: {} };
    head(isNew ? 'নতুন পরীক্ষা' : 'পরীক্ষা সম্পাদনা', isNew ? '#/' : `#/exam/${ex.id}/scan`);
    main.innerHTML = `<div class="card">
      <div class="row"><div><label>শ্রেণি</label><select id="f_cls"></select></div><div><label>বিষয়</label><select id="f_subject"></select></div></div>
      <label>পরীক্ষার নাম *</label><input id="f_name" value="${esc(ex.name)}" placeholder="যেমন: ভৌত রাশি এবং পরিমাপ - সাপ্তাহিক পরীক্ষা">
      <div class="row"><div><label>পরীক্ষার কোড (ঐচ্ছিক)</label><input id="f_ecode" value="${esc(ex.examCode || '')}" placeholder="যেমন: SSC_FRB_27_P_1_MCQ"></div>
      <div><label>তারিখ</label><input id="f_date" type="date" value="${esc(ex.date)}"></div></div>
      <label>ব্যাচ</label><select id="f_batch"></select>
      </div><div class="card"><h3>OMR শিট</h3>${locked ? '<div class="probs">এই পরীক্ষার খাতা স্ক্যান হয়ে গেছে, তাই শিটের মাপ আর বদলানো যাবে না।</div>' : ''}
      <div class="row"><div><label>প্রশ্ন সংখ্যা (১–৩০০)</label><input id="f_nQ" type="number" min="1" max="300" value="${ex.nQ}"></div>
      <div><label>প্রতি প্রশ্নে অপশন</label><select id="f_nOpt">${[2, 3, 4, 5, 6].map(n => `<option ${n === ex.nOpt ? 'selected' : ''}>${n}</option>`).join('')}</select></div></div>
      <div class="row"><div><label>রোল নম্বরের ঘর</label><select id="f_roll">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<option ${n === ex.rollDigits ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div><label>সেট (প্রশ্নের সেট কোড)</label><select id="f_sets">${[0, 2, 3, 4, 5, 6].map(n => `<option value="${n}" ${n === ex.sets.length ? 'selected' : ''}>${n ? n + 'টি সেট' : 'সেট নেই'}</option>`).join('')}</select></div></div>
      <div class="row"><div><label>অপশনের অক্ষর</label><select id="f_lang"><option value="bn" ${ex.lang === 'bn' ? 'selected' : ''}>ক খ গ ঘ</option><option value="en" ${ex.lang === 'en' ? 'selected' : ''}>A B C D</option></select></div>
      </div>
      <div class="row"><div><label>${esc(design().codeLabel || 'কোড')} এর ঘর (০ = নেই)</label><select id="f_cd">${[0, 1, 2, 3, 4].map(n => `<option ${n === (ex.codeDigits || 0) ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div><label>এই পরীক্ষার ${esc(design().codeLabel || 'কোড')} (মিলিয়ে দেখা হবে)</label><input id="f_code" inputmode="numeric" value="${esc(ex.code || '')}" placeholder="যেমন: 17"></div></div>
      <div class="chk"><input type="checkbox" id="f_ps" ${ex.perStudent ? 'checked' : ''}><span><b>প্রতি ছাত্রের আলাদা প্রশ্নপত্র</b>: অ্যাপ প্রতি ছাত্রের জন্য একই ধরনের কিন্তু আলাদা সংখ্যার প্রশ্ন বানাবে, উত্তরপত্রও নিজে রাখবে (৪টি অপশন, সেট লাগবে না)</span></div>
      <p class="mut" id="f_pages"></p>
      <p class="mut">উত্তরপত্র (সঠিক উত্তর) এখন না দিলেও চলবে। পরীক্ষার পরে "উত্তরপত্র" ট্যাবে দিলে আগে স্ক্যান করা সব খাতার নম্বর নিজে থেকে হিসাব হবে।</p>
      <p class="mut">শিটের রং, লোগো, শিরোনাম, কোন ঘর থাকবে, এসব <a href="#/design">শিট ডিজাইন</a> থেকে বদলাও।</p>
      </div><div class="card"><h3>নম্বর</h3>
      <div class="row"><div><label>প্রতি সঠিক উত্তরে</label><input id="f_mark" type="number" step="0.01" value="${ex.mark}"></div>
      <div><label>প্রতি ভুল উত্তরে কাটা যাবে</label><input id="f_neg" type="number" step="0.01" min="0" value="${ex.neg}"></div></div>
      <div class="chk"><input type="checkbox" id="f_inv" ${ex.invalidWrong ? 'checked' : ''}><span>একাধিক বা অস্পষ্ট দাগ ভুল হিসেবে ধরা হবে</span></div>
      </div><button class="big" id="f_save">${isNew ? 'পরীক্ষা তৈরি করো' : 'সেভ করো'}</button>
      ${isNew ? '' : '<button class="big btnr" id="f_del">পরীক্ষা মুছে ফেলো</button>'}`;
    const IC = instClasses();
    const clsOpts = [...new Set(Object.keys(IC).concat(ex.cls ? [ex.cls] : []))];
    $('f_cls').innerHTML = (clsOpts.length ? '' : '<option value="">শ্রেণি নেই</option>') + clsOpts.map(k => `<option value="${k}" ${k === ex.cls ? 'selected' : ''}>${esc(clsName(k))}</option>`).join('');
    const fillSub = () => { const k = $('f_cls').value, list = [...new Set((IC[k] || []).concat(k === ex.cls && ex.subject ? [ex.subject] : []))];
      $('f_subject').innerHTML = list.map(sb => `<option ${sb === ex.subject ? 'selected' : ''}>${esc(sb)}</option>`).join('') || '<option value="">বিষয় নেই</option>';
      const bl = batches.filter(b => !b.cls || b.cls === k);
      $('f_batch').innerHTML = `<option value="">সব ছাত্র (${esc(clsName(k) || 'সব')})</option>` + bl.map(b => `<option value="${b.id}" ${b.id === ex.batchId ? 'selected' : ''}>${esc(b.name)}</option>`).join(''); };
    $('f_cls').onchange = fillSub; fillSub();
    const pagesNote = () => { const n = +$('f_nQ').value; try { const t = tplOf({ nQ: n, nOpt: +$('f_nOpt').value, rollDigits: +$('f_roll').value, sets: [], codeDigits: +$('f_cd').value });
      $('f_pages').textContent = t.pages > 1 ? `${bn(n)}টি প্রশ্ন ${bn(t.pages)} পাতার শিটে হবে (প্রতি পাতায় ${bn(t.perPage)}টি)। প্রতিটি পাতা আলাদা স্ক্যান করলে একই রোলের খাতায় জুড়ে যাবে।` : ''; } catch (e) { $('f_pages').textContent = ''; } };
    ['f_nQ', 'f_nOpt', 'f_roll', 'f_cd'].forEach(i => $(i).addEventListener('input', pagesNote)); pagesNote();
    const psSync = () => { if ($('f_ps').checked) { $('f_nOpt').value = '4'; $('f_sets').value = '0'; $('f_lang').value = 'bn'; } ['f_nOpt', 'f_sets', 'f_lang'].forEach(i => $(i).disabled = locked || $('f_ps').checked); };
    $('f_ps').onchange = psSync; psSync();
    if (locked) ['f_nQ', 'f_nOpt', 'f_roll', 'f_sets', 'f_lang', 'f_cd', 'f_ps'].forEach(i => $(i).disabled = true);
    $('f_save').onclick = async () => {
      const name = $('f_name').value.trim(); if (!name) return toast('পরীক্ষার নাম লেখো');
      const nQ = +$('f_nQ').value, nOpt = +$('f_nOpt').value, nSets = +$('f_sets').value, lang = $('f_lang').value;
      if (!(nQ >= 1 && nQ <= 300)) return toast('প্রশ্ন সংখ্যা ১ থেকে ৩০০ এর মধ্যে দাও');
      const L = SHEET.LABELS[lang];
      const e = Object.assign({}, ex, { id: ex.id || DB.uid(), created: ex.created || Date.now(), name, cls: $('f_cls').value, subject: $('f_subject').value, examCode: $('f_ecode').value.trim(), date: $('f_date').value,
        batchId: $('f_batch').value, nQ, nOpt, rollDigits: +$('f_roll').value, sets: locked ? ex.sets : L.slice(0, nSets), lang, codeDigits: +$('f_cd').value, code: $('f_code').value.trim(),
        mark: +$('f_mark').value || 0, neg: Math.abs(+$('f_neg').value || 0), invalidWrong: $('f_inv').checked, perStudent: locked ? !!ex.perStudent : $('f_ps').checked });
      if (e.perStudent) { e.qseed = e.qseed || (e.examCode || '') + '|' + e.id; if (!locked && (e.nQ !== ex.nQ)) { e.prolls = []; e.pkeys = {}; } }
      if (e.code && (!/^\d+$/.test(e.code) || e.code.length > e.codeDigits)) return toast(`কোড হবে সর্বোচ্চ ${bn(e.codeDigits)} অঙ্কের সংখ্যা`, 4000);
      if (e.code) e.code = e.code.padStart(e.codeDigits, '0');
      try { tplOf(e); } catch (err) { return toast(err.message, 4000); }
      // trim keys to the new size
      const keys = {}; for (let s = 0; s < Math.max(1, e.sets.length); s++) keys[s] = Array.from({ length: nQ }, (_, i) => { const k = ((ex.keys || {})[s] || [])[i]; return k != null && k < nOpt ? k : null; });
      e.keys = keys;
      await DB.put('exams', e);
      if (!isNew) await regrade(e);
      toast('সেভ হয়েছে');
      location.hash = isNew ? `#/exam/${e.id}/sheet` : `#/exam/${e.id}/scan`;
    };
    if (!isNew) $('f_del').onclick = async () => {
      if (!confirm(`"${ex.name}" আর এর ${results.length}টি খাতার ফলাফল মুছে যাবে। নিশ্চিত?`)) return;
      for (const r of results) await DB.del('results', r.id);
      await DB.del('exams', ex.id); toast('মুছে ফেলা হয়েছে'); location.hash = '#/';
    };
  }
  async function regrade(exam) {
    const rs = await DB.by('results', 'exam', exam.id);
    rs.forEach(r => Object.assign(r, grade(exam, r.answers, r.set, r.roll)));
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
    if (exam.perStudent) return out;
    for (let s = 0; s < Math.max(1, exam.sets.length); s++) { const k = (exam.keys || {})[s] || []; const n = k.filter(v => v != null && v >= 0).length; if (n < exam.nQ) out.push([s, exam.nQ - n]); }
    return out;
  }
  async function keyTab(exam, el) {
    if (exam.perStudent) {
      const n = (exam.prolls || []).length;
      el.innerHTML = `<div class="card"><h3>প্রতি ছাত্রের আলাদা উত্তরপত্র</h3><p class="mut">এই পরীক্ষায় প্রতিটি ছাত্রের প্রশ্ন আলাদা, তাই উত্তরপত্রও আলাদা। প্রশ্নপত্র বানানোর সময় অ্যাপ প্রতিটি রোলের উত্তরপত্র নিজে রেখে দেয়। স্ক্যানের সময় OMR থেকে রোল পড়ে সেই রোলের উত্তরপত্র দিয়ে নম্বর দেয়।</p>
        <p>${n ? `${bn(n)} জন ছাত্রের প্রশ্নপত্র বানানো হয়েছে।` : 'এখনো কোনো প্রশ্নপত্র বানানো হয়নি।'}</p>
        <div class="row"><a class="btn" href="#/exam/${exam.id}/sheet">প্রশ্নপত্র ও OMR</a>${n ? '<button class="btn2" id="k_csv">সব রোলের উত্তরপত্র (CSV)</button>' : ''}</div></div>`;
      if (n) $('k_csv').onclick = () => {
        const L = SHEET.LABELS.bn, head = ['রোল', 'নাম'].concat(Array.from({ length: exam.nQ }, (_, i) => 'প্র' + (i + 1)));
        const rows = exam.prolls.map(p => [p.roll, p.name || ''].concat((exam.pkeys[normRoll(p.roll)] || []).map(k => L[k])));
        const csv = '\ufeff' + [head].concat(rows).map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
        download(new Blob([csv], { type: 'text/csv;charset=utf-8' }), omrName(exam) + '_Answer_Keys.csv');
      };
      return;
    }
    let set = 0;
    const keyTabs = () => { const P = tplOf(exam).pages; return P > 1 ? `<div class="tabs">${Array.from({ length: P }, (_, i) => `<a href="javascript:" data-kp="${i}">পাতা ${bn(i + 1)}</a>`).join('')}</div>` : ''; };
    const render = () => {
      const key = exam.keys[set] = exam.keys[set] || Array(exam.nQ).fill(null);
      el.innerHTML = `<div class="card">${exam.sets.length ? `<div class="tabs">${exam.sets.map((s, i) => `<a href="javascript:" data-s="${i}" class="${i === set ? 'on' : ''}">সেট ${esc(s)}</a>`).join('')}</div>` : ''}
        <p class="mut">প্রতিটি প্রশ্নের সঠিক উত্তরে চাপ দাও। আবার চাপলে উঠে যাবে। কোনো প্রশ্ন বাতিল করতে চাইলে খালি রাখো, সেটার নম্বর গোনা হবে না।</p>
        <div class="keygrid">${key.map((k, i) => `<div class="kq"><b>${bn(i + 1)}</b>${Array.from({ length: exam.nOpt }, (_, o) => `<button class="op ${k === o ? 'on' : ''}" data-q="${i}" data-o="${o}">${optLab(exam, o)}</button>`).join('')}</div>`).join('')}</div>
        <label>দ্রুত লেখা: সব উত্তর পরপর লেখো (যেমন ${exam.lang === 'en' ? 'ABCDA…' : 'কখগঘক… বা ABCD…'}), খালি রাখতে - দাও। অথবা সলভ শিট থেকে নম্বরসহ কপি করে বসাও, যেমন "১ ঘ ২ গ ৩ গ…"</label>
        <textarea id="k_txt">${key.map(k => k == null ? '-' : optLab(exam, k)).join('')}</textarea>
        <div class="row" style="margin-top:8px"><button class="btn2" id="k_apply">লেখা থেকে বসাও</button><button class="btn2" id="k_scan">উত্তর দেওয়া শিট স্ক্যান করে বসাও</button></div>
        </div><button class="big" id="k_save">উত্তরপত্র সেভ করো</button>
        <div class="card"><h3>উত্তরপত্রের OMR শিট${exam.sets.length ? ` (সেট ${esc(exam.sets[set])})` : ''}</h3><p class="mut">সঠিক উত্তরের বৃত্তগুলো কালো করে দেখানো হলো। প্রিন্ট করে খাতা মেলানোর জন্য রাখতে পারো।</p>
        <div class="row"><button class="btn2" id="k_print">উত্তরপত্র শিট প্রিন্ট${exam.sets.length > 1 ? ' (সব সেট)' : ''}</button></div>
        ${keyTabs()}<div class="sheetprev" id="k_prev"></div></div>`;
      const kt = tplOf(exam), kD = design();
      const keySvg = (s, pg) => SHEET.svg(kt, kD, { exam: examLine(exam) + ' — উত্তরপত্র' + (exam.sets.length ? ' (সেট ' + exam.sets[s] + ')' : ''), page: pg,
        fill: Object.assign({ answers: ((exam.keys || {})[s] || []).map(k => k == null ? -1 : k) }, exam.sets.length ? { set: s } : {}, exam.code ? { code: exam.code } : {}) });
      let kpg = 0;
      const drawKey = () => { $('k_prev').innerHTML = keySvg(set, kpg); el.querySelectorAll('[data-kp]').forEach(x => x.classList.toggle('on', +x.dataset.kp === kpg)); };
      el.querySelectorAll('[data-kp]').forEach(a => a.onclick = () => { kpg = +a.dataset.kp; drawKey(); });
      drawKey();
      $('k_print').onclick = () => { const out = []; for (let s = 0; s < Math.max(1, exam.sets.length); s++) for (let pg = 0; pg < kt.pages; pg++) out.push(keySvg(s, pg)); printPages(out, omrName(exam) + '_Answer'); };
      el.querySelectorAll('[data-s]').forEach(a => a.onclick = () => { set = +a.dataset.s; render(); });
      el.querySelectorAll('.op').forEach(b => b.onclick = () => {
        const q = +b.dataset.q, o = +b.dataset.o; key[q] = key[q] === o ? null : o;
        b.parentNode.querySelectorAll('.op').forEach(x => x.classList.toggle('on', key[q] === +x.dataset.o));
        clearTimeout(keyTab.t); keyTab.t = setTimeout(() => { const pp = Math.floor(q / tplOf(exam).perPage); kpg = pp; drawKey(); }, 250);
      });
      $('k_apply').onclick = () => {
        const map = {}; ['bn', 'en'].forEach(l => SHEET.LABELS[l].forEach((c, i) => { map[c] = i; map[c.toLowerCase()] = i; }));
        '123456'.split('').forEach((c, i) => map[c] = i); '১২৩৪৫৬'.split('').forEach((c, i) => map[c] = i);
        const txt = $('k_txt').value;
        const pairs = [...toEn(txt).matchAll(/(\d{1,3})\s*[.)\-:।]?\s*\(?([কখগঘঙচA-Fa-f])\)?(?![\u0980-\u09FFA-Za-z])/g)];
        if (pairs.length >= 2) {
          let n = 0, bad = 0;
          for (const [, q, c] of pairs) { const i = +q - 1; if (i >= 0 && i < exam.nQ && map[c] != null && map[c] < exam.nOpt) { key[i] = map[c]; n++; } else bad++; }
          render(); return toast(`${bn(n)}টি প্রশ্নের উত্তর বসানো হয়েছে${bad ? `, ${bn(bad)}টি মেলেনি` : ''}। মিলিয়ে দেখে সেভ করো।`, 4000);
        }
        const chars = [...txt.replace(/[\s,;|.]/g, '')];
        let bad = 0;
        for (let i = 0; i < exam.nQ; i++) { const c = chars[i]; if (c == null || c === '-' || c === '_' || c === '0') key[i] = null; else if (map[c] != null && map[c] < exam.nOpt) key[i] = map[c]; else { key[i] = null; bad++; } }
        render(); toast(bad ? `${bn(bad)}টি অক্ষর চেনা যায়নি` : 'বসানো হয়েছে');
      };
      $('k_scan').onclick = () => pickImages(false, async files => {
        const tpl = tplOf(exam), img = await loadImg(files[0]), res = OMR.read(img, tpl);
        if (!res.ok) return toast(readErr(res), 4000);
        const off = (res.page || 0) * tpl.perPage;
        if (exam.sets.length && res.set != null && res.set !== set) { set = res.set; exam.keys[set] = exam.keys[set] || Array(exam.nQ).fill(null); }
        const K = exam.keys[set];
        res.answers.forEach((a, i) => { if (off + i < exam.nQ) K[off + i] = a >= 0 ? a : null; });
        render(); toast(`শিট থেকে উত্তর বসানো হয়েছে${tpl.pages > 1 ? ` (পাতা ${bn((res.page || 0) + 1)})` : ''}, মিলিয়ে দেখে সেভ করো`, 4000);
      });
      $('k_save').onclick = async () => { await DB.put('exams', exam); await regrade(exam); toast('উত্তরপত্র সেভ হয়েছে');
        const n = (await DB.by('results', 'exam', exam.id)).length; if (n) toast(`উত্তরপত্র সেভ হয়েছে, ${bn(n)}টি খাতার নম্বর নতুন করে হিসাব হলো`, 3500); };
    };
    render();
  }

  // ---------- sheet preview / print ----------
  async function sheetTab(exam, el) {
    if (exam.perStudent) return paperTab(exam, el);
    const tpl = tplOf(exam), D = design(), line = examLine(exam), P = tpl.pages;
    const fill = exam.code ? { code: exam.code } : {};
    const students = (await examStudents(exam)).sort((a, b) => (+a.roll || 0) - (+b.roll || 0));
    const pagesOf = (f, nm) => Array.from({ length: P }, (_, p) => SHEET.svg(tpl, D, { exam: line + (nm ? ' — ' + nm : ''), fill: f, page: p }));
    const miss = keyMissing(exam);
    el.innerHTML = `${miss.length ? `<div class="probs">উত্তরপত্র এখনো দেওয়া হয়নি বা অসম্পূর্ণ। সমস্যা নেই, খাতা স্ক্যান করে রাখা যাবে; পরে <a href="#/exam/${exam.id}/key">উত্তরপত্র</a> দিলে নম্বর হিসাব হবে।</div>` : ''}
      <div class="card"><p class="mut">A4 কাগজে, "Scale 100%" / "Actual size" দিয়ে প্রিন্ট করো। PDF হিসেবে সেভ করলে ফাইলের নাম হবে <b>${esc(omrName(exam))}.pdf</b>। একটা প্রিন্ট করে ফটোকপিও করা যায়। ${D.color === 'gray' ? 'সাদা-কালো প্রিন্টারে চলবে।' : 'রঙিন প্রিন্ট বা প্রেসের জন্য। সাদা-কালো প্রিন্টারে প্রিন্ট করলে শিট ডিজাইনে রং "ধূসর" করো।'}${exam.code ? ` ${esc(D.codeLabel)} ${esc(exam.code)} আগে থেকেই ভরাট করা থাকবে।` : ''}</p>
      ${P > 1 ? `<div class="probs">${bn(exam.nQ)}টি প্রশ্নের জন্য প্রতি ছাত্রের ${bn(P)} পাতার শিট লাগবে (প্রতি পাতায় ${bn(tpl.perPage)}টি প্রশ্ন)। প্রতিটি পাতায় "পাতা" ঘরটা আগে থেকেই ভরাট করা থাকে, প্রতি পাতায় রোল লিখতে হবে।</div>` : ''}
      <div class="row"><button id="p_blank">খালি শিট প্রিন্ট${P > 1 ? ` (${bn(P)} পাতা)` : ''}</button><button class="btn2" id="p_roll" ${students.length ? '' : 'disabled'}>প্রতি ছাত্রের রোল ভরাট করা শিট (${bn(students.length)}জন)</button><a class="btn btn2" href="#/design">ডিজাইন বদলাও</a></div></div>
      ${P > 1 ? `<div class="tabs" id="p_tabs">${Array.from({ length: P }, (_, p) => `<a href="javascript:" data-p="${p}" class="${p ? '' : 'on'}">পাতা ${bn(p + 1)}</a>`).join('')}</div>` : ''}
      <div class="sheetprev" id="p_prev">${SHEET.svg(tpl, D, { exam: line, fill, page: 0 })}</div>`;
    el.querySelectorAll('[data-p]').forEach(a => a.onclick = () => { el.querySelectorAll('[data-p]').forEach(x => x.classList.toggle('on', x === a)); $('p_prev').innerHTML = SHEET.svg(tpl, D, { exam: line, fill, page: +a.dataset.p }); });
    $('p_blank').onclick = () => printPages(pagesOf(fill), omrName(exam));
    $('p_roll').onclick = () => printPages([].concat(...students.map(s => {
      const r = normRoll(s.roll).padStart(exam.rollDigits, '0');
      if (r.length > exam.rollDigits) return [];
      return pagesOf(Object.assign({ roll: r }, fill), s.name);
    })), omrName(exam) + '_Roll');
  }
  // ---------- per-student question papers ----------
  const PAPER_CSS = `*{box-sizing:border-box}.qp{font-family:'Noto Sans Bengali',sans-serif;color:#1d1d1d;padding:12mm 13mm 10mm;position:relative}
.qp .top{border:1.5px solid #c2185b;border-radius:10px;padding:8px 14px;display:flex;justify-content:space-between;align-items:center;background:#fdf0f5}
.qp h1{margin:0;font-size:19px;color:#ad1457}.qp .ex{font-size:13.5px;font-weight:700;margin-top:2px}.qp .meta{font-size:11.5px;text-align:right;line-height:1.55}
.qp .stu{display:flex;gap:10px;margin:8px 0 6px;font-size:12.5px}.qp .stu div{flex:1;border:1px solid #e3b6c8;border-radius:7px;padding:5px 9px}.qp .stu b{color:#ad1457}
.qp .cont{font-size:11px;color:#ad1457;font-weight:700;margin-bottom:6px;border-bottom:1px solid #f0d3df;padding-bottom:4px;display:flex;justify-content:space-between}
.qp .note{font-size:10.5px;color:#555;margin:0 0 6px;border-bottom:1px dashed #d8a5bb;padding-bottom:5px}
.qp .qs{columns:2;column-gap:9mm;column-rule:1px solid #f0d3df;font-size:12.2px;line-height:1.5}
.qp .q{break-inside:avoid;margin:0 0 7px}.qp .q .s{display:flex;gap:4px}.qp .q .n{font-weight:700;min-width:24px}
.qp .o{display:grid;grid-template-columns:1fr 1fr;gap:1px 8px;padding-left:26px;margin-top:2px}.qp .o span{white-space:nowrap}
.qp sup,.qp sub{font-size:70%;line-height:0}.qp .foot{position:absolute;bottom:6mm;left:13mm;right:13mm;font-size:9.5px;color:#888;display:flex;justify-content:space-between}`;
  function paperPages(exam, p, inst) {
    const L = SHEET.LABELS.bn, per = 20, out = [], code = exam.examCode || exam.name, pid = `${code}-${p.roll}`;
    for (let i = 0; i < p.qs.length; i += per) {
      const first = i === 0, part = p.qs.slice(i, i + per), pgNo = i / per + 1, pgs = Math.ceil(p.qs.length / per);
      out.push(`<div class="pg qp">${first ? `<div class="top"><div><h1>${esc(inst)}</h1><div class="ex">${esc([exam.name, exam.cls ? clsName(exam.cls) : '', exam.subject].filter(Boolean).join(' · '))}</div></div>
        <div class="meta">${exam.examCode ? `কোড: <b>${esc(exam.examCode)}</b><br>` : ''}প্রশ্ন: ${bn(exam.nQ)} · পূর্ণমান: ${num(exam.nQ * exam.mark)}<br>${exam.neg ? `ভুলের জন্য ${num(exam.neg)} কাটা যাবে` : 'ভুলের জন্য নম্বর কাটা যাবে না'}</div></div>
        <div class="stu"><div>নাম: <b>${esc(p.name || '')}</b></div><div>রোল: <b>${bn(p.roll)}</b></div><div>প্রশ্নপত্র: <b>${esc(pid)}</b></div></div>
        <p class="note">এই প্রশ্নপত্র শুধু রোল ${bn(p.roll)} এর জন্য। পাশের জনের প্রশ্ন একই ধরনের হলেও সংখ্যা আলাদা, তাই উত্তরও আলাদা। উত্তর দেবে নিজের রোলের OMR শিটে।</p>`
        : `<div class="cont"><span>রোল ${bn(p.roll)} · ${esc(p.name || '')}</span><span>${esc(pid)}</span></div>`}
        <div class="qs">${part.map(q => `<div class="q"><div class="s"><span class="n">${bn(q.n)}.</span><span>${q.stem}</span></div><div class="o">${q.opts.map((o, k) => `<span>(${L[k]}) ${o}</span>`).join('')}</div></div>`).join('')}</div>
        <div class="foot"><span>${esc(inst)}</span><span>${esc(pid)} · পাতা ${bn(pgNo)}/${bn(pgs)}</span></div></div>`);
    }
    return out;
  }
  // papers are rebuilt from the stored roll order, so a paper printed earlier never changes when more students are added
  async function makeExamPapers(exam, list) {
    const known = new Set((exam.prolls || []).map(p => normRoll(p.roll)));
    const order = (exam.prolls || []).slice();
    list.slice().sort((a, b) => (+a.roll || 0) - (+b.roll || 0)).forEach(s => { if (!known.has(normRoll(s.roll))) { order.push({ roll: normRoll(s.roll), name: s.name || '' }); known.add(normRoll(s.roll)); } });
    const res = QGEN.makePapers({ seed: exam.qseed || exam.id, students: order, nQ: exam.nQ });
    exam.prolls = order; exam.pkeys = {}; res.papers.forEach(p => exam.pkeys[normRoll(p.roll)] = p.key);
    await DB.put('exams', exam); await regrade(exam);
    const want = new Set(list.map(s => normRoll(s.roll)));
    return { papers: res.papers.filter(p => want.has(normRoll(p.roll))).map(p => Object.assign(p, { name: (list.find(s => normRoll(s.roll) === normRoll(p.roll)) || p).name || p.name })), warn: res.warn };
  }
  async function paperTab(exam, el) {
    const students = (await examStudents(exam)).sort((a, b) => (+a.roll || 0) - (+b.roll || 0));
    const tpl = tplOf(exam), D = design(), inst = (S.inst || {}).name || D.title, line = examLine(exam);
    const made = (exam.prolls || []).length;
    el.innerHTML = `<div class="card"><h3>প্রতি ছাত্রের আলাদা প্রশ্নপত্র</h3>
      <p class="mut">প্রতিটি ছাত্র একই ধরনের প্রশ্ন পাবে, কিন্তু সংখ্যা আলাদা। একই নম্বর প্রশ্নে কোনো দুজনের প্রশ্ন মিলবে না। প্রতি ছাত্রের প্রশ্নপত্রের পরে তার রোল ভরাট করা OMR শিট থাকবে। ${made ? `এখন পর্যন্ত ${bn(made)} জনের প্রশ্নপত্র বানানো হয়েছে; আবার প্রিন্ট করলে একই প্রশ্ন আসবে।` : ''}</p>
      <label>কাদের জন্য</label>
      <div class="chk"><input type="radio" name="src" id="src_list" ${students.length ? 'checked' : 'disabled'}><span>ছাত্রের তালিকা থেকে (${bn(students.length)} জন${exam.batchId ? '' : ', এই শ্রেণির সব ব্যাচ'})</span></div>
      <div class="chk"><input type="radio" name="src" id="src_range" ${students.length ? '' : 'checked'}><span>নির্দিষ্ট সংখ্যক ছাত্র, রোল দিয়ে</span></div>
      <div class="row"><div><label>প্রথম রোল</label><input id="g_from" inputmode="numeric" value="1"></div><div><label>কতজন ছাত্র</label><input id="g_cnt" type="number" min="1" max="2000" value="${students.length || 50}"></div></div>
      <div class="chk"><input type="checkbox" id="g_q" checked><span>প্রশ্নপত্র</span></div>
      <div class="chk"><input type="checkbox" id="g_o" checked><span>রোল ভরাট করা OMR শিট</span></div>
      <button class="big" id="g_make">প্রশ্নপত্র বানাও ও প্রিন্ট / PDF</button>
      <p class="mut">PDF হিসেবে সেভ করলে নাম হবে <b>${esc(omrName(exam))}_Papers.pdf</b>। অনেক ছাত্র হলে PDF বানাতে একটু সময় লাগবে।</p><div id="g_msg"></div></div>
      <div class="card"><h3>নমুনা (প্রথম ছাত্রের প্রথম পাতা)</h3><div class="sheetprev" id="g_prev" style="background:#fff"></div></div>`;
    const pick = () => {
      if ($('src_list').checked) return students.map(s => ({ roll: normRoll(s.roll), name: s.name }));
      const from = +toEn($('g_from').value) || 1, n = Math.min(2000, Math.max(1, +$('g_cnt').value || 1));
      return Array.from({ length: n }, (_, i) => ({ roll: String(from + i), name: '' }));
    };
    const preview = () => { const list = pick().slice(0, 1); if (!list.length) return;
      const tmp = QGEN.makePapers({ seed: exam.qseed || exam.id, students: (exam.prolls && exam.prolls.length ? exam.prolls.slice(0, 1) : list), nQ: Math.min(exam.nQ, 20) }).papers[0];
      $('g_prev').innerHTML = `<style>${PAPER_CSS}</style><div style="width:210mm;transform-origin:0 0" id="g_sc">${paperPages(exam, tmp, inst)[0]}</div>`;
      const w = $('g_prev').clientWidth, sc = w / (210 * 3.78); $('g_sc').style.transform = `scale(${sc})`; $('g_prev').style.height = (297 * 3.78 * sc) + 'px'; $('g_prev').style.overflow = 'hidden'; };
    preview();
    $('g_make').onclick = async () => {
      const list = pick(); if (!list.length) return toast('ছাত্র নেই');
      const bad = list.find(s => normRoll(s.roll).length > exam.rollDigits); if (bad) return toast(`রোল ${bad.roll} এর অঙ্ক ${bn(exam.rollDigits)} এর বেশি। পরীক্ষার সেটিংসে রোলের ঘর বাড়াও।`, 4500);
      $('g_msg').innerHTML = '<p class="mut">প্রশ্ন বানানো হচ্ছে…</p>'; await new Promise(r => setTimeout(r, 30));
      const { papers, warn } = await makeExamPapers(exam, list);
      const pages = [];
      papers.forEach(p => {
        if ($('g_q').checked) pages.push(...paperPages(exam, p, inst));
        if ($('g_o').checked) for (let pg = 0; pg < tpl.pages; pg++) pages.push(SHEET.svg(tpl, D, { exam: `${line} · ${p.name || 'রোল ' + p.roll}`, fill: Object.assign({ roll: normRoll(p.roll).padStart(exam.rollDigits, '0') }, exam.code ? { code: exam.code } : {}), page: pg }));
      });
      $('g_msg').innerHTML = `<div class="probs">${bn(papers.length)} জনের প্রশ্নপত্র তৈরি, উত্তরপত্র অ্যাপে রাখা হয়েছে।${warn.length ? '<br>' + warn.map(esc).join('<br>') : ''}</div>`;
      printPages(pages, omrName(exam) + '_Papers');
    };
  }

  function printPages(svgs, name) {
    const w = window.open('', '_blank'); if (!w) return toast('পপ-আপ বন্ধ আছে, ব্রাউজারে অনুমতি দাও');
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(name || 'OMR_Sheet')}</title><link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Bengali:wght@400;700&display=swap" rel="stylesheet">
      <style>@page{size:A4;margin:0}body{margin:0}.pg{width:210mm;height:297mm;page-break-after:always;overflow:hidden}.pg:last-child{page-break-after:auto}svg{display:block}${PAPER_CSS}</style></head>
      <body>${svgs.map(s => s.startsWith('<svg') ? `<div class="pg">${s}</div>` : s).join('')}<script>document.fonts.ready.then(()=>setTimeout(()=>print(),400))<\/script></body></html>`);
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
    const students = (await examStudents(exam));
    const byRoll = new Map(students.map(s => [normRoll(s.roll), s]));
    const done = await DB.by('results', 'exam', exam.id);
    const doneRoll = new Map(done.map(r => [normRoll(r.roll), r]));
    const queue = [];
    el.innerHTML = `${miss.length ? `<div class="probs">উত্তরপত্রে ${miss.map(([s, n]) => (exam.sets.length ? 'সেট ' + exam.sets[s] + ': ' : '') + bn(n) + 'টি প্রশ্নের উত্তর নেই').join(', ')}। খাতা স্ক্যান করে রাখা যাবে, পরে <a href="#/exam/${exam.id}/key">উত্তরপত্র</a> দিলে নম্বর হিসাব হবে।</div>` : ''}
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
      const dg = splitDigits(tpl, res), P = tpl.pages;
      let page = P > 1 ? res.page : 0, seg = res.answers.slice();
      const off = () => (page || 0) * tpl.perPage, segLen = () => Math.max(0, Math.min(tpl.perPage, exam.nQ - off()));
      const r = { id: DB.uid(), examId: exam.id, roll: dg.rollStr || '', set: exam.sets.length ? res.set : 0, answers: [], at: Date.now() };
      const issues = [], warns = [];
      dg.roll.forEach((d, i) => { if (typeof d !== 'number') issues.push(`রোলের ${bn(i + 1)} নম্বর ঘরে ${WHY[d]}`); });
      const cl = design().codeLabel || 'কোড';
      dg.code.forEach((d, i) => { if (typeof d !== 'number') issues.push(`${cl}-এর ${bn(i + 1)} নম্বর ঘরে ${WHY[d]}`); });
      if (exam.code && dg.codeStr && dg.codeStr !== exam.code) issues.push(`এই খাতায় ${cl} ${dg.codeStr}, কিন্তু এই পরীক্ষার ${cl} ${exam.code}। অন্য পরীক্ষার খাতা কিনা দেখো।`);
      if (exam.sets.length && res.set == null) issues.push(`সেট কোড: ${WHY[res.setDigit] || 'পড়া যায়নি'}`);
      if (P > 1 && page == null) issues.push(`পাতা নম্বর: ${WHY[res.pageDigit] || 'পড়া যায়নি'}`);
      const setWarns = () => {
        warns.length = 0;
        const n = segLen(), q = i => bn(off() + i + 1);
        const qList = (arr, t) => { if (arr.length) warns.push(`${t}: প্রশ্ন ${arr.join(', ')}`); };
        qList(seg.slice(0, n).map((a, i) => a === -2 ? q(i) : 0).filter(Boolean), 'একাধিক উত্তর');
        qList(res.partial.filter(x => x <= n).map(x => q(x - 1)), 'অস্পষ্ট দাগ');
        qList(res.outside.filter(x => x <= n).map(x => q(x - 1)), 'দাগ বৃত্তের বাইরে');
      };
      // this page's answers go into the roll's full answer list; other pages come from what is already saved
      const rebase = () => {
        const prev = doneRoll.get(normRoll(r.roll));
        const base = prev && prev.answers && prev.answers.length === exam.nQ ? prev.answers.slice() : Array(exam.nQ).fill(-1);
        for (let i = 0; i < segLen(); i++) base[off() + i] = seg[i];
        r.answers = base;
        r.pagesDone = P > 1 ? [...new Set(((prev && prev.pagesDone) || []).concat(page == null ? [] : [page]))].sort() : [0];
      };
      const syncSeg = () => { if (r.answers.length) for (let i = 0; i < segLen(); i++) seg[i] = r.answers[off() + i]; };
      const keySeg = () => keyOf(exam, r.set, r.roll).slice(off(), off() + tpl.perPage);
      setWarns(); rebase();
      let canvas = OMR.rectify(res, tpl, keySeg());
      const view = () => {
        const st = byRoll.get(normRoll(r.roll)), prev = doneRoll.get(normRoll(r.roll));
        const g = grade(exam, r.answers, r.set, r.roll);
        const probs = issues.slice(), notes = [];
        if (r.roll && !st && students.length && !exam.perStudent) probs.push(`রোল ${r.roll} ছাত্রের তালিকায় নেই`);
        if (exam.perStudent && r.roll && !(exam.pkeys || {})[normRoll(r.roll)]) probs.push(`রোল ${r.roll} এর জন্য কোনো প্রশ্নপত্র বানানো হয়নি, তাই উত্তরপত্রও নেই।`);
        if (prev && prev.id !== r.id) {
          if (P === 1 || (prev.pagesDone || []).includes(page)) probs.push(`রোল ${r.roll} এর ${P > 1 ? `পাতা ${bn(page + 1)} ` : ''}খাতা আগেই সেভ আছে। সেভ করলে আগেরটা বদলে যাবে।`);
          else notes.push(`রোল ${r.roll} এর আগের পাতার সাথে জুড়ে যাবে।`);
        }
        if (P > 1) { const left = Array.from({ length: P }, (_, i) => i).filter(i => !r.pagesDone.includes(i)); if (left.length) notes.push(`বাকি পাতা: ${left.map(i => bn(i + 1)).join(', ')}`); }
        if (!g.nKey) notes.push('উত্তরপত্র এখনো দেওয়া হয়নি, তাই নম্বর ০ দেখাচ্ছে। উত্তরপত্র দিলে নিজে থেকে হিসাব হবে।');
        card.innerHTML = `<div class="row" style="align-items:flex-start"><div style="flex:1 1 200px">
          <div class="score">${g.nKey ? `${num(g.score)} <span class="mut">/ ${num(g.full)}</span>` : '<span class="mut">উত্তরপত্র নেই</span>'}</div>
          <div>রোল: <input id="rr" value="${esc(r.roll)}" style="width:130px;display:inline-block"> ${st ? `<b>${esc(st.name)}</b>` : ''}</div>
          ${P > 1 ? `<div style="margin-top:6px">পাতা: <select id="rp" style="width:90px;display:inline-block">${Array.from({ length: P }, (_, i) => `<option value="${i}" ${page === i ? 'selected' : ''}>${bn(i + 1)}</option>`).join('')}${page == null ? '<option selected value="">?</option>' : ''}</select></div>` : ''}
          ${exam.sets.length ? `<div style="margin-top:6px">সেট: <select id="rs" style="width:90px;display:inline-block">${exam.sets.map((s, i) => `<option value="${i}" ${r.set === i ? 'selected' : ''}>${esc(s)}</option>`).join('')}${r.set == null ? '<option selected value="">?</option>' : ''}</select></div>` : ''}
          <div class="mut" style="margin-top:6px">সঠিক ${bn(g.correct)} · ভুল ${bn(g.wrong)} · খালি ${bn(g.blank)}${g.invalid ? ' · অস্পষ্ট ' + bn(g.invalid) : ''}</div>
          ${probs.length ? `<div class="probs bad">${probs.map(esc).join('<br>')}</div>` : ''}${warns.length ? `<div class="probs">${warns.map(esc).join('<br>')}</div>` : ''}${notes.length ? `<div class="mut" style="margin-top:6px">${notes.map(esc).join('<br>')}</div>` : ''}
          <div class="row" style="margin-top:8px"><button class="btnok" id="sv">সেভ</button><button class="btn2" id="ed">উত্তর ঠিক করো</button><button class="btnr" id="dc">বাদ দাও</button></div>
          </div><div style="flex:1 1 240px"><img class="scanimg" src="${canvas.toDataURL('image/jpeg', 0.7)}"></div></div><div id="edbox"></div>`;
        card.querySelector('#rr').onchange = e => { syncSeg(); r.roll = toEn(e.target.value); issues.splice(0, issues.length, ...issues.filter(x => !x.startsWith('রোলের'))); rebase(); view(); };
        const rp = card.querySelector('#rp'); if (rp) rp.onchange = e => { syncSeg(); page = e.target.value === '' ? null : +e.target.value; issues.splice(0, issues.length, ...issues.filter(x => !x.startsWith('পাতা'))); setWarns(); rebase(); canvas = OMR.rectify(res, tpl, keySeg()); view(); };
        const rs = card.querySelector('#rs'); if (rs) rs.onchange = e => { r.set = e.target.value === '' ? null : +e.target.value; issues.splice(0, issues.length, ...issues.filter(x => !x.startsWith('সেট'))); canvas = OMR.rectify(res, tpl, keySeg()); view(); };
        card.querySelector('#dc').onclick = () => card.remove();
        card.querySelector('#ed').onclick = () => answerEditor(exam, r, card.querySelector('#edbox'), view, P > 1 ? [off(), off() + segLen()] : null);
        card.querySelector('#sv').onclick = () => save(true);
        return probs.length;
      };
      const save = async manual => {
        if (!r.roll) return toast('রোল নম্বর দাও');
        if (P > 1 && page == null) return toast('পাতা নম্বর বেছে নাও');
        if (exam.sets.length && r.set == null) return toast('সেট বেছে নাও');
        syncSeg(); rebase();
        const prev = doneRoll.get(normRoll(r.roll));
        if (prev && prev.id !== r.id) { r.id = prev.id; }
        const st = byRoll.get(normRoll(r.roll));
        const im = S.keepImg ? shrink(canvas, 2.5 / 4) : '';
        r.imgs = Object.assign({}, (prev && prev.imgs) || (prev && prev.img ? { 0: prev.img } : {}), im ? { [page || 0]: im } : {});
        r.img = r.imgs[0] || Object.values(r.imgs)[0] || '';
        Object.assign(r, grade(exam, r.answers, r.set, r.roll), { name: st ? st.name : (prev && prev.name) || '', studentId: st ? st.id : '' });
        await DB.put('results', r); doneRoll.set(normRoll(r.roll), Object.assign({}, r));
        const left = P > 1 ? Array.from({ length: P }, (_, i) => i).filter(i => !r.pagesDone.includes(i)) : [];
        card.innerHTML = `<div class="row"><div class="grow"><b>রোল ${esc(r.roll)}</b> ${esc(r.name)} ${exam.sets.length ? '· সেট ' + esc(exam.sets[r.set]) : ''}${P > 1 ? ` · পাতা ${bn(page + 1)}` : ''}${left.length ? ` <span class="mut">(বাকি পাতা ${left.map(i => bn(i + 1)).join(', ')})</span>` : ''}</div><span class="pill ok">${r.nKey ? num(r.score) + ' নম্বর · ' : ''}সেভ হয়েছে</span></div>`;
        if (manual) toast('সেভ হয়েছে');
      };
      const nProb = view();
      if ($('s_auto') && $('s_auto').checked && !nProb && !warns.length) await save(false);
    }
  }
  function shrink(canvas, f) {
    const c = document.createElement('canvas'); c.width = Math.round(canvas.width * f); c.height = Math.round(canvas.height * f);
    c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.6);
  }
  function answerEditor(exam, r, box, after, range) {
    const key = keyOf(exam, r.set, r.roll);
    const ACode = { '-2': 'একাধিক', '-3': 'অস্পষ্ট', '-4': 'বাইরে' };
    const [lo, hi] = range || [0, r.answers.length];
    box.innerHTML = `<p class="mut">ছাত্রের দাগ ঠিকমতো পড়া না হলে এখানে ঠিক করো। নীল বর্ডার = সঠিক উত্তর।</p><div class="keygrid">${r.answers.slice(lo, hi).map((a, j) => { const i = lo + j; return `<div class="kq ${a < -1 ? 'flag' : ''}" title="${ACode[a] || ''}"><b>${bn(i + 1)}</b>${Array.from({ length: exam.nOpt }, (_, o) =>
      `<button class="op ${a === o ? (key[i] === o ? 'good' : 'wrong') : ''} ${key[i] === o ? 'key' : ''}" data-q="${i}" data-o="${o}">${optLab(exam, o)}</button>`).join('')}</div>`; }).join('')}</div>
      <button class="big btn2" id="edok">ঠিক আছে</button>`;
    box.querySelectorAll('.op').forEach(b => b.onclick = () => { const q = +b.dataset.q, o = +b.dataset.o; r.answers[q] = r.answers[q] === o ? -1 : o; r.edited = true; answerEditor(exam, r, box, after, range); });
    box.querySelector('#edok').onclick = () => { box.innerHTML = ''; after(); };
  }

  // ---------- results ----------
  async function resultsTab(exam, el) {
    const rs = await DB.by('results', 'exam', exam.id);
    const students = (await examStudents(exam));
    rs.sort((a, b) => b.score - a.score || (+a.roll || 0) - (+b.roll || 0));
    let rank = 0, last = null; rs.forEach((r, i) => { if (r.score !== last) { rank = i + 1; last = r.score; } r.rank = rank; });
    if (!rs.length) { el.innerHTML = '<div class="card empty">এখনো কোনো খাতা স্ক্যান হয়নি।</div>'; return; }
    const sc = rs.map(r => r.score), avg = sc.reduce((a, b) => a + b, 0) / sc.length;
    const seen = new Set(rs.map(r => normRoll(r.roll))), absent = students.filter(s => !seen.has(normRoll(s.roll)));
    // per question analysis
    const P = tplOf(exam).pages, pagesLeft = r => P > 1 ? Array.from({ length: P }, (_, i) => i).filter(i => !(r.pagesDone || [0]).includes(i)) : [];
    const noKey = keyMissing(exam).length;
    const qa = Array.from({ length: exam.nQ }, (_, i) => { let c = 0, n = 0; rs.forEach(r => { const k = keyOf(exam, r.set, r.roll)[i]; if (k == null) return; n++; if (r.answers[i] === k) c++; }); return n ? c / n : null; });
    el.innerHTML = `${noKey ? `<div class="probs noprint">উত্তরপত্র অসম্পূর্ণ, তাই নম্বর পুরো হিসাব হয়নি। <a href="#/exam/${exam.id}/key">উত্তরপত্র দাও</a>, সব খাতার নম্বর নিজে থেকে হিসাব হবে।</div>` : ''}
      <div class="card"><div class="mut">${esc(examLine(exam))}</div><div class="stat"><div><b>${bn(rs.length)}</b>খাতা</div><div><b>${num(Math.max(...sc))}</b>সর্বোচ্চ</div><div><b>${num(avg)}</b>গড়</div><div><b>${num(Math.min(...sc))}</b>সর্বনিম্ন</div><div><b>${num(rs[0].full)}</b>পূর্ণমান</div></div>
      <div class="row noprint" style="margin-top:10px"><button id="r_csv">Excel (CSV) ডাউনলোড</button><button class="btn2" id="r_print">মেধাতালিকা প্রিন্ট</button></div></div>
      <div class="card"><h3>মেধাতালিকা</h3><div class="scroll"><table><tr><th>মেধা</th><th>রোল</th><th>নাম</th>${exam.sets.length ? '<th>সেট</th>' : ''}<th class="n">সঠিক</th><th class="n">ভুল</th><th class="n">খালি</th><th class="n">নম্বর</th></tr>
      ${rs.map(r => `<tr data-id="${r.id}" style="cursor:pointer"><td>${bn(r.rank)}</td><td>${esc(r.roll)}</td><td>${esc(r.name)}${pagesLeft(r).length ? ` <span class="pill">পাতা ${pagesLeft(r).map(i => bn(i + 1)).join(', ')} বাকি</span>` : ''}</td>${exam.sets.length ? `<td>${esc(exam.sets[r.set] || '')}</td>` : ''}<td class="n">${bn(r.correct)}</td><td class="n">${bn(r.wrong)}</td><td class="n">${bn(r.blank)}</td><td class="n"><b>${num(r.score)}</b></td></tr>`).join('')}</table></div></div>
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
      const csv = '\ufeff' + [head].concat(rows).map(row => row.map(v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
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
      Object.assign(r, grade(exam, r.answers, r.set, r.roll));
      main.innerHTML = `<div class="card"><div class="score">${num(r.score)} <span class="mut">/ ${num(r.full)}</span></div><div><b>${esc(r.name)}</b> · রোল ${esc(r.roll)} ${exam.sets.length ? '· সেট ' + esc(exam.sets[r.set]) : ''}</div>
        <div class="mut">সঠিক ${bn(r.correct)} · ভুল ${bn(r.wrong)} · খালি ${bn(r.blank)} · ${esc(exam.name)}</div>${r.edited ? '<div class="mut">হাতে সংশোধন করা হয়েছে</div>' : ''}</div>
        <div class="card" id="edbox"></div>
        ${Object.entries(r.imgs || (r.img ? { 0: r.img } : {})).map(([p, im]) => `<div class="card">${Object.keys(r.imgs || {}).length > 1 ? `<b>পাতা ${bn(+p + 1)}</b>` : ''}<img class="scanimg" src="${im}"></div>`).join('')}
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
    const IC = Object.keys(instClasses());
    main.innerHTML = `<div class="card"><h3>নতুন ব্যাচ</h3><div class="row"><select id="b_cls" style="flex:0 1 170px">${IC.map(k => `<option value="${k}">${esc(clsName(k))}</option>`).join('')}<option value="">শ্রেণি ছাড়া</option></select><input id="b_name" placeholder="ব্যাচের নাম, যেমন: সকাল ৮টা"><button id="b_add" style="flex:0 0 auto">যোগ করো</button></div></div>
      ${(IC.concat([''])).map(k => { const list = bs.filter(b => (b.cls || '') === k); if (!list.length) return '';
        return `<div class="card list"><h3>${k ? esc(clsName(k)) : 'শ্রেণি ছাড়া'}</h3>${list.map(b => `<div class="item" data-id="${b.id}"><div class="grow"><b>${esc(b.name)}</b></div><span class="pill">${bn(st.filter(s => s.batchId === b.id).length)} জন</span></div>`).join('')}</div>`; }).join('')
      || '<div class="card empty">কোনো ব্যাচ নেই। শ্রেণি বেছে ব্যাচের নাম দিয়ে যোগ করো, তারপর ব্যাচে ঢুকে ছাত্র যোগ বা Excel থেকে ইমপোর্ট করো।</div>'}
      ${bs.filter(b => b.cls && !IC.includes(b.cls)).length ? `<div class="card list"><h3>অন্যান্য</h3>${bs.filter(b => b.cls && !IC.includes(b.cls)).map(b => `<div class="item" data-id="${b.id}"><div class="grow"><b>${esc(b.name)}</b> <span class="mut">${esc(clsName(b.cls))}</span></div></div>`).join('')}</div>` : ''}`;
    $('b_add').onclick = async () => { const n = $('b_name').value.trim(); if (!n) return toast('ব্যাচের নাম দাও'); const id = DB.uid(); await DB.put('batches', { id, name: n, cls: $('b_cls').value }); location.hash = '#/batch/' + id; };
    main.querySelectorAll('.item').forEach(el => el.onclick = () => location.hash = '#/batch/' + el.dataset.id);
  });

  // student import: column names people are likely to use, in Bengali or English
  const COLS = [['roll', 'রোল *', /রোল|roll/i], ['name', 'নাম *', null], ['school', 'স্কুল / কলেজ', /স্কুল|কলেজ|school|college|institut|প্রতিষ্ঠান/i],
    ['father', 'বাবার মোবাইল', /বাবা|পিতা|father/i], ['mother', 'মায়ের মোবাইল', /মায়ের|মাতা|মা\b|mother/i], ['phone', 'ছাত্রের মোবাইল', /মোবাইল|ফোন|phone|mobile|contact|নম্বর|number/i], ['name', '', /নাম|name/i]];
  const TEMPLATE_HEAD = ['রোল *', 'নাম *', 'স্কুল / কলেজ', 'ছাত্রের মোবাইল', 'বাবার মোবাইল', 'মায়ের মোবাইল'];
  const TEMPLATE_KEYS = ['roll', 'name', 'school', 'phone', 'father', 'mother'];
  function loadXLSX() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    return new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
      sc.onload = () => ok(window.XLSX); sc.onerror = () => no(new Error('Excel পড়ার অংশটা লোড হয়নি। ইন্টারনেট চালু করে আবার চেষ্টা করো, অথবা CSV ফাইল দাও।')); document.head.appendChild(sc); });
  }
  function parseCSV(t) {
    const rows = [[]]; let cur = '', q = false;
    for (let i = 0; i < t.length; i++) { const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
      else if (c === '"') q = true; else if (c === ',' || c === '\t' || c === ';') { rows[rows.length - 1].push(cur); cur = ''; }
      else if (c === '\n') { rows[rows.length - 1].push(cur); cur = ''; rows.push([]); } else if (c !== '\r') cur += c; }
    rows[rows.length - 1].push(cur);
    return rows;
  }
  const phoneOf = v => { let p = toEn(v).replace(/[^\d+]/g, ''); if (/^1\d{9}$/.test(p)) p = '0' + p; if (/^8801\d{9}$/.test(p)) p = '0' + p.slice(3); return p; };
  function rowsToStudents(rows) {
    rows = rows.map(r => (r || []).map(c => String(c == null ? '' : c).trim()));
    // header row = first row (within the first 10) that has a roll column and a name column
    let hi = -1, map = null;
    for (let i = 0; i < Math.min(10, rows.length) && hi < 0; i++) {
      const m = {};
      rows[i].forEach((h, c) => { const hit = COLS.find(([k, , re]) => re && re.test(h) && m[k] == null); if (hit) m[hit[0]] = c; });
      if (m.roll != null && m.name != null) { hi = i; map = m; }
    }
    if (hi < 0) { map = {}; TEMPLATE_KEYS.forEach((k, i) => map[k] = i); }
    const out = [], bad = [];
    rows.slice(hi + 1).forEach((r, j) => {
      if (!r.some(Boolean)) return;
      const g = k => map[k] != null ? r[map[k]] || '' : '';
      const roll = toEn(g('roll')).replace(/\.0+$/, ''), name = g('name');
      const line = hi + 2 + j;
      if (!/^\d+$/.test(roll)) return bad.push(`লাইন ${bn(line)}: রোল "${g('roll')}" ঠিক নেই`);
      if (!name) return bad.push(`লাইন ${bn(line)}: নাম নেই`);
      out.push({ roll, name, school: g('school'), phone: phoneOf(g('phone')), father: phoneOf(g('father')), mother: phoneOf(g('mother')) });
    });
    return { list: out, bad, header: hi >= 0 };
  }
  async function downloadTemplate() {
    const sample = [['101', 'মোঃ রহিম উদ্দিন', 'আদর্শ উচ্চ বিদ্যালয়', '01711000000', '01811000000', ''], ['102', 'ফাতেমা আক্তার', '', '', '01911000000', '01611000000']];
    try {
      const X = await loadXLSX();
      const ws = X.utils.aoa_to_sheet([TEMPLATE_HEAD].concat(sample));
      ws['!cols'] = [{ wch: 10 }, { wch: 26 }, { wch: 26 }, { wch: 16 }, { wch: 16 }, { wch: 16 }];
      // keep phone and roll columns as text so Excel doesn't drop leading zeros
      for (let r = 1; r <= 400; r++) ['A', 'D', 'E', 'F'].forEach(c => { const a = c + (r + 1), cell = ws[a]; if (cell) { cell.t = 's'; cell.v = String(cell.v); cell.z = '@'; } });
      const help = X.utils.aoa_to_sheet([['কীভাবে পূরণ করবে'], ['১. প্রথম লাইনের কলামের নাম বদলাবে না।'], ['২. রোল আর নাম দিতেই হবে। বাকি কলাম ঐচ্ছিক, খালি রাখা যাবে।'],
        ['৩. রোল শুধু সংখ্যা (যেমন 101)। একই ব্যাচে একই রোল দুবার দিলে শেষেরটা থাকবে।'], ['৪. উদাহরণের দুই লাইন মুছে নিজের ছাত্রদের তথ্য বসাও।'], ['৫. সেভ করে অ্যাপে ব্যাচের পাতায় "Excel থেকে ইমপোর্ট" চাপো।']]);
      help['!cols'] = [{ wch: 70 }];
      const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'ছাত্র'); X.utils.book_append_sheet(wb, help, 'নিয়ম');
      X.writeFile(wb, 'ছাত্র-ইমপোর্ট-টেমপ্লেট.xlsx');
    } catch (e) {
      const csv = '\ufeff' + [TEMPLATE_HEAD].concat(sample).map(r => r.map(v => `"${v}"`).join(',')).join('\r\n');
      download(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'ছাত্র-ইমপোর্ট-টেমপ্লেট.csv'); toast('Excel অংশ লোড হয়নি, তাই CSV টেমপ্লেট দেওয়া হলো', 4000);
    }
  }
  async function readStudentFile(f) {
    if (/\.(csv|txt)$/i.test(f.name)) return rowsToStudents(parseCSV((await f.text()).replace(/^\ufeff/, '')));
    const X = await loadXLSX(), wb = X.read(await f.arrayBuffer());
    const ws = wb.Sheets[wb.SheetNames[0]];
    return rowsToStudents(X.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' }));
  }

  route(/^\/batch\/([^/]+)$/, async id => {
    const b = await DB.get('batches', id); if (!b) { location.hash = '#/batches'; return; }
    head(b.name, '#/batches');
    const list = (await DB.by('students', 'batch', id)).sort((x, y) => (+x.roll || 0) - (+y.roll || 0) || String(x.roll).localeCompare(y.roll));
    const IC = [...new Set(Object.keys(instClasses()).concat(b.cls ? [b.cls] : []))];
    main.innerHTML = `<div class="card"><h3>Excel থেকে ছাত্র ইমপোর্ট</h3><p class="mut">প্রথমে টেমপ্লেট নামাও, সেখানে ছাত্রদের তথ্য বসিয়ে সেভ করো, তারপর ইমপোর্ট চাপো। রোল আর নাম দিতেই হবে; স্কুল/কলেজ, ছাত্রের মোবাইল, বাবার মোবাইল, মায়ের মোবাইল ঐচ্ছিক। .xlsx, .xls আর .csv চলবে।</p>
      <div class="row"><button class="btn2" id="x_tpl">⬇️ টেমপ্লেট ডাউনলোড</button><button id="x_imp">📥 Excel থেকে ইমপোর্ট</button></div><div id="x_prev"></div></div>
      <div class="card"><h3>একজন ছাত্র যোগ করো</h3><div class="row"><input id="s_roll" placeholder="রোল *" inputmode="numeric" style="flex:0 1 110px"><input id="s_name" placeholder="নাম *"></div>
      <div class="row"><input id="s_school" placeholder="স্কুল / কলেজ"><input id="s_phone" placeholder="ছাত্রের মোবাইল" inputmode="tel"></div>
      <div class="row"><input id="s_father" placeholder="বাবার মোবাইল" inputmode="tel"><input id="s_mother" placeholder="মায়ের মোবাইল" inputmode="tel"><button id="s_add" style="flex:0 0 auto">যোগ</button></div></div>
      <div class="card"><h3>ছাত্র (${bn(list.length)})</h3>${list.length ? `<div class="scroll"><table><tr><th>রোল</th><th>নাম</th><th>স্কুল/কলেজ</th><th>ছাত্র</th><th>বাবা</th><th>মা</th><th></th></tr>${list.map(s => `<tr><td>${esc(s.roll)}</td><td>${esc(s.name)}</td><td>${esc(s.school || '')}</td><td>${esc(s.phone || '')}</td><td>${esc(s.father || '')}</td><td>${esc(s.mother || '')}</td><td><button class="btnr" data-del="${s.id}" style="padding:4px 9px">✕</button></td></tr>`).join('')}</table></div>` : '<div class="empty">এখনো কোনো ছাত্র নেই।</div>'}</div>
      <div class="card"><h3>ব্যাচ</h3><div class="row"><select id="b_cls2" style="flex:0 1 170px">${IC.map(k => `<option value="${k}" ${k === b.cls ? 'selected' : ''}>${esc(clsName(k))}</option>`).join('')}<option value="" ${b.cls ? '' : 'selected'}>শ্রেণি ছাড়া</option></select><input id="b_rename" value="${esc(b.name)}"><button class="btn2" id="b_ren" style="flex:0 0 auto">সেভ</button></div>
      <button class="btnr" id="b_del" style="margin-top:8px">ব্যাচ মুছে ফেলো</button></div>`;
    const exists = r => list.find(s => normRoll(s.roll) === normRoll(r));
    $('x_tpl').onclick = downloadTemplate;
    $('x_imp').onclick = () => { const i = $('anyfile'); i.accept = '.xlsx,.xls,.csv,.ods,text/csv'; i.onchange = async () => { const f = i.files[0]; i.value = ''; if (!f) return;
      $('x_prev').innerHTML = '<p class="mut">ফাইল পড়া হচ্ছে…</p>';
      let got; try { got = await readStudentFile(f); } catch (e) { $('x_prev').innerHTML = `<div class="probs bad">${esc(e.message)}</div>`; return; }
      const seen = new Map(); got.list.forEach(s => seen.set(normRoll(s.roll), s)); const uniq = [...seen.values()], dup = got.list.length - uniq.length;
      const upd = uniq.filter(s => exists(s.roll)).length;
      $('x_prev').innerHTML = `<div class="probs ${uniq.length ? '' : 'bad'}" style="margin-top:10px"><b>${esc(f.name)}</b>: ${bn(uniq.length)} জন ছাত্র পাওয়া গেছে${upd ? ` (এর মধ্যে ${bn(upd)} জন আগে থেকেই আছে, তাদের তথ্য বদলে যাবে)` : ''}।${dup ? ` একই রোল ${bn(dup)} বার দুবার এসেছে, শেষেরটা রাখা হবে।` : ''}${got.header ? '' : ' প্রথম লাইনে কলামের নাম পাওয়া যায়নি, তাই টেমপ্লেটের ক্রম ধরে পড়া হয়েছে।'}
        ${got.bad.length ? `<br>বাদ যাবে ${bn(got.bad.length)}টি লাইন: ${got.bad.slice(0, 8).map(esc).join('; ')}${got.bad.length > 8 ? '…' : ''}` : ''}</div>
        ${uniq.length ? `<div class="scroll" style="max-height:220px"><table><tr><th>রোল</th><th>নাম</th><th>স্কুল/কলেজ</th><th>ছাত্র</th><th>বাবা</th><th>মা</th></tr>${uniq.slice(0, 50).map(s => `<tr><td>${esc(s.roll)}</td><td>${esc(s.name)}</td><td>${esc(s.school)}</td><td>${esc(s.phone)}</td><td>${esc(s.father)}</td><td>${esc(s.mother)}</td></tr>`).join('')}</table></div>${uniq.length > 50 ? `<p class="mut">আরও ${bn(uniq.length - 50)} জন…</p>` : ''}
        <button class="big btnok" id="x_go">${bn(uniq.length)} জন ছাত্র যোগ করো</button>` : ''}`;
      if (uniq.length) $('x_go').onclick = async () => {
        await DB.putMany('students', uniq.map(s => { const ex = exists(s.roll); return Object.assign({ id: ex ? ex.id : DB.uid(), batchId: id }, s); }));
        toast(`${bn(uniq.length)} জন ছাত্র যোগ হয়েছে`); go(); };
    }; i.click(); };
    $('s_add').onclick = async () => {
      const roll = toEn($('s_roll').value), name = $('s_name').value.trim(); if (!roll || !name) return toast('রোল আর নাম দুটোই দাও');
      if (!/^\d+$/.test(roll)) return toast('রোল শুধু সংখ্যা হবে');
      const ex = exists(roll); await DB.put('students', { id: ex ? ex.id : DB.uid(), batchId: id, roll, name, school: $('s_school').value.trim(), phone: phoneOf($('s_phone').value), father: phoneOf($('s_father').value), mother: phoneOf($('s_mother').value) }); go();
    };
    main.querySelectorAll('[data-del]').forEach(x => x.onclick = async () => { await DB.del('students', x.dataset.del); go(); });
    $('b_ren').onclick = async () => { b.name = $('b_rename').value.trim() || b.name; b.cls = $('b_cls2').value; await DB.put('batches', b); toast('সেভ হয়েছে'); go(); };
    $('b_del').onclick = async () => { if (!confirm(`"${b.name}" ব্যাচ আর এর ${list.length} জন ছাত্র মুছে যাবে। নিশ্চিত?`)) return;
      for (const s of list) await DB.del('students', s.id); await DB.del('batches', id); location.hash = '#/batches'; };
  });

  // ---------- institution registration ----------
  route(/^\/register$/, async () => {
    const first = !S.inst, I = Object.assign({ name: '', type: 'কোচিং সেন্টার', head: '', mobile: '', email: '', address: '', district: '', est: '', classes: {}, custom: {} }, S.inst || {});
    head(first ? 'প্রতিষ্ঠান নিবন্ধন' : 'প্রতিষ্ঠানের তথ্য', first ? '' : '#/settings');
    const cls = JSON.parse(JSON.stringify(I.classes || {}));
    const custom = JSON.parse(JSON.stringify(I.custom || {}));
    let logo = design().logo || '';
    main.innerHTML = `${first ? '<div class="card"><b>স্বাগতম!</b><div class="mut">শুরুতে তোমার প্রতিষ্ঠানের তথ্য দাও আর কোন কোন শ্রেণি ও বিষয় পড়াও সেটা বেছে নাও। পরীক্ষা বানানোর সময় এখান থেকেই শ্রেণি আর বিষয় আসবে। পরে সেটিংস থেকে বদলানো যাবে।</div></div>' : ''}
      <div class="card"><h3>প্রতিষ্ঠানের তথ্য</h3>
      <label>প্রতিষ্ঠানের নাম *</label><input id="i_name" value="${esc(I.name)}" placeholder="যেমন: আনন্দ কোচিং সেন্টার">
      <div class="row"><div><label>ধরন</label><select id="i_type">${['কোচিং সেন্টার', 'স্কুল', 'কলেজ', 'মাদ্রাসা', 'প্রাইভেট শিক্ষক', 'অন্যান্য'].map(t => `<option ${t === I.type ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div><label>প্রতিষ্ঠার সাল</label><input id="i_est" inputmode="numeric" value="${esc(I.est)}"></div></div>
      <div class="row"><div><label>পরিচালক / প্রধান শিক্ষকের নাম</label><input id="i_head" value="${esc(I.head)}"></div><div><label>মোবাইল *</label><input id="i_mobile" inputmode="tel" value="${esc(I.mobile)}"></div></div>
      <div class="row"><div><label>ইমেইল</label><input id="i_email" type="email" value="${esc(I.email)}"></div><div><label>জেলা</label><input id="i_district" value="${esc(I.district)}"></div></div>
      <label>ঠিকানা</label><input id="i_address" value="${esc(I.address)}">
      <label>লোগো</label><div class="row"><div id="i_logoprev" style="flex:0 0 56px"></div><button class="btn2" id="i_logo">লোগো বেছে নাও</button></div></div>
      <div class="card"><h3>কোন শ্রেণি পড়াও?</h3><p class="mut">শ্রেণিতে টিক দিলে নিচে সেই শ্রেণির বিষয়গুলো আসবে। যে বিষয়গুলো পড়াও সেগুলো বেছে নাও, তালিকায় না থাকলে নিজে যোগ করো।</p>
      <div class="row" id="i_cls" style="flex-wrap:wrap"></div></div><div id="i_subj"></div>
      <button class="big" id="i_save">${first ? 'নিবন্ধন সম্পন্ন করো' : 'সেভ করো'}</button>`;
    const drawLogo = () => { $('i_logoprev').innerHTML = logo ? `<img src="${logo}" style="width:48px;height:48px;object-fit:contain;border-radius:50%">` : '<span class="mut">নেই</span>'; };
    const draw = () => {
      $('i_cls').innerHTML = CLASSES.map(([k, n]) => `<label class="chk" style="flex:0 0 auto;color:inherit;font-size:15px;border:1px solid #ccd;border-radius:10px;padding:6px 10px;margin:0"><input type="checkbox" data-c="${k}" ${cls[k] ? 'checked' : ''}> ${n}</label>`).join('');
      $('i_subj').innerHTML = CLASSES.filter(([k]) => cls[k]).map(([k, n]) => {
        const all = [...new Set(SUBJ[k].concat(custom[k] || [], cls[k]))];
        return `<div class="card"><h3>${n}: বিষয় (${bn(cls[k].length)}টি বাছা)</h3><div class="row" style="flex-wrap:wrap">${all.map(sb => `<label class="chk" style="flex:0 0 auto;color:inherit;font-size:14px;margin:0 6px 4px 0"><input type="checkbox" data-k="${k}" data-s="${esc(sb)}" ${cls[k].includes(sb) ? 'checked' : ''}> ${esc(sb)}</label>`).join('')}</div>
          <div class="row" style="margin-top:6px"><input id="i_new_${k}" placeholder="অন্য বিষয়ের নাম"><button class="btn2" data-add="${k}" style="flex:0 0 auto">যোগ করো</button><button class="btn2" data-allk="${k}" style="flex:0 0 auto">সব</button></div></div>`;
      }).join('');
      main.querySelectorAll('[data-c]').forEach(x => x.onchange = () => { if (x.checked) cls[x.dataset.c] = cls[x.dataset.c] || []; else delete cls[x.dataset.c]; draw(); });
      main.querySelectorAll('[data-k]').forEach(x => x.onchange = () => { const a = cls[x.dataset.k]; const sb = x.dataset.s;
        if (x.checked) { if (!a.includes(sb)) a.push(sb); } else a.splice(a.indexOf(sb), 1);
        x.closest('.card').querySelector('h3').textContent = `${clsName(x.dataset.k)}: বিষয় (${bn(a.length)}টি বাছা)`; });
      main.querySelectorAll('[data-add]').forEach(b => b.onclick = () => { const k = b.dataset.add, v = $('i_new_' + k).value.trim(); if (!v) return;
        custom[k] = custom[k] || []; if (!custom[k].includes(v)) custom[k].push(v); if (!cls[k].includes(v)) cls[k].push(v); draw(); });
      main.querySelectorAll('[data-allk]').forEach(b => b.onclick = () => { const k = b.dataset.allk; cls[k] = [...new Set(SUBJ[k].concat(custom[k] || [], cls[k]))]; draw(); });
    };
    drawLogo(); draw();
    $('i_logo').onclick = () => { const i = $('anyfile'); i.accept = 'image/*'; i.onchange = async () => { const f = i.files[0]; i.value = ''; if (!f) return;
      const img = await loadImg(f), c = document.createElement('canvas'), k = Math.min(1, 300 / Math.max(img.width, img.height)); c.width = img.width * k; c.height = img.height * k;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); logo = c.toDataURL('image/png'); drawLogo(); }; i.click(); };
    $('i_save').onclick = async () => {
      const v = k => $('i_' + k).value.trim();
      const n = { name: v('name'), type: $('i_type').value, est: v('est'), head: v('head'), mobile: toEn(v('mobile')), email: v('email'), district: v('district'), address: v('address'), classes: cls, custom };
      if (!n.name) return toast('প্রতিষ্ঠানের নাম দাও');
      if (!/^\+?\d[\d -]{5,}$/.test(n.mobile)) return toast('সঠিক মোবাইল নম্বর দাও');
      if (!Object.keys(cls).length) return toast('অন্তত একটা শ্রেণি বেছে নাও');
      const empty = Object.keys(cls).filter(k => !cls[k].length); if (empty.length) return toast(`${empty.map(clsName).join(', ')}: অন্তত একটা বিষয় বেছে নাও`, 4000);
      const old = S.inst, D = design();
      // the sheet header follows the institution unless the person already changed it in the designer
      if (!old || D.title === old.name || D.title === SHEET.DEFAULT_DESIGN.title) D.title = n.name;
      const addr = [n.address, n.mobile].filter(Boolean).join(' · '), oldAddr = old ? [old.address, old.mobile].filter(Boolean).join(' · ') : '';
      if (!D.address || D.address === oldAddr) D.address = addr;
      D.logo = logo;
      S.inst = n; S.design = D; n.created = (old && old.created) || Date.now();
      await DB.setKV('settings', S); toast('সেভ হয়েছে');
      location.hash = first ? '#/' : '#/settings';
    };
  });

  // ---------- settings ----------
  route(/^\/settings$/, async () => {
    head('সেটিংস');
    main.innerHTML = `<a class="card" href="#/register" style="display:flex;align-items:center;gap:12px;text-decoration:none;color:inherit"><span style="font-size:28px">🏫</span><div class="grow"><b>${esc((S.inst || {}).name || 'প্রতিষ্ঠানের তথ্য')}</b><div class="mut">প্রতিষ্ঠানের তথ্য, শ্রেণি আর বিষয়: ${esc(Object.keys(instClasses()).map(clsName).join(', ') || 'কিছু বাছা হয়নি')}</div></div><span>›</span></a>
      <a class="card" href="#/design" style="display:flex;align-items:center;gap:12px;text-decoration:none;color:inherit"><span style="font-size:28px">🎨</span><div class="grow"><b>OMR শিট ডিজাইন</b><div class="mut">কোচিংয়ের নাম, লোগো, রং, কোন ঘর থাকবে, নির্দেশনা</div></div><span>›</span></a>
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
    const draw = () => { read(); try { $('d_prev').innerHTML = SHEET.svg(SHEET.paged(pv), cur, { exam: pvLine }); } catch (e) { $('d_prev').innerHTML = `<div class="probs bad">${esc(e.message)}</div>`; } };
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
