// OMR checker app: exams, custom sheets, phone scanning, grading, results. Data lives on the device (IndexedDB); with an online account it is also synced (sync.js).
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
  // per set: { questionIndex: { m: marks, who: 'all' | 'answered' } } (not for per-student papers)
  const bonusOf = (exam, set) => exam.perStudent ? {} : ((exam.bonus || {})[set || 0] || {});
  function grade(exam, answers, set, roll, zero) {
    const key = keyOf(exam, set, roll);
    let c = 0, w = 0, b = 0, inv = 0, nKey = 0, bonus = 0, nb = 0;
    const B = bonusOf(exam, set);
    answers.forEach((a, i) => {
      // a question marked as wrong-key / invalid: everyone (or everyone who marked something) gets the set marks
      const x = B[i]; if (x) { nKey++; nb++; if (x.who !== 'answered' || a >= 0 || a < -1) bonus += +x.m || 0; return; }
      const k = key[i]; if (k == null || k < 0) return; nKey++;
      if (a === k) c++;
      else if (a === -1) b++;
      else if (a < -1) { inv++; if (exam.invalidWrong) w++; else b++; }
      else w++;
    });
    const score = zero ? 0 : Math.round((c * exam.mark - w * exam.neg + bonus) * 100) / 100;
    return { correct: c, wrong: w, blank: b, invalid: inv, nKey, bonus: Math.round(bonus * 100) / 100, nBonus: nb, score, full: Math.round(nKey * exam.mark * 100) / 100 };
  }
  const setName = (exam, i) => exam.sets.length ? exam.sets[i] : '';
  // the printed sheet can have more question rows than the exam uses (pre-printed stock sheets): only 1..nQ are graded
  const tplOf = exam => SHEET.paged({ nQ: Math.max(exam.nQ, exam.sheetQ || 0), nOpt: exam.nOpt, rollDigits: exam.rollDigits,
    sets: (exam.sheetSets || 0) > exam.sets.length ? SHEET.LABELS[exam.lang || 'bn'].slice(0, exam.sheetSets) : exam.sets, codeDigits: exam.codeDigits || 0, lang: exam.lang, mobile: !!exam.mobile });
  // sheet pages that actually hold graded questions (a big stock sheet may have unused later pages)
  const needP = exam => { const t = tplOf(exam); return Math.max(1, Math.ceil(exam.nQ / t.perPage)); };
  // the sheet header (name, address, logo) always comes from the institution's registration
  const instAddr = I => [I.address, I.district, I.mobile].filter(Boolean).join(' · ');
  const design = () => { const D = Object.assign({}, SHEET.DEFAULT_DESIGN, S.design || {}), I = S.inst;
    if (I) { D.title = I.name || D.title; D.address = instAddr(I); D.logo = I.logo || ''; if (I.subtitle != null) D.subtitle = I.subtitle; }
    return D; };
  // the reader returns roll and code digit columns together, in its own column order: split them back
  function splitDigits(tpl, res) {
    const order = [...new Set(tpl.r.map(p => p[0]))].sort(), at = c => res.rollDigits[order.indexOf(c)];
    const roll = Array.from({ length: tpl.rollDigits }, (_, c) => at(c)), code = Array.from({ length: tpl.codeDigits }, (_, c) => at(tpl.rollDigits + c));
    const ok = a => a.every(d => typeof d === 'number');
    const mob = Array.from({ length: tpl.mobDigits || 0 }, (_, c) => at(tpl.rollDigits + tpl.codeDigits + c));
    return { roll, code, mob, rollStr: ok(roll) ? roll.join('') : null, codeStr: ok(code) ? code.join('') : null, mobStr: mob.length && ok(mob) ? '01' + mob.join('') : null };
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
  // board subject codes (SSC / HSC); a code the teacher types once for a subject is remembered in S.subjCodes and wins
  const BCODE = {
    SSC: { 'বাংলা': '101', 'ইংরেজি': '107', 'গণিত': '109', 'উচ্চতর গণিত': '126', 'পদার্থবিজ্ঞান': '136', 'রসায়ন': '137', 'জীববিজ্ঞান': '138', 'তথ্য ও যোগাযোগ প্রযুক্তি': '154', 'বাংলাদেশ ও বিশ্বপরিচয়': '150', 'হিসাববিজ্ঞান': '146', 'ব্যবসায় উদ্যোগ': '143', 'ফিন্যান্স ও ব্যাংকিং': '152', 'ভূগোল': '110', 'ইতিহাস': '153', 'পৌরনীতি': '140', 'অর্থনীতি': '141', 'ধর্ম': '111', 'বিজ্ঞান': '127' },
    HSC: { 'বাংলা': '101', 'ইংরেজি': '107', 'পদার্থবিজ্ঞান ১ম পত্র': '174', 'পদার্থবিজ্ঞান ২য় পত্র': '175', 'রসায়ন ১ম পত্র': '176', 'রসায়ন ২য় পত্র': '177', 'উচ্চতর গণিত ১ম পত্র': '265', 'উচ্চতর গণিত ২য় পত্র': '266', 'জীববিজ্ঞান ১ম পত্র': '178', 'জীববিজ্ঞান ২য় পত্র': '179', 'তথ্য ও যোগাযোগ প্রযুক্তি': '275', 'হিসাববিজ্ঞান': '253', 'ব্যবসায় সংগঠন ও ব্যবস্থাপনা': '277', 'ফিন্যান্স': '292', 'অর্থনীতি': '109', 'পৌরনীতি': '269', 'ইতিহাস': '304', 'ভূগোল': '125' }
  };
  const subjCode = (cls, sub) => { if (!sub) return ''; const own = (S.subjCodes || {})[cls + '|' + sub]; if (own) return own;
    const g = cls === '9' || cls === '10' ? 'SSC' : cls === 'HSC' ? 'HSC' : ''; return g ? BCODE[g][sub] || '' : ''; };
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
  // question sets (templates written by teachers or made by AI), kept in kv 'qsets'
  // question generation and AI are only for the owner's institution: unlocked on a device with its code
  const PRO_HASH = '03310b248a2ae7338d0ea340908791b19066e89a1e37cace1208cf334e97c436';
  const getQsets = () => DB.getKV('qsets', []);
  const putQsets = list => DB.setKV('qsets', list);
  async function setSpecs(exam) { if (!exam.qset) return null; const q = (await getQsets()).find(x => x.id === exam.qset); return q && q.specs.length ? JSON.parse(JSON.stringify(q.specs)) : null; }
  const examTemplates = exam => exam.qspecs && exam.qspecs.length ? QGEN.compileAll(exam.qspecs) : undefined;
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
    const lg = (S.inst || {}).logo; let im = document.getElementById('hlogo');
    if (lg && !back) { if (!im) { im = document.createElement('img'); im.id = 'hlogo'; im.style.cssText = 'width:30px;height:30px;object-fit:contain;border-radius:50%;background:#fff;margin-right:8px;flex:0 0 auto'; $('title').before(im); } im.src = lg; im.style.display = ''; }
    else if (im) im.style.display = 'none';
    $('back').classList.toggle('hide', !back);
    $('back').onclick = () => { location.hash = back; };
  }
  window.addEventListener('hashchange', go);

  // ---------- exams list ----------
  route(/^\/$/, async () => {
    head(design().title || 'OMR Checker');
    const [exams, results, batches] = await Promise.all([DB.all('exams'), DB.all('results'), DB.all('batches')]);
    const cnt = {}; results.forEach(r => cnt[r.examId] = (cnt[r.examId] || 0) + 1);
    const bname = id => (batches.find(b => b.id === id) || {}).name || 'সব ব্যাচ';
    exams.sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.created - a.created);
    // archived exams leave the main list (results kept, can be brought back); delete removes the exam and its results
    const live = exams.filter(e => !e.archived), arch = exams.filter(e => e.archived), ro = DB.readOnly;
    const row = e => `<div class="item" data-id="${e.id}"><div class="grow"><b>${esc(e.name)}</b>
      <div class="mut">${esc([e.cls ? clsName(e.cls) : '', e.subject, e.examCode].filter(Boolean).join(' · '))} · ${esc(bname(e.batchId))} · ${esc(e.date || '')} · ${bn(e.nQ)} প্রশ্ন</div></div>
      <span class="pill ${cnt[e.id] ? 'ok' : ''}">${bn(cnt[e.id] || 0)} খাতা</span>${ro ? '' : `<button class="btn2 xm" data-arc="${e.id}" title="${e.archived ? 'আর্কাইভ থেকে ফেরত আনুন' : 'আর্কাইভ করুন'}">${e.archived ? '↩️' : '🗄️'}</button><button class="btnr xm" data-delx="${e.id}" title="মুছে ফেলুন">🗑️</button>`}</div>`;
    const showA = sessionStorage.omrShowArc === '1';
    main.innerHTML = `<a class="btn big" href="#/exam-new">+ নতুন পরীক্ষা</a><div style="height:12px"></div>
      <div class="card list">${live.length ? live.map(row).join('')
      : `<div class="empty">${arch.length ? 'চালু কোনো পরীক্ষা নেই।' : 'এখনো কোনো পরীক্ষা নেই।<br>"নতুন পরীক্ষা" চেপে শুরু করুন।'}</div>`}</div>
      ${arch.length ? `<button class="btn2" id="h_arc" style="width:100%">🗄️ আর্কাইভ করা পরীক্ষা (${bn(arch.length)}) ${showA ? '▲' : '▼'}</button>
      ${showA ? `<div class="card list" style="margin-top:8px"><p class="mut" style="margin:0 0 6px">আর্কাইভ করা পরীক্ষার খাতা ও রেজাল্ট সব থেকে যায়। ↩️ চাপলে আবার উপরের তালিকায় আসবে।</p>${arch.map(row).join('')}</div>` : ''}` : ''}`;
    main.querySelectorAll('.item').forEach(el => el.onclick = () => location.hash = '#/exam/' + el.dataset.id + '/scan');
    if ($('h_arc')) $('h_arc').onclick = () => { sessionStorage.omrShowArc = showA ? '0' : '1'; go(); };
    main.querySelectorAll('[data-arc]').forEach(b => b.onclick = async ev => { ev.stopPropagation(); const e = exams.find(x => x.id === b.dataset.arc);
      if (e.archived) delete e.archived; else e.archived = Date.now();
      await DB.put('exams', e); toast(e.archived ? `"${e.name}" আর্কাইভে রাখা হলো` : `"${e.name}" আবার তালিকায় এসেছে`); go(); });
    main.querySelectorAll('[data-delx]').forEach(b => b.onclick = async ev => { ev.stopPropagation(); const e = exams.find(x => x.id === b.dataset.delx), n = cnt[e.id] || 0;
      if (!confirm(`"${e.name}" পরীক্ষা${n ? ` আর এর ${n}টি খাতার ফলাফল` : ''} পুরোপুরি মুছে যাবে, ফেরত আনা যাবে না।${n ? '\n\nশুধু তালিকা থেকে সরাতে চাইলে Cancel চেপে 🗄️ (আর্কাইভ) চাপুন।' : ''}\n\nমুছে ফেলবেন?`)) return;
      for (const r of await DB.by('results', 'exam', e.id)) await DB.del('results', r.id);
      await DB.del('exams', e.id); toast('মুছে ফেলা হয়েছে'); go(); });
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
      sets: S.nSets ? ['ক', 'খ', 'গ', 'ঘ', 'ঙ', 'চ'].slice(0, S.nSets) : [], lang: S.lang, mark: S.mark, neg: S.neg, invalidWrong: S.invalidWrong, codeDigits: S.codeDigits || 0, code: '', codeSelf: true, mobile: !!S.mobileSheet, keys: {}, sheetQ: S.sheetQ || 0, sheetSets: S.sheetSets || 0 };
    head(isNew ? 'নতুন পরীক্ষা' : 'পরীক্ষা সম্পাদনা', isNew ? '#/' : `#/exam/${ex.id}/scan`);
    main.innerHTML = `<div class="card">
      <div class="row"><div><label>শ্রেণি</label><select id="f_cls"></select></div><div><label>বিষয়</label><select id="f_subject"></select></div></div>
      <label>পরীক্ষার নাম *</label><input id="f_name" value="${esc(ex.name)}" placeholder="যেমন: ভৌত রাশি এবং পরিমাপ - সাপ্তাহিক পরীক্ষা">
      <div class="row"><div><label>পরীক্ষার কোড (ঐচ্ছিক)</label><input id="f_ecode" value="${esc(ex.examCode || '')}" placeholder="যেমন: SSC_FRB_27_P_1_MCQ"></div>
      <div><label>তারিখ</label><input id="f_date" type="date" value="${esc(ex.date)}"></div></div>
      <label>রেজাল্ট SMS-এ পরীক্ষার শিরোনাম (#exam_title)</label><input id="f_smst" value="${esc(ex.smsTitle || '')}" placeholder="যেমন: Model Test result of Physics CQ Exam">
      <label>ব্যাচ</label><select id="f_batch"></select>
      </div><div class="card"><h3>OMR শিট</h3>${locked ? '<div class="probs">এই পরীক্ষার খাতা স্ক্যান হয়ে গেছে, তাই শিটের মাপ আর বদলানো যাবে না।</div>' : ''}
      <label><b>শিটের ধরন</b></label><select id="f_mob"><option value="0" ${ex.mobile ? '' : 'selected'}>সাধারণ শিট</option><option value="1" ${ex.mobile ? 'selected' : ''}>মোবাইল নম্বরসহ শিট (শিক্ষার্থী মোবাইল নম্বর বৃত্তে ভরাট করবে)</option></select>
      <p class="mut" style="margin-top:2px">যে ধরনের শিট ছাপিয়ে পরীক্ষা নেবেন সেটাই বাছুন। আগে ছাপানো শিট হলে "সাধারণ শিট"।</p>
      <div class="row"><div><label>প্রশ্ন সংখ্যা (১–৩০০)</label><input id="f_nQ" type="number" min="1" max="300" value="${ex.nQ}"></div>
      <div><label>OMR শিটে প্রশ্নের ঘর</label><input id="f_sheetQ" type="number" min="1" max="300" value="${ex.sheetQ > ex.nQ ? ex.sheetQ : ''}" placeholder="প্রশ্ন সংখ্যার সমান"></div></div>
      <p class="mut" style="margin-top:2px">আগে থেকে ছাপানো বড় শিট (যেমন ১০০ প্রশ্নের) দিয়ে ছোট পরীক্ষা (যেমন ৬০ প্রশ্ন) নিতে চাইলে এখানে শিটের মাপ (১০০) লিখুন। শুধু ১ থেকে প্রশ্ন সংখ্যা পর্যন্ত নম্বর গোনা হবে, বাকি ঘর খালি থাকলেও কোনো সমস্যা নেই। রোলের ঘর, অপশন, সেট আর কোডের ঘর ছাপানো শিটের সাথে মিলতে হবে।</p>
      <div class="row">
      <div><label>প্রতি প্রশ্নে অপশন</label><select id="f_nOpt">${[2, 3, 4, 5, 6].map(n => `<option ${n === ex.nOpt ? 'selected' : ''}>${n}</option>`).join('')}</select></div></div>
      <div class="row"><div><label>রোল নম্বরের ঘর</label><select id="f_roll">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `<option ${n === ex.rollDigits ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div><label>সেট (প্রশ্নের সেট কোড)</label><select id="f_sets">${[0, 2, 3, 4, 5, 6].map(n => `<option value="${n}" ${n === ex.sets.length ? 'selected' : ''}>${n ? n + 'টি সেট' : 'সেট নেই'}</option>`).join('')}</select></div></div>
      <div class="row"><div><label>OMR শিটে সেটের ঘর</label><select id="f_ssets"><option value="0">পরীক্ষার সেটের সমান</option>${[2, 3, 4, 5, 6].map(n => `<option value="${n}" ${n === (ex.sheetSets || 0) ? 'selected' : ''}>${n}টি সেটের ঘর</option>`).join('')}</select></div><div></div></div>
      <p class="mut" style="margin-top:2px">সব পরীক্ষার জন্য একই শিট ছাপিয়ে রাখতে চাইলে বেশি সেটের ঘর (যেমন ৪টি) রাখুন। পরীক্ষায় সেট না থাকলে সেটের ঘর বাদ দিয়ে পড়া হবে; ২টি সেট থাকলে শুধু প্রথম ২টি গণ্য হবে।</p>
      <div class="row"><div><label>অপশনের অক্ষর</label><select id="f_lang"><option value="bn" ${ex.lang === 'bn' ? 'selected' : ''}>ক খ গ ঘ</option><option value="en" ${ex.lang === 'en' ? 'selected' : ''}>A B C D</option></select></div>
      </div>
      <div class="row"><div><label>${esc(design().codeLabel || 'কোড')} এর ঘর (০ = নেই)</label><select id="f_cd">${[0, 1, 2, 3, 4].map(n => `<option ${n === (ex.codeDigits || 0) ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div><label>এই পরীক্ষার ${esc(design().codeLabel || 'কোড')} (বিষয় বাছলে নিজে আসে)</label><input id="f_code" inputmode="numeric" value="${esc(ex.code || '')}" placeholder="যেমন: 136"></div></div>
      <div class="chk"><input type="checkbox" id="f_cself" ${ex.codeSelf ? 'checked' : ''}><span>শিক্ষার্থী নিজে শিটে ${esc(design().codeLabel || 'কোড')} ভরাট করবে (না চাইলে শিটে আগে থেকে ভরাট করে ছাপা হবে)</span></div>
      <p class="mut" id="f_cnote" style="margin-top:2px"></p>
      <div class="chk" style="${S.pro || ex.perStudent ? '' : 'display:none'}"><input type="checkbox" id="f_ps" ${ex.perStudent ? 'checked' : ''}><span><b>প্রতি শিক্ষার্থীর আলাদা প্রশ্নপত্র</b>: অ্যাপ প্রতি শিক্ষার্থীর জন্য একই ধরনের কিন্তু আলাদা সংখ্যার প্রশ্ন বানাবে, উত্তরপত্রও নিজে রাখবে (৪টি অপশন, সেট লাগবে না)</span></div>
      <div id="f_qsw"><label>প্রশ্নের ছাঁচ কোথা থেকে</label><select id="f_qset"></select><p class="mut" id="f_qsn"></p></div>
      <p class="mut" id="f_pages"></p>
      <p class="mut">উত্তরপত্র (সঠিক উত্তর) এখন না দিলেও চলবে। পরীক্ষার পরে "উত্তরপত্র" ট্যাবে দিলে আগে স্ক্যান করা সব খাতার নম্বর নিজে থেকে হিসাব হবে।</p>
      <p class="mut">শিটের রং, লোগো, শিরোনাম, কোন ঘর থাকবে, এসব <a href="#/design">শিট ডিজাইন</a> থেকে বদলান।</p>
      </div><div class="card"><h3>নম্বর</h3>
      <div class="row"><div><label>প্রতি সঠিক উত্তরে</label><input id="f_mark" type="number" step="0.01" value="${ex.mark}"></div>
      <div><label>প্রতি ভুল উত্তরে কাটা যাবে</label><input id="f_neg" type="number" step="0.01" min="0" value="${ex.neg}"></div></div>
      <div class="chk"><input type="checkbox" id="f_inv" ${ex.invalidWrong ? 'checked' : ''}><span>একাধিক বা অস্পষ্ট দাগ ভুল হিসেবে ধরা হবে</span></div>
      </div><button class="big" id="f_save">${isNew ? 'পরীক্ষা তৈরি করুন' : 'সেভ করুন'}</button>
      ${isNew ? '' : '<button class="big btnr" id="f_del">পরীক্ষা মুছে ফেলুন</button>'}`;
    const IC = instClasses();
    const clsOpts = [...new Set(Object.keys(IC).concat(ex.cls ? [ex.cls] : []))];
    $('f_cls').innerHTML = (clsOpts.length ? '' : '<option value="">শ্রেণি নেই</option>') + clsOpts.map(k => `<option value="${k}" ${k === ex.cls ? 'selected' : ''}>${esc(clsName(k))}</option>`).join('');
    const fillSub = () => { const k = $('f_cls').value, list = [...new Set((IC[k] || []).concat(k === ex.cls && ex.subject ? [ex.subject] : []))];
      $('f_subject').innerHTML = list.map(sb => `<option ${sb === ex.subject ? 'selected' : ''}>${esc(sb)}</option>`).join('') || '<option value="">বিষয় নেই</option>';
      const bl = batches.filter(b => !b.cls || b.cls === k);
      $('f_batch').innerHTML = `<option value="">সব শিক্ষার্থী (${esc(clsName(k) || 'সব')})</option>` + bl.map(b => `<option value="${b.id}" ${b.id === ex.batchId ? 'selected' : ''}>${esc(b.name)}</option>`).join(''); };
    // subject code comes by itself from the chosen subject (board code, or the code used last time for that subject)
    const autoCode = force => { const c = subjCode($('f_cls').value, $('f_subject').value);
      if (c && (force || !$('f_code').value.trim())) { $('f_code').value = c; if (!locked && +$('f_cd').value < c.length) $('f_cd').value = String(c.length); }
      $('f_cnote').textContent = c ? `${$('f_subject').value}: ${design().codeLabel || 'কোড'} ${c}। শিক্ষার্থী শিটে এই কোড ভরাট করবে, অ্যাপ নিজে মিলিয়ে দেখবে।` : ''; };
    $('f_cls').onchange = () => { fillSub(); autoCode(true); }; fillSub();
    $('f_subject').onchange = () => autoCode(true); autoCode(false);
    const pagesNote = () => { const n = Math.max(+$('f_nQ').value, +$('f_sheetQ').value || 0); try { const t = tplOf({ nQ: n, nOpt: +$('f_nOpt').value, rollDigits: +$('f_roll').value, sets: [], codeDigits: +$('f_cd').value, mobile: $('f_mob').value === '1' });
      $('f_pages').textContent = t.pages > 1 ? `${bn(n)}টি প্রশ্ন ${bn(t.pages)} পাতার শিটে হবে (প্রতি পাতায় ${bn(t.perPage)}টি)। প্রতিটি পাতা আলাদা স্ক্যান করলে একই রোলের খাতায় জুড়ে যাবে।` : ''; } catch (e) { $('f_pages').textContent = ''; } };
    ['f_nQ', 'f_sheetQ', 'f_nOpt', 'f_roll', 'f_cd', 'f_mob'].forEach(i => $(i).addEventListener('input', pagesNote)); pagesNote();
    const qsets = await getQsets();
    $('f_qset').innerHTML = `<option value="">অ্যাপের নমুনা ছাঁচ (পদার্থ/রসায়ন, ১০ ধরনের)</option>` + qsets.map(q => `<option value="${q.id}" ${q.id === ex.qset ? 'selected' : ''}>${esc(q.name)} (${bn(q.specs.length)}টি প্রশ্ন)</option>`).join('');
    const qsNote = () => { const q = qsets.find(x => x.id === $('f_qset').value), n = +$('f_nQ').value;
      $('f_qsn').innerHTML = q && q.specs.length && n !== q.specs.length ? `এই সেটে ${bn(q.specs.length)}টি প্রশ্ন, পরীক্ষায় ${bn(n)}টি। ${n > q.specs.length ? 'সেটের প্রশ্নগুলো আবার শুরু থেকে ঘুরে আসবে (নতুন সংখ্যায়)।' : 'শুধু প্রথম ' + bn(n) + 'টি নেওয়া হবে।'} <a href="#" id="f_qfit">প্রশ্ন সংখ্যা ${bn(q.specs.length)} করুন</a>` : `নিজের প্রশ্ন দিতে বা AI দিয়ে বানাতে: <a href="#/qsets">প্রশ্নের সেট</a>`;
      if ($('f_qfit')) $('f_qfit').onclick = ev => { ev.preventDefault(); $('f_nQ').value = q.specs.length; pagesNote(); qsNote(); }; };
    $('f_qset').onchange = qsNote; $('f_nQ').addEventListener('input', qsNote); qsNote();
    if (locked || (ex.prolls || []).length) $('f_qset').disabled = true;
    const psSync = () => { $('f_qsw').style.display = $('f_ps').checked ? '' : 'none'; if ($('f_ps').checked) { $('f_nOpt').value = '4'; $('f_sets').value = '0'; $('f_lang').value = 'bn'; } ['f_nOpt', 'f_sets', 'f_lang'].forEach(i => $(i).disabled = locked || $('f_ps').checked); };
    $('f_ps').onchange = psSync; psSync();
    if (locked) ['f_mob', 'f_nQ', 'f_sheetQ', 'f_ssets', 'f_nOpt', 'f_roll', 'f_sets', 'f_lang', 'f_cd', 'f_ps'].forEach(i => $(i).disabled = true);
    $('f_save').onclick = async () => {
      const name = $('f_name').value.trim(); if (!name) return toast('পরীক্ষার নাম লিখুন');
      const nQ = +$('f_nQ').value, nOpt = +$('f_nOpt').value, nSets = +$('f_sets').value, lang = $('f_lang').value;
      if (!(nQ >= 1 && nQ <= 300)) return toast('প্রশ্ন সংখ্যা ১ থেকে ৩০০ এর মধ্যে দিন');
      const sq = +toEn($('f_sheetQ').value) || 0;
      if (sq && (sq < nQ || sq > 300)) return toast('শিটের ঘর প্রশ্ন সংখ্যার সমান বা বেশি হবে (সর্বোচ্চ ৩০০)', 4000);
      const sheetQ = locked ? (ex.sheetQ || 0) : (sq > nQ ? sq : 0);
      const ss = +$('f_ssets').value, sheetSets = locked ? (ex.sheetSets || 0) : (ss > nSets ? ss : 0);
      const L = SHEET.LABELS[lang];
      const e = Object.assign({}, ex, { id: ex.id || DB.uid(), created: ex.created || Date.now(), name, cls: $('f_cls').value, subject: $('f_subject').value, examCode: $('f_ecode').value.trim(), date: $('f_date').value, smsTitle: $('f_smst').value.trim(),
        batchId: $('f_batch').value, nQ, sheetQ, sheetSets, nOpt, rollDigits: +$('f_roll').value, sets: locked ? ex.sets : L.slice(0, nSets), lang, codeDigits: +$('f_cd').value, code: toEn($('f_code').value), codeSelf: $('f_cself').checked, mobile: locked ? !!ex.mobile : $('f_mob').value === '1',
        mark: +$('f_mark').value || 0, neg: Math.abs(+$('f_neg').value || 0), invalidWrong: $('f_inv').checked, perStudent: locked ? !!ex.perStudent : $('f_ps').checked, qset: $('f_qset').disabled ? (ex.qset || '') : $('f_qset').value });
      if (e.perStudent) { e.qseed = e.qseed || (e.examCode || '') + '|' + e.id; if (!locked && (e.nQ !== ex.nQ || (e.qset || '') !== (ex.qset || ''))) { e.prolls = []; e.pkeys = {}; e.qspecs = null; } }
      if (e.code && (!/^\d+$/.test(e.code) || e.code.length > e.codeDigits)) return toast(`কোড হবে সর্বোচ্চ ${bn(e.codeDigits)} অঙ্কের সংখ্যা`, 4000);
      if (e.code) e.code = e.code.padStart(e.codeDigits, '0');
      if (e.code && e.subject) { const k = e.cls + '|' + e.subject; if ((S.subjCodes || {})[k] !== e.code.replace(/^0+(?=\d)/, '') && subjCode(e.cls, e.subject) !== e.code) { S.subjCodes = Object.assign({}, S.subjCodes, { [k]: e.code }); await DB.setKV('settings', S); } }
      try { tplOf(e); } catch (err) { return toast(err.message, 4000); }
      // trim keys to the new size
      const keys = {}; for (let s = 0; s < Math.max(1, e.sets.length); s++) keys[s] = Array.from({ length: nQ }, (_, i) => { const k = ((ex.keys || {})[s] || [])[i]; return k != null && k < nOpt ? k : null; });
      e.keys = keys;
      await DB.put('exams', e);
      if (isNew && ((S.sheetQ || 0) !== sheetQ || (S.sheetSets || 0) !== sheetSets || !!S.mobileSheet !== e.mobile)) { S.sheetQ = sheetQ; S.sheetSets = sheetSets; S.mobileSheet = e.mobile; await DB.setKV('settings', S); }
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
    rs.forEach(r => Object.assign(r, grade(exam, r.answers, r.set, r.roll, r.zero)));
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
    for (let s = 0; s < Math.max(1, exam.sets.length); s++) { const k = (exam.keys || {})[s] || [], B = bonusOf(exam, s); const n = Array.from({ length: exam.nQ }, (_, i) => B[i] || (k[i] != null && k[i] >= 0)).filter(Boolean).length; if (n < exam.nQ) out.push([s, exam.nQ - n]); }
    return out;
  }
  async function keyTab(exam, el) {
    if (exam.perStudent) {
      const n = (exam.prolls || []).length;
      el.innerHTML = `<div class="card"><h3>প্রতি শিক্ষার্থীর আলাদা উত্তরপত্র</h3><p class="mut">এই পরীক্ষায় প্রতিটি শিক্ষার্থীর প্রশ্ন আলাদা, তাই উত্তরপত্রও আলাদা। প্রশ্নপত্র বানানোর সময় অ্যাপ প্রতিটি রোলের উত্তরপত্র নিজে রেখে দেয়। স্ক্যানের সময় OMR থেকে রোল পড়ে সেই রোলের উত্তরপত্র দিয়ে নম্বর দেয়।</p>
        <p>${n ? `${bn(n)} জন শিক্ষার্থীর প্রশ্নপত্র বানানো হয়েছে।` : 'এখনো কোনো প্রশ্নপত্র বানানো হয়নি।'}</p>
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
      const B = bonusOf(exam, set);
      el.innerHTML = `<div class="card">${exam.sets.length ? `<div class="tabs">${exam.sets.map((s, i) => `<a href="javascript:" data-s="${i}" class="${i === set ? 'on' : ''}">সেট ${esc(s)}</a>`).join('')}</div>` : ''}
        <p class="mut">প্রতিটি প্রশ্নের সঠিক উত্তরে চাপ দিন। আবার চাপলে উঠে যাবে। কোনো প্রশ্ন একদম বাদ দিতে চাইলে খালি রাখুন, সেটার নম্বর গোনা হবে না। প্রশ্ন ভুল হলে সবাইকে নম্বর দিতে নিচের "ভুল/বাতিল প্রশ্নে নম্বর" ব্যবহার করুন।</p>
        <div class="keygrid">${key.map((k, i) => `<div class="kq"><b>${bn(i + 1)}</b>${Array.from({ length: exam.nOpt }, (_, o) => `<button class="op ${k === o ? 'on' : ''}" data-q="${i}" data-o="${o}">${optLab(exam, o)}</button>`).join('')}</div>`).join('')}</div>
        <label>দ্রুত লেখা: সব উত্তর পরপর লিখুন (যেমন ${exam.lang === 'en' ? 'ABCDA…' : 'কখগঘক… বা ABCD…'}), খালি রাখতে - দিন। অথবা সলভ শিট থেকে নম্বরসহ কপি করে বসান, যেমন "১ ঘ ২ গ ৩ গ…"</label>
        <textarea id="k_txt">${key.map(k => k == null ? '-' : optLab(exam, k)).join('')}</textarea>
        <div class="row" style="margin-top:8px"><button class="btn2" id="k_apply">লেখা থেকে বসান</button><button class="btn2" id="k_scan">উত্তর দেওয়া শিট স্ক্যান করে বসান</button></div>
        </div><button class="big" id="k_save">উত্তরপত্র সেভ করুন</button>
        <div class="card"><h3>ভুল/বাতিল প্রশ্নে নম্বর${exam.sets.length ? ` (সেট ${esc(exam.sets[set])})` : ''}</h3><p class="mut">প্রশ্ন বা অপশন ভুল হলে সেই প্রশ্নে শিক্ষার্থীরা কী দাগ দিয়েছে তা না দেখে নম্বর দেওয়া হবে। আগে স্ক্যান করা সব খাতার নম্বর নিজে থেকে নতুন করে হিসাব হবে।</p>
        <div id="k_bl">${Object.keys(B).length ? Object.entries(B).sort((a, b) => a[0] - b[0]).map(([q, x]) => `<div class="item" style="padding:6px 0"><span class="grow"><b>প্রশ্ন ${bn(+q + 1)}</b>: ${num(x.m)} নম্বর${+x.m === +exam.mark ? ' (পূর্ণ)' : ' (আংশিক)'}, ${x.who === 'answered' ? 'যারা দাগ দিয়েছে শুধু তারা' : 'সবাই'}</span><button class="btnr" data-bdel="${q}">বাদ দিন</button></div>`).join('') : '<p class="mut">কোনো প্রশ্ন দেওয়া হয়নি।</p>'}</div>
        <div class="row"><div><label>প্রশ্ন নম্বর</label><select id="k_bq">${Array.from({ length: exam.nQ }, (_, i) => i).filter(i => !B[i]).map(i => `<option value="${i + 1}">প্রশ্ন ${bn(i + 1)}${key[i] != null ? ` (উত্তর ${optLab(exam, key[i])})` : ''}</option>`).join('')}</select></div>
        <div><label>নম্বর</label><select id="k_bm"><option value="full">পূর্ণ নম্বর (${num(exam.mark)})</option><option value="part">আংশিক নম্বর</option></select></div>
        <div id="k_bpw" class="hide"><label>কত নম্বর</label><input id="k_bp" type="number" step="0.01" min="0" value="${Math.round(exam.mark / 2 * 100) / 100}"></div>
        <div><label>কারা পাবে</label><select id="k_bw"><option value="all">সবাই (খালি রাখলেও)</option><option value="answered">যারা দাগ দিয়েছে শুধু তারা</option></select></div></div>
        <button class="btn2" id="k_badd" style="margin-top:8px">যোগ করুন</button></div>
        <div class="card"><h3>উত্তরপত্রের OMR শিট${exam.sets.length ? ` (সেট ${esc(exam.sets[set])})` : ''}</h3><p class="mut">সঠিক উত্তরের বৃত্তগুলো কালো করে দেখানো হলো। প্রিন্ট করে খাতা মেলানোর জন্য রাখতে পারেন।</p>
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
          render(); return toast(`${bn(n)}টি প্রশ্নের উত্তর বসানো হয়েছে${bad ? `, ${bn(bad)}টি মেলেনি` : ''}। মিলিয়ে দেখে সেভ করুন।`, 4000);
        }
        const chars = [...txt.replace(/[\s,;|.]/g, '')];
        let bad = 0;
        for (let i = 0; i < exam.nQ; i++) { const c = chars[i]; if (c == null || c === '-' || c === '_' || c === '0') key[i] = null; else if (map[c] != null && map[c] < exam.nOpt) key[i] = map[c]; else { key[i] = null; bad++; } }
        render(); toast(bad ? `${bn(bad)}টি অক্ষর চেনা যায়নি` : 'বসানো হয়েছে');
      };
      $('k_scan').onclick = () => pickImages(false, async files => {
        const tpl = tplOf(exam), img = await loadImg(files[0]), res = files[0]._res || OMR.read(img, tpl);
        if (!res.ok) return toast(readErr(res), 4000);
        const off = (res.page || 0) * tpl.perPage;
        if (exam.sets.length && res.set != null && res.set < exam.sets.length && res.set !== set) { set = res.set; exam.keys[set] = exam.keys[set] || Array(exam.nQ).fill(null); }
        const K = exam.keys[set];
        res.answers.forEach((a, i) => { if (off + i < exam.nQ) K[off + i] = a >= 0 ? a : null; });
        render(); toast(`শিট থেকে উত্তর বসানো হয়েছে${tpl.pages > 1 ? ` (পাতা ${bn((res.page || 0) + 1)})` : ''}, মিলিয়ে দেখে সেভ করুন`, 4000);
      }, false, { tpl: tplOf(exam) });
      const saveB = async msg => { await DB.put('exams', exam); await regrade(exam); const n = (await DB.by('results', 'exam', exam.id)).length; render(); toast(msg + (n ? `, ${bn(n)}টি খাতার নম্বর নতুন করে হিসাব হলো` : ''), 3500); };
      el.querySelectorAll('.keygrid .kq b').forEach(bq => { bq.style.cursor = 'pointer'; bq.title = 'ভুল/বাতিল প্রশ্নে নম্বর দিতে চাপুন'; bq.onclick = () => { const v = toEn(bq.textContent); if ($('k_bq').querySelector(`option[value="${v}"]`)) { $('k_bq').value = v; $('k_bq').scrollIntoView({ block: 'center' }); } }; });
      $('k_bm').onchange = () => $('k_bpw').classList.toggle('hide', $('k_bm').value !== 'part');
      $('k_badd').onclick = async () => { const q = +toEn($('k_bq').value) - 1; if (!(q >= 0 && q < exam.nQ)) return toast(`প্রশ্ন নম্বর ১ থেকে ${bn(exam.nQ)} এর মধ্যে দিন`);
        const m = $('k_bm').value === 'full' ? +exam.mark : +$('k_bp').value; if (!(m >= 0) || m > exam.mark) return toast(`নম্বর ০ থেকে ${num(exam.mark)} এর মধ্যে দিন`);
        exam.bonus = exam.bonus || {}; (exam.bonus[set] = exam.bonus[set] || {})[q] = { m, who: $('k_bw').value }; await saveB(`প্রশ্ন ${bn(q + 1)} এ নম্বর দেওয়া হলো`); };
      el.querySelectorAll('[data-bdel]').forEach(b => b.onclick = async () => { delete exam.bonus[set][b.dataset.bdel]; await saveB('বাদ দেওয়া হয়েছে'); });
      $('k_save').onclick = async () => { await DB.put('exams', exam); await regrade(exam); toast('উত্তরপত্র সেভ হয়েছে');
        const n = (await DB.by('results', 'exam', exam.id)).length; if (n) toast(`উত্তরপত্র সেভ হয়েছে, ${bn(n)}টি খাতার নম্বর নতুন করে হিসাব হলো`, 3500); };
    };
    render();
  }

  // ---------- sheet preview / print ----------
  async function sheetTab(exam, el) {
    if (exam.perStudent) return paperTab(exam, el);
    const tpl = tplOf(exam), D = design(), P = tpl.pages;
    // the student fills the code: print it as text in the header so they can copy it into the bubbles
    const line = examLine(exam) + (exam.code && exam.codeSelf ? ` · ${D.codeLabel || 'কোড'}: ${exam.code}` : '');
    const fill = exam.code && !exam.codeSelf ? { code: exam.code } : {};
    const students = (await examStudents(exam)).sort((a, b) => (+a.roll || 0) - (+b.roll || 0));
    const pagesOf = (f, nm, gen) => Array.from({ length: P }, (_, p) => SHEET.svg(tpl, D, { exam: gen ? '' : line + (nm ? ' — ' + nm : ''), fill: f, page: p }));
    const extra = exam.sheetQ > exam.nQ;
    const miss = keyMissing(exam);
    el.innerHTML = `${miss.length ? `<div class="probs">উত্তরপত্র এখনো দেওয়া হয়নি বা অসম্পূর্ণ। সমস্যা নেই, খাতা স্ক্যান করে রাখা যাবে; পরে <a href="#/exam/${exam.id}/key">উত্তরপত্র</a> দিলে নম্বর হিসাব হবে।</div>` : ''}
      <div class="card"><p class="mut">A4 কাগজে, "Scale 100%" / "Actual size" দিয়ে প্রিন্ট করুন। PDF হিসেবে সেভ করলে ফাইলের নাম হবে <b>${esc(omrName(exam))}.pdf</b>। একটা প্রিন্ট করে ফটোকপিও করা যায়। ${D.color === 'gray' ? 'সাদা-কালো প্রিন্টারে চলবে।' : 'রঙিন প্রিন্ট বা প্রেসের জন্য। সাদা-কালো প্রিন্টারে প্রিন্ট করলে শিট ডিজাইনে রং "ধূসর" করুন।'}${exam.code ? (exam.codeSelf ? ` ${esc(D.codeLabel)} ${esc(exam.code)} শিটের উপরে লেখা থাকবে, শিক্ষার্থী নিজে ঘরে ভরাট করবে।` : ` ${esc(D.codeLabel)} ${esc(exam.code)} আগে থেকেই ভরাট করা থাকবে।`) : ''}</p>
      ${P > 1 ? `<div class="probs">${bn(exam.nQ)}টি প্রশ্নের জন্য প্রতি শিক্ষার্থীর ${bn(P)} পাতার শিট লাগবে (প্রতি পাতায় ${bn(tpl.perPage)}টি প্রশ্ন)। প্রতিটি পাতায় "পাতা" ঘরটা আগে থেকেই ভরাট করা থাকে, প্রতি পাতায় রোল লিখতে হবে।</div>` : ''}
      <div class="row"><button id="p_blank">খালি শিট প্রিন্ট${P > 1 ? ` (${bn(P)} পাতা)` : ''}</button><button class="btn2" id="p_roll" ${students.length ? '' : 'disabled'}>প্রতি শিক্ষার্থীর রোল ভরাট করা শিট (${bn(students.length)}জন)</button><a class="btn btn2" href="#/design">ডিজাইন বদলান</a></div>${twoUpBox('p_two')}
      ${extra ? `<div class="probs">শিটে ${bn(exam.sheetQ)}টি প্রশ্নের ঘর, কিন্তু এই পরীক্ষায় ${bn(exam.nQ)}টি প্রশ্ন। শুধু ১–${bn(exam.nQ)} নম্বর গোনা হবে, বাকি ঘর খালি থাকবে। আগে ছাপানো ${bn(exam.sheetQ)} প্রশ্নের শিট থাকলে নতুন করে ছাপানোর দরকার নেই। নাম ছাড়া সাধারণ শিট ছাপাতে: <a href="#/stock">সেটিংস → সাধারণ OMR শিট প্রিন্ট</a>।</div>` : ''}</div>
      ${P > 1 ? `<div class="tabs" id="p_tabs">${Array.from({ length: P }, (_, p) => `<a href="javascript:" data-p="${p}" class="${p ? '' : 'on'}">পাতা ${bn(p + 1)}</a>`).join('')}</div>` : ''}
      <div class="sheetprev" id="p_prev">${SHEET.svg(tpl, D, { exam: line, fill, page: 0 })}</div>`;
    el.querySelectorAll('[data-p]').forEach(a => a.onclick = () => { el.querySelectorAll('[data-p]').forEach(x => x.classList.toggle('on', x === a)); $('p_prev').innerHTML = SHEET.svg(tpl, D, { exam: line, fill, page: +a.dataset.p }); });
    $('p_blank').onclick = () => { const gen = false, two = twoUpOn('p_two'), pg = pagesOf(fill, '', gen);
      // two per page: a one-page sheet is printed twice so both halves are filled
      printPages(two && P === 1 ? pg.concat(pg) : pg, gen ? `OMR_${tpl.nQ}Q_Blank` : omrName(exam), two); };
    $('p_roll').onclick = () => printPages([].concat(...students.map(s => {
      const r = normRoll(s.roll).padStart(exam.rollDigits, '0');
      if (r.length > exam.rollDigits) return [];
      return pagesOf(Object.assign({ roll: r }, fill), s.name);
    })), omrName(exam) + '_Roll', twoUpOn('p_two'));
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
        <p class="note">এই প্রশ্নপত্র শুধু রোল ${bn(p.roll)} এর জন্য। পাশের জনের প্রশ্ন একই ধরনের হলেও সংখ্যা আলাদা, তাই উত্তরও আলাদা। উত্তর দেবেন নিজের রোলের OMR শিটে।</p>`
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
    if (!(exam.prolls || []).length) exam.qspecs = await setSpecs(exam);
    const res = QGEN.makePapers({ seed: exam.qseed || exam.id, students: order, nQ: exam.nQ, templates: examTemplates(exam) });
    exam.prolls = order; exam.pkeys = {}; res.papers.forEach(p => exam.pkeys[normRoll(p.roll)] = p.key);
    await DB.put('exams', exam); await regrade(exam);
    const want = new Set(list.map(s => normRoll(s.roll)));
    return { papers: res.papers.filter(p => want.has(normRoll(p.roll))).map(p => Object.assign(p, { name: (list.find(s => normRoll(s.roll) === normRoll(p.roll)) || p).name || p.name })), warn: res.warn };
  }
  async function paperTab(exam, el) {
    const students = (await examStudents(exam)).sort((a, b) => (+a.roll || 0) - (+b.roll || 0));
    const tpl = tplOf(exam), D = design(), inst = (S.inst || {}).name || D.title, line = examLine(exam);
    const made = (exam.prolls || []).length;
    el.innerHTML = `<div class="card"><h3>প্রতি শিক্ষার্থীর আলাদা প্রশ্নপত্র</h3>
      <p class="mut">প্রতিটি শিক্ষার্থী একই ধরনের প্রশ্ন পাবে, কিন্তু সংখ্যা আলাদা। একই নম্বর প্রশ্নে কোনো দুজনের প্রশ্ন মিলবে না। প্রতি শিক্ষার্থীর প্রশ্নপত্রের পরে তার রোল ভরাট করা OMR শিট থাকবে। ${made ? `এখন পর্যন্ত ${bn(made)} জনের প্রশ্নপত্র বানানো হয়েছে; আবার প্রিন্ট করলে একই প্রশ্ন আসবে।` : ''}</p>
      <label>কাদের জন্য</label>
      <div class="chk"><input type="radio" name="src" id="src_list" ${students.length ? 'checked' : 'disabled'}><span>শিক্ষার্থীর তালিকা থেকে (${bn(students.length)} জন${exam.batchId ? '' : ', এই শ্রেণির সব ব্যাচ'})</span></div>
      <div class="chk"><input type="radio" name="src" id="src_range" ${students.length ? '' : 'checked'}><span>নির্দিষ্ট সংখ্যক শিক্ষার্থী, রোল দিয়ে</span></div>
      <div class="row"><div><label>প্রথম রোল</label><input id="g_from" inputmode="numeric" value="1"></div><div><label>কতজন শিক্ষার্থী</label><input id="g_cnt" type="number" min="1" max="2000" value="${students.length || 50}"></div></div>
      <div class="chk"><input type="checkbox" id="g_q" checked><span>প্রশ্নপত্র</span></div>
      <div class="chk"><input type="checkbox" id="g_o" checked><span>রোল ভরাট করা OMR শিট</span></div>${twoUpBox('g_two')}
      <button class="big" id="g_make">প্রশ্নপত্র বানান ও প্রিন্ট / PDF</button>
      <p class="mut">PDF হিসেবে সেভ করলে নাম হবে <b>${esc(omrName(exam))}_Papers.pdf</b>। অনেক শিক্ষার্থী হলে PDF বানাতে একটু সময় লাগবে।</p><div id="g_msg"></div></div>
      <div class="card"><h3>নমুনা (প্রথম শিক্ষার্থীর প্রথম পাতা)</h3><div class="sheetprev" id="g_prev" style="background:#fff"></div></div>`;
    const pick = () => {
      if ($('src_list').checked) return students.map(s => ({ roll: normRoll(s.roll), name: s.name }));
      const from = +toEn($('g_from').value) || 1, n = Math.min(2000, Math.max(1, +$('g_cnt').value || 1));
      return Array.from({ length: n }, (_, i) => ({ roll: String(from + i), name: '' }));
    };
    let previewT;
    try { previewT = (exam.prolls || []).length ? examTemplates(exam) : (await setSpecs(exam) ? QGEN.compileAll(await setSpecs(exam)) : undefined); }
    catch (e) { el.innerHTML = `<div class="card probs bad">প্রশ্নের সেটে ভুল আছে: ${esc(e.message)}. <a href="#/qset/${exam.qset}">সেট ঠিক করুন</a></div>`; return; }
    const qs = exam.qset ? (await getQsets()).find(q => q.id === exam.qset) : null;
    el.insertAdjacentHTML('afterbegin', `<div class="card"><b>প্রশ্নের ছাঁচ:</b> ${exam.qspecs ? 'এই পরীক্ষার জন্য রাখা কপি' : ''} ${qs ? `<a href="#/qset/${qs.id}">${esc(qs.name)}</a>` : (exam.qset ? 'সেটটি মুছে গেছে' : 'অ্যাপের নমুনা ছাঁচ')}${(exam.prolls || []).length ? ` · <a href="#" id="g_reset">আবার নতুন করে নিন</a><span class="mut"> (আগে ছাপা প্রশ্নপত্রের উত্তরপত্র বাতিল হবে)</span>` : ''}</div>`);
    if ($('g_reset')) $('g_reset').onclick = async ev => { ev.preventDefault(); if (!confirm('আগে বানানো সব প্রশ্নপত্রের উত্তরপত্র মুছে যাবে, নতুন করে প্রশ্নপত্র ছাপতে হবে। নিশ্চিত?')) return;
      exam.prolls = []; exam.pkeys = {}; exam.qspecs = null; await DB.put('exams', exam); await regrade(exam); go(); };
    const preview = () => { const list = pick().slice(0, 1); if (!list.length) return;
      const tmp = QGEN.makePapers({ seed: exam.qseed || exam.id, students: (exam.prolls && exam.prolls.length ? exam.prolls.slice(0, 1) : list), nQ: Math.min(exam.nQ, 20), templates: previewT }).papers[0];
      $('g_prev').innerHTML = `<style>${PAPER_CSS}</style><div style="width:210mm;transform-origin:0 0" id="g_sc">${paperPages(exam, tmp, inst)[0]}</div>`;
      const w = $('g_prev').clientWidth, sc = w / (210 * 3.78); $('g_sc').style.transform = `scale(${sc})`; $('g_prev').style.height = (297 * 3.78 * sc) + 'px'; $('g_prev').style.overflow = 'hidden'; };
    preview();
    $('g_make').onclick = async () => {
      const list = pick(); if (!list.length) return toast('শিক্ষার্থী নেই');
      const bad = list.find(s => normRoll(s.roll).length > exam.rollDigits); if (bad) return toast(`রোল ${bad.roll} এর অঙ্ক ${bn(exam.rollDigits)} এর বেশি। পরীক্ষার সেটিংসে রোলের ঘর বাড়ান।`, 4500);
      $('g_msg').innerHTML = '<p class="mut">প্রশ্ন বানানো হচ্ছে…</p>'; await new Promise(r => setTimeout(r, 30));
      const { papers, warn } = await makeExamPapers(exam, list);
      const pages = [], omrs = [], two = twoUpOn('g_two');
      papers.forEach(p => {
        if ($('g_q').checked) pages.push(...paperPages(exam, p, inst));
        // with two sheets per page the OMR sheets go after all the papers, so they pair up
        if ($('g_o').checked) for (let pg = 0; pg < tpl.pages; pg++) (two ? omrs : pages).push(SHEET.svg(tpl, D, { exam: `${line} · ${p.name || 'রোল ' + p.roll}`, fill: Object.assign({ roll: normRoll(p.roll).padStart(exam.rollDigits, '0') }, exam.code && !exam.codeSelf ? { code: exam.code } : {}), page: pg }));
      });
      $('g_msg').innerHTML = `<div class="probs">${bn(papers.length)} জনের প্রশ্নপত্র তৈরি, উত্তরপত্র অ্যাপে রাখা হয়েছে।${warn.length ? '<br>' + warn.map(esc).join('<br>') : ''}</div>`;
      printPages(pages.concat(omrs), omrName(exam) + '_Papers', two);
    };
  }

  // two OMR sheets on one A4: each sheet shrunk to A5 (same shape, 70.7%) and turned sideways, with a cut line in the middle
  function twoUp(pages) {
    // A4 landscape: two A4-shaped sheets shrunk to A5 (70.7%) side by side, with a dashed cut line in the middle
    const inner = s => s.replace('width="210mm" height="297mm"', 'width="210" height="297"');
    const half = (s, x) => `<g transform="translate(${x},0) scale(${(210 / 297).toFixed(5)})">${inner(s)}</g>`;
    const out = []; let buf = [];
    const flush = () => { if (!buf.length) return;
      out.push(`<svg data-land="1" xmlns="http://www.w3.org/2000/svg" width="297mm" height="210mm" viewBox="0 0 297 210"><rect width="297" height="210" fill="#fff"/>${half(buf[0], 0)}${buf[1] ? half(buf[1], 148.5) : ''}<line x1="148.5" y1="0" x2="148.5" y2="210" stroke="#999" stroke-width="0.2" stroke-dasharray="2 2"/></svg>`); buf = []; };
    pages.forEach(s => { if (!s.startsWith('<svg')) { flush(); out.push(s); return; } buf.push(s); if (buf.length === 2) flush(); });
    flush(); return out;
  }
  window.__twoUp = twoUp;
  const twoUpBox = id => `<div class="chk"><input type="checkbox" id="${id}" ${S.twoUp ? 'checked' : ''}><span>এক পাতায় ২টি OMR শিট (A4 আড়াআড়ি/landscape, মাঝখান থেকে কেটে দুটো A5 শিট)</span></div>`;
  const twoUpOn = id => { const on = !!($(id) && $(id).checked); if (on !== !!S.twoUp) { S.twoUp = on; DB.setKV('settings', S); } return on; };
  function printPages(svgs, name, two) {
    if (two) svgs = twoUp(svgs);
    const w = window.open('', '_blank'); if (!w) return toast('পপ-আপ বন্ধ আছে, ব্রাউজারে অনুমতি দিন');
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(name || 'OMR_Sheet')}</title><link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Bengali:wght@400;700&display=swap" rel="stylesheet">
      <style>@page{size:A4 ${svgs.every(s => s.startsWith('<svg data-land')) ? 'landscape' : ''};margin:0}@page land{size:A4 landscape;margin:0}body{margin:0}.pg{width:210mm;height:297mm;page-break-after:always;overflow:hidden}.pg.land{page:land;width:297mm;height:210mm}.pg:last-child{page-break-after:auto}svg{display:block}${PAPER_CSS}</style></head>
      <body>${svgs.map(s => s.startsWith('<svg') ? `<div class="pg${s.startsWith('<svg data-land') ? ' land' : ''}">${s}</div>` : s).join('')}<script>document.fonts.ready.then(()=>setTimeout(()=>print(),400))<\/script></body></html>`);
    w.document.close();
  }

  // ---------- scanning ----------
  function pickImages(multi, cb, useInput, cam) {
    if (!multi && !useInput && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) return liveCamera(cb, cam || {});
    const inp = multi ? $('gal') : $('cam');
    inp.onchange = () => { const f = [...inp.files]; inp.value = ''; if (f.length) cb(f); };
    inp.click();
  }
  // the app's own camera view: always asks for the back camera (the file picker's "capture" is ignored by some phones and opens the front one)
  // Auto capture (like EvalBee): the camera watches the frame, and as soon as the four corner squares are steady
  // and the sheet reads cleanly, it takes the picture by itself. cam.tpl = sheet layout, cam.many = keep the
  // camera open for the next sheet (scan tab), otherwise it closes after one sheet.
  // a short, soft camera sound: a click and a little two-note chime (made in the browser, no sound file)
  function shutter() {
    try {
      const A = shutter.ctx || (shutter.ctx = new (window.AudioContext || window.webkitAudioContext)()); if (A.state === 'suspended') A.resume();
      const t = A.currentTime, out = A.createGain(); out.gain.value = 0.5; out.connect(A.destination);
      const n = A.createBufferSource(), buf = A.createBuffer(1, A.sampleRate * 0.05, A.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
      const ng = A.createGain(); ng.gain.value = 0.6; n.buffer = buf; n.connect(ng); ng.connect(out); n.start(t);
      [[1318.5, 0.06], [1760, 0.15]].forEach(([f, dt]) => { const o = A.createOscillator(), g = A.createGain(); o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0, t + dt); g.gain.linearRampToValueAtTime(0.35, t + dt + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dt + 0.35);
        o.connect(g); g.connect(out); o.start(t + dt); o.stop(t + dt + 0.4); });
    } catch (e) {}
  }
  async function liveCamera(cb, cam) {
    const tpl = cam.tpl, many = !!cam.many;
    try { const A = shutter.ctx || (shutter.ctx = new (window.AudioContext || window.webkitAudioContext)()); if (A.state === 'suspended') A.resume(); } catch (e) {}
    if (S.autoCap === undefined) S.autoCap = true;
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;z-index:50;background:#000;display:flex;flex-direction:column';
    ov.innerHTML = `<div class="cm_box" style="flex:1;position:relative;overflow:hidden"><video playsinline autoplay muted style="width:100%;height:100%;object-fit:contain"></video>
      <canvas class="cm_ov" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none"></canvas>
      <div class="cm_frame" style="position:absolute;left:50%;top:50%;width:min(80vw,56vh);aspect-ratio:210/297;transform:translate(-50%,-50%);border:2px dashed rgba(255,255,255,.7);border-radius:6px;pointer-events:none"></div>
      <div class="cm_msg" style="position:absolute;top:10px;left:8px;right:8px;text-align:center;color:#fff;font-size:15px;text-shadow:0 1px 3px #000">শিটের চার কোণের কালো ঘর ফ্রেমের ভেতরে রাখুন</div>
      <div class="cm_done" style="position:absolute;bottom:10px;left:8px;right:8px;text-align:center;color:#b9f6ca;font-size:15px;font-weight:700;text-shadow:0 1px 3px #000"></div></div>
      <div style="display:flex;gap:10px;justify-content:center;align-items:center;padding:12px;background:#111">
      <button class="btn2 cm_x" style="flex:0 0 auto">${many ? '✓ শেষ' : '✕ বন্ধ'}</button><button class="cm_go" style="flex:0 0 auto;width:70px;height:70px;border-radius:50%;font-size:26px;padding:0">📸</button><button class="btn2 cm_sw" style="flex:0 0 auto">🔄</button></div>
      <div style="display:flex;justify-content:center;gap:18px;align-items:center;padding:0 0 10px;background:#111;color:#ddd;font-size:13px">
      ${tpl ? `<label style="display:flex;gap:6px;align-items:center;white-space:nowrap"><input type="checkbox" class="cm_auto" ${S.autoCap ? 'checked' : ''}>অটো ছবি</label>` : ''}<a href="#" class="cm_sys" style="color:#9cf">ফোনের ক্যামেরা অ্যাপ</a></div>`;
    document.body.appendChild(ov);
    const q = c => ov.querySelector(c), v = q('video'), oc = q('.cm_ov'), msg = q('.cm_msg'), done = q('.cm_done');
    let stream = null, facing = 'environment', alive = true, busy = false, last = null, steady = 0, gone = true, taken = 0, lastKey = '', timer = 0, capPts = null;
    const say = t => { if (msg.textContent !== t) msg.textContent = t; };
    const stop = () => { if (stream) stream.getTracks().forEach(x => x.stop()); stream = null; };
    const close = () => { alive = false; clearTimeout(timer); stop(); ov.remove(); };
    const start = async () => { stop();
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 3840 }, height: { ideal: 2160 } } }); v.srcObject = stream; await v.play().catch(() => {});
        // ask the camera to keep focusing (where the phone allows it)
        try { const tr = stream.getVideoTracks()[0], cp = tr.getCapabilities ? tr.getCapabilities() : {}; if (cp.focusMode && cp.focusMode.includes('continuous')) await tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch (e) {}
        loop(); }
      catch (e) { close(); toast('অ্যাপের ক্যামেরা খোলা যায়নি, ফোনের ক্যামেরা খুলছে', 3000); pickImages(false, cb, true); } };
    const frame = () => { const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0); return c; };
    // draw the found corners over the video (green = steady, yellow = found)
    const draw = (pts, col) => {
      const bw = oc.clientWidth, bh = oc.clientHeight; if (oc.width !== bw) oc.width = bw; if (oc.height !== bh) oc.height = bh;
      const x = oc.getContext('2d'); x.clearRect(0, 0, bw, bh); if (!pts) return;
      const s = Math.min(bw / v.videoWidth, bh / v.videoHeight), ox = (bw - v.videoWidth * s) / 2, oy = (bh - v.videoHeight * s) / 2;
      const P = pts.map(p => [ox + p[0] * s, oy + p[1] * s]);
      x.strokeStyle = col; x.lineWidth = 4; x.beginPath(); [0, 1, 3, 2, 0].forEach((k, i) => i ? x.lineTo(...P[k]) : x.moveTo(...P[k])); x.stroke();
      x.fillStyle = col; P.forEach(p => { x.beginPath(); x.arc(p[0], p[1], 9, 0, 7); x.fill(); });
    };
    const give = (c, res) => new Promise(ok => c.toBlob(b => {
      if (!b) return ok(false);
      const f = new File([b], 'camera.jpg', { type: 'image/jpeg' }); if (res) f._res = res;
      if (navigator.vibrate) navigator.vibrate(90);
      shutter();
      if (!many) close(); else { taken++; done.textContent = `✓ ${bn(taken)}টি খাতা নেওয়া হয়েছে${res && res.roll ? ` (শেষ রোল ${res.roll})` : ''}। পরের খাতা রাখুন`; }
      cb([f]); ok(true);
    }, 'image/jpeg', 0.92));
    // one picture: read it here first, so a blurred or cut-off frame is never handed over
    const tryTake = async (manual) => {
      const c = frame();
      if (!tpl) return give(c, null);
      say('পড়া হচ্ছে…');
      await new Promise(r => setTimeout(r, 20));
      const res = OMR.read(c, tpl);
      if (!res.ok) { if (manual) say(readErr(res)); return false; }
      const key = (res.roll || '') + '|' + res.answers.join(',');
      if (many && key === lastKey && !manual) return false;   // the same sheet is still lying there
      lastKey = key; gone = false; steady = 0; capPts = last;
      return give(c, res);
    };
    const loop = async () => {
      if (!alive) return;
      timer = setTimeout(loop, 220);
      if (busy || !tpl || !v.videoWidth) return;
      busy = true;
      try {
        const c = document.createElement('canvas'), k = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight));
        c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        const d = OMR.detect(c, tpl);
        if (!d) { draw(null); last = null; steady = 0; gone = true; say(taken ? 'পরের খাতা ফ্রেমের ভেতরে রাখুন' : 'শিটের চার কোণের কালো ঘর ফ্রেমের ভেতরে রাখুন'); return; }
        const pts = d.pts.map(p => [p[0] / k, p[1] / k]);
        if (d.span < 0.42) { draw(pts, '#ffd54f'); steady = 0; last = pts; say('আরেকটু কাছে আনুন'); return; }
        const move = last ? Math.max(...pts.map((p, i) => Math.hypot(p[0] - last[i][0], p[1] - last[i][1]))) / Math.max(v.videoWidth, v.videoHeight) : 1;
        steady = move < 0.012 ? steady + 1 : 0; last = pts;
        draw(pts, steady >= 2 ? '#00e676' : '#ffd54f');
        if (!S.autoCap) { say('ঠিক আছে, এখন 📸 চাপুন'); return; }
        // after a sheet is taken, wait until it is moved away (or another sheet is laid down in a new spot)
        if (many && !gone && capPts) {
          const mv = Math.max(...pts.map((p, i) => Math.hypot(p[0] - capPts[i][0], p[1] - capPts[i][1]))) / Math.max(v.videoWidth, v.videoHeight);
          if (mv > 0.05) gone = true; else { say('আগের খাতাটি সরিয়ে পরেরটি রাখুন'); return; }
        }
        if (steady < 2) { say('নড়বেন না…'); return; }
        await tryTake(false);
      } catch (e) { console.error(e); }
      finally { busy = false; }
    };
    q('.cm_x').onclick = close;
    q('.cm_sw').onclick = () => { facing = facing === 'environment' ? 'user' : 'environment'; start(); };
    q('.cm_sys').onclick = ev => { ev.preventDefault(); close(); pickImages(false, cb, true); };
    if (q('.cm_auto')) q('.cm_auto').onchange = async () => { S.autoCap = q('.cm_auto').checked; await DB.setKV('settings', S); };
    q('.cm_go').onclick = async () => {
      if (!v.videoWidth) return toast('ক্যামেরা এখনো চালু হয়নি');
      if (busy) return; busy = true;
      try { await tryTake(true); } finally { busy = false; }
    };
    start();
  }
  function loadImg(file) {
    return new Promise((res, rej) => { const u = URL.createObjectURL(file), i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('ছবি খোলা যায়নি')); i.src = u; });
  }
  function readErr(res) {
    if (res.err === 'small') return 'শিট ছবিতে অনেক ছোট এসেছে। আরেকটু কাছ থেকে তুলুন।';
    return 'শিটের চার কোণের কালো ঘর খুঁজে পাওয়া যায়নি। পুরো শিট যেন ছবিতে আসে, আলো ভালো থাকে, আর ক্যামেরা সোজা থাকে।';
  }
  const WHY = { empty: 'ভরাট করা হয়নি', multi: 'একাধিক বৃত্ত ভরাট', partial: 'বৃত্ত পুরো ভরাট হয়নি' };

  async function scanTab(exam, el) {
    const miss = keyMissing(exam);
    const tpl = tplOf(exam);
    const students = (await examStudents(exam));
    const byRoll = new Map(students.map(s => [normRoll(s.roll), s]));
    const done = await DB.by('results', 'exam', exam.id);
    const allB = await DB.all('batches');
    const nbOpts = exam.batchId ? allB.filter(b => b.id === exam.batchId) : allB.filter(b => !exam.cls || !b.cls || b.cls === exam.cls);
    if (!nbOpts.length) nbOpts.push({ id: '_new', name: exam.cls ? clsName(exam.cls) : 'নতুন ব্যাচ' });
    const doneRoll = new Map(done.map(r => [normRoll(r.roll), r]));
    const queue = [];
    el.innerHTML = `${miss.length ? `<div class="probs">উত্তরপত্রে ${miss.map(([s, n]) => (exam.sets.length ? 'সেট ' + exam.sets[s] + ': ' : '') + bn(n) + 'টি প্রশ্নের উত্তর নেই').join(', ')}। খাতা স্ক্যান করে রাখা যাবে, পরে <a href="#/exam/${exam.id}/key">উত্তরপত্র</a> দিলে নম্বর হিসাব হবে।</div>` : ''}
      <div class="card"><button class="big" id="s_cam">📷 OMR স্ক্যান করুন</button>
      <p class="mut">টিপস: খাতা সমতল জায়গায় রাখুন, চার কোণের কালো ঘর যেন ছবিতে থাকে, ছায়া যেন না পড়ে। এখন পর্যন্ত <b id="s_cnt">${bn(done.length)}</b>টি খাতা দেখা হয়েছে${students.length ? ` (মোট শিক্ষার্থী ${bn(students.length)})` : ''}।</p></div>
      <div id="s_out"></div>`;
    const out = $('s_out');
    const run = async files => {
      for (const f of files) {
        out.innerHTML = '';
        const card = document.createElement('div'); card.className = 'card'; card.innerHTML = `<div class="mut">${esc(f.name || 'ছবি')} পড়া হচ্ছে…</div>`;
        out.prepend(card);
        await new Promise(r => setTimeout(r, 30));
        try { await processOne(f, card); } catch (e) { console.error(e); card.innerHTML = `<div class="probs bad">${esc(e.message)}</div>`; }
      }
    };
    // one sheet at a time: hold the phone over the sheet, it is taken by itself, then Save → SMS → next sheet
    $('s_cam').onclick = () => pickImages(false, run, false, { tpl });

    async function processOne(file, card, again) {
      const img = await loadImg(file);
      const res = file._res || OMR.read(img, tpl);
      if (!res.ok) { card.innerHTML = `<div class="probs bad">${esc(file.name || '')}: ${readErr(res)}</div>`; return; }
      const dg = splitDigits(tpl, res), P = tpl.pages;
      let page = P > 1 ? res.page : 0, seg = res.answers.slice();
      const off = () => (page || 0) * tpl.perPage, segLen = () => Math.max(0, Math.min(tpl.perPage, exam.nQ - off()));
      const r = { id: DB.uid(), examId: exam.id, roll: dg.rollStr || '', set: exam.sets.length ? res.set : 0, answers: [], at: Date.now() };
      const issues = [], warns = [], warns0 = [];
      dg.roll.forEach((d, i) => { if (typeof d !== 'number') issues.push(`রোলের ${bn(i + 1)} নম্বর ঘরে ${WHY[d]}`); });
      const cl = design().codeLabel || 'কোড';
      // a code that is printed pre-filled is already known: if the photo doesn't show it clearly, use the exam's own code instead of stopping
      const codeBad = dg.code.some(d => typeof d !== 'number');
      if (codeBad && exam.code) warns0.push(`${cl} পরিষ্কার পড়া যায়নি, এই পরীক্ষার ${cl} ${exam.code} ধরা হলো`);
      else dg.code.forEach((d, i) => { if (typeof d !== 'number') issues.push(`${cl}-এর ${bn(i + 1)} নম্বর ঘরে ${WHY[d]}`); });
      if (exam.code && dg.codeStr && dg.codeStr !== exam.code) issues.push(`এই খাতায় ${cl} ${dg.codeStr}, কিন্তু এই পরীক্ষার ${cl} ${exam.code}। অন্য পরীক্ষার খাতা কিনা দেখুন।`);
      if (exam.sets.length && res.set == null) issues.push(`সেট কোড: ${WHY[res.setDigit] || 'পড়া যায়নি'}`);
      else if (exam.sets.length && res.set >= exam.sets.length) { issues.push(`শিটে ${SHEET.LABELS[exam.lang || 'bn'][res.set]} সেট ভরাট, কিন্তু এই পরীক্ষায় সেট ${exam.sets.join(', ')}। সেট বেছে দিন।`); r.set = null; }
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
      // handwritten name: cut the name box out of the photo and let the AI read it and compare with the roll's student
      let nc = null;
      // the whole strip of write-in boxes (name, mobile, ...): works whichever boxes the sheet was printed with
      const nameCrop = () => { const b = { x: 18, y: 36.3, w: 174, h: 17.9 }; if (!res.H || !res.canvas) return '';
        const k = 7, w = Math.round(b.w * k), h = Math.round(b.h * k), src = res.canvas, sd = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, src.width, src.height).data;
        const c = document.createElement('canvas'); c.width = w; c.height = h; const cx = c.getContext('2d'), od = cx.createImageData(w, h);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = res.H(b.x + x / k, b.y + y / k), sx = Math.round(q[0]), sy = Math.round(q[1]), o = (y * w + x) * 4;
          if (sx >= 0 && sy >= 0 && sx < src.width && sy < src.height) { const i = (sy * src.width + sx) * 4; od.data[o] = sd[i]; od.data[o + 1] = sd[i + 1]; od.data[o + 2] = sd[i + 2]; } od.data[o + 3] = 255; }
        cx.putImageData(od, 0, 0); return c.toDataURL('image/jpeg', 0.85); };
      const checkName = async () => {
        const st = byRoll.get(normRoll(r.roll));
        if (!S.aiKey || S.nameChk === false || (P > 1 && page) || !r.roll || exam.perStudent) return;
        const im = nameCrop(); if (!im) return;
        nc = { wait: true, img: im, exp: normRoll(r.roll) }; view();
        try { nc = Object.assign(await QAI.readName({ key: S.aiKey, image: im, expected: st ? st.name : '', students: students.map(x => ({ roll: x.roll, name: x.name })) }), { img: im, exp: nc.exp }); }
        catch (e) { nc = { err: e.message, img: im }; }
        if (card.isConnected && card.querySelector('#sv')) view();
      };
      const nameOk = () => nc && !nc.wait && !nc.err && !nc.blank && ((nc.same && nc.exp === normRoll(r.roll)) || (nc.roll && normRoll(nc.roll) === normRoll(r.roll)));
      const nameHtml = () => {
        if (!nc) return '';
        if (nc.wait) return '<div class="mut" style="margin-top:6px">✍️ খাতায় লেখা নাম পড়া হচ্ছে…</div>';
        if (nc.err) return `<div class="mut" style="margin-top:6px">✍️ নাম মেলানো যায়নি (${esc(nc.err)})। খাতার নাম নিজে দেখে নিন।</div>`;
        const ok = nameOk(), sug = !ok && nc.roll ? byRoll.get(normRoll(nc.roll)) : null, cur = byRoll.get(normRoll(r.roll));
        if (!cur) return `<div style="margin-top:6px">✍️ খাতায় লেখা: <b>${nc.blank ? 'কিছু লেখা নেই' : esc(nc.written)}</b>${nc.mobile ? ' · মোবাইল ' + esc(nc.mobile) : ''}</div><img src="${nc.img}" style="max-width:100%;border:1px solid #ddd;border-radius:6px;margin-top:4px">
          ${sug ? `<div class="probs">এটা হয়তো ${esc(sug.name)} (রোল ${esc(sug.roll)}) এর খাতা। <button class="btnok" id="nm_fix">তার নামে দিন</button></div>` : ''}`;
        return `<div style="margin-top:6px">✍️ খাতায় লেখা: <b>${nc.blank ? 'কিছু লেখা নেই' : esc(nc.written)}</b> ${ok ? '<span class="pill ok">নাম মিলেছে ✓</span>' : ''}</div>
          <img src="${nc.img}" style="max-width:100%;border:1px solid #ddd;border-radius:6px;margin-top:4px">
          ${ok ? '' : `<div class="probs bad">${nc.blank ? 'খাতায় নাম লেখা নেই।' : `খাতায় লেখা নাম আর রোল ${esc(r.roll)}${cur ? ' (' + esc(cur.name) + ')' : ''} এর নাম মেলেনি।`} ${r.zero ? '<b>এই খাতায় ০ নম্বর দেওয়া হবে।</b>' : 'কী করবেন?'}
            <div class="row" style="margin-top:6px">${sug && !r.zero ? `<button class="btnok" id="nm_fix">ঠিক করুন: ${esc(sug.name)} (রোল ${esc(sug.roll)})</button>` : ''}${r.zero ? '<button class="btn2" id="nm_unz">শূন্য বাতিল</button>' : `<button class="btn2" id="nm_pick">অন্য শিক্ষার্থী বেছে নিন</button><button class="btnr" id="nm_zero">শূন্য (০) দিন</button>`}</div></div>`}`;
      };
      // roll not in the list: add this student right here (name / mobile read from the sheet when the AI is on), then save the sheet
      const nd = {};
      const newHtml = () => {
        if (exam.perStudent || !r.roll || byRoll.get(normRoll(r.roll))) return '';
        const v = k => nd[k] != null ? nd[k] : k === 'name' ? (nc && !nc.wait && !nc.err && !nc.blank ? nc.written : '') : k === 'mob' ? (dg.mobStr || (nc && nc.mobile ? phoneOf(nc.mobile) : '')) : k === 'roll' ? r.roll : '';
        const opts = nbOpts.map(b => `<option value="${b.id}" ${b.id === (nd.b || nbOpts[0].id) ? 'selected' : ''}>${esc(b.name)}</option>`).join('');
        return `<div class="addst"><b>➕ নতুন শিক্ষার্থী হিসেবে যোগ করুন</b> <span class="mut">${nc && nc.wait ? '(খাতা থেকে নাম পড়া হচ্ছে…)' : '(দরকার হলে বদলান)'}</span>
          <div class="row"><input id="ns_name" placeholder="নাম *" value="${esc(v('name'))}"><input id="ns_roll" placeholder="রোল *" inputmode="numeric" value="${esc(v('roll'))}" style="flex:0 1 100px"></div>
          <div class="row"><input id="ns_mob" placeholder="মোবাইল" inputmode="tel" value="${esc(v('mob'))}"><select id="ns_who" style="flex:0 1 130px">${[['phone', 'শিক্ষার্থীর'], ['father', 'বাবার'], ['mother', 'মায়ের']].map(([k, t]) => `<option value="${k}" ${k === (nd.who || 'phone') ? 'selected' : ''}>${t} মোবাইল</option>`).join('')}</select></div>
          ${nbOpts.length > 1 ? `<label>ব্যাচ</label><select id="ns_b">${opts}</select>` : `<div class="mut">ব্যাচ: ${esc(nbOpts[0].name)}</div>`}
          <button class="btnok" id="ns_ok" style="margin-top:8px">✔ যোগ করুন ও খাতা সেভ করুন</button></div>`;
      };
      const view = () => {
        const st = byRoll.get(normRoll(r.roll)), prev = doneRoll.get(normRoll(r.roll));
        const g = grade(exam, r.answers, r.set, r.roll, r.zero);
        const probs = issues.slice(), notes = warns0.slice();
        if (r.zero) notes.push('নাম না মেলায় এই খাতায় ০ নম্বর দেওয়া হবে।');
        if (tpl.mobDigits && !dg.mobStr) notes.push('মোবাইল নম্বরের ঘর পরিষ্কার পড়া যায়নি বা ফাঁকা।');
        const stPh = st ? [st.phone, st.father, st.mother].filter(Boolean) : [];
        if (st && dg.mobStr && !stPh.includes(dg.mobStr)) notes.push(stPh.length ? `খাতায় মোবাইল ${dg.mobStr}, তালিকায় ${stPh.join(', ')}।` : `খাতায় মোবাইল ${dg.mobStr}, তালিকায় কোনো নম্বর নেই।`);
        if (r.roll && !st && students.length && !exam.perStudent) probs.push(`রোল ${r.roll} শিক্ষার্থীর তালিকায় নেই`);
        if (exam.perStudent && r.roll && !(exam.pkeys || {})[normRoll(r.roll)]) probs.push(`রোল ${r.roll} এর জন্য কোনো প্রশ্নপত্র বানানো হয়নি, তাই উত্তরপত্রও নেই।`);
        if (prev && prev.id !== r.id) {
          if (P === 1 || (prev.pagesDone || []).includes(page)) probs.push(`রোল ${r.roll}${prev.name ? ' (' + prev.name + ')' : ''} এর ${P > 1 ? `পাতা ${bn(page + 1)} ` : ''}খাতা আগেই সেভ আছে${prev.nKey ? ' (' + num(prev.score) + ' নম্বর)' : ''}। দুইজন একই রোল লিখেছে কিনা দেখুন: খাতায় লেখা নাম মিলিয়ে নিচ থেকে সঠিক শিক্ষার্থী বেছে নিন। একই শিক্ষার্থীর খাতা হলে সেভ করলে আগেরটা বদলে যাবে।`);
          else notes.push(`রোল ${r.roll} এর আগের পাতার সাথে জুড়ে যাবে।`);
        }
        if (P > 1) { const left = Array.from({ length: needP(exam) }, (_, i) => i).filter(i => !r.pagesDone.includes(i)); if (left.length) notes.push(`বাকি পাতা: ${left.map(i => bn(i + 1)).join(', ')}`); }
        if (!g.nKey) notes.push('উত্তরপত্র এখনো দেওয়া হয়নি, তাই নম্বর ০ দেখাচ্ছে। উত্তরপত্র দিলে নিজে থেকে হিসাব হবে।');
        card.innerHTML = `<div class="row" style="align-items:flex-start"><div style="flex:1 1 200px">
          <div class="score">${g.nKey ? `${num(g.score)} <span class="mut">/ ${num(g.full)}</span>` : '<span class="mut">উত্তরপত্র নেই</span>'}</div>
          <div class="who ${st ? '' : 'nobody'}"><div class="mut" style="font-size:12px">খাতায় লেখা নামের সাথে মিলিয়ে নিন</div><div class="wn">${st ? esc(st.name) : (r.roll ? 'এই রোলে কোনো শিক্ষার্থী নেই' : 'রোল পড়া যায়নি')}</div>
          <div>রোল: <input id="rr" value="${esc(r.roll)}" inputmode="numeric" style="width:120px;display:inline-block"></div>
 ${nameHtml()}${newHtml()}
          ${students.length ? `<select id="rpick" style="margin-top:6px"><option value="">নাম মেলেনি? সঠিক শিক্ষার্থী বেছে নিন…</option>${students.slice().sort((a, b) => (+normRoll(a.roll) || 0) - (+normRoll(b.roll) || 0)).map(x => { const dn = doneRoll.get(normRoll(x.roll)); return `<option value="${esc(x.roll)}">${esc(x.roll)} · ${esc(x.name)}${dn && dn.id !== r.id ? ' (খাতা আছে)' : ''}</option>`; }).join('')}</select>` : ''}</div>
          ${P > 1 ? `<div style="margin-top:6px">পাতা: <select id="rp" style="width:90px;display:inline-block">${Array.from({ length: P }, (_, i) => `<option value="${i}" ${page === i ? 'selected' : ''}>${bn(i + 1)}</option>`).join('')}${page == null ? '<option selected value="">?</option>' : ''}</select></div>` : ''}
          ${exam.sets.length ? `<div style="margin-top:6px">সেট: <select id="rs" style="width:90px;display:inline-block">${exam.sets.map((s, i) => `<option value="${i}" ${r.set === i ? 'selected' : ''}>${esc(s)}</option>`).join('')}${r.set == null ? '<option selected value="">?</option>' : ''}</select></div>` : ''}
          <div class="mut" style="margin-top:6px">সঠিক ${bn(g.correct)} · ভুল ${bn(g.wrong)} · খালি ${bn(g.blank)}${g.invalid ? ' · অস্পষ্ট ' + bn(g.invalid) : ''}</div>
          ${probs.length ? `<div class="probs bad">${probs.map(esc).join('<br>')}</div>` : ''}${warns.length ? `<div class="probs">${warns.map(esc).join('<br>')}</div>` : ''}${notes.length ? `<div class="mut" style="margin-top:6px">${notes.map(esc).join('<br>')}</div>` : ''}
          ${st && dg.mobStr && ![st.phone, st.father, st.mother].includes(dg.mobStr) ? `<button class="btn2" id="mb_sv" style="margin-top:6px">📱 ${esc(dg.mobStr)} ${esc(st.name)}-এর মোবাইল হিসেবে সেভ করুন</button>` : ''}
          <div class="row" style="margin-top:8px"><button class="btnok" id="sv">সেভ</button><button class="btn2" id="ed">উত্তর ঠিক করুন</button><button class="btn2" id="rsc">🔄 পুনরায় স্ক্যান করুন</button><button class="btnr" id="dc">বাদ দিন</button></div>
          </div><div style="flex:1 1 240px"><img class="scanimg" src="${canvas.toDataURL('image/jpeg', 0.7)}"></div></div><div id="edbox"></div>`;
        const setRoll = v => { delete r.zero; syncSeg(); r.roll = toEn(v); issues.splice(0, issues.length, ...issues.filter(x => !x.startsWith('রোলের'))); rebase(); view(); };
        card.querySelector('#rr').onchange = e => setRoll(e.target.value);
        const rk = card.querySelector('#rpick'); if (rk) rk.onchange = e => { if (e.target.value) setRoll(e.target.value); };
        const nb = id => card.querySelector('#' + id);
        if (nb('nm_fix')) nb('nm_fix').onclick = () => { delete r.zero; setRoll(nc.roll); };
        if (nb('nm_pick')) nb('nm_pick').onclick = () => { rk.focus(); rk.scrollIntoView({ block: 'center' }); try { rk.showPicker(); } catch (e) { } };
        if (nb('nm_zero')) nb('nm_zero').onclick = () => { r.zero = true; view(); };
        if (nb('nm_unz')) nb('nm_unz').onclick = () => { delete r.zero; view(); };
        [['ns_name', 'name'], ['ns_roll', 'roll'], ['ns_mob', 'mob'], ['ns_who', 'who'], ['ns_b', 'b']].forEach(([id, k]) => { if (nb(id)) nb(id).oninput = nb(id).onchange = e => nd[k] = e.target.value; });
        if (nb('mb_sv')) nb('mb_sv').onclick = async () => { const st = byRoll.get(normRoll(r.roll)); if (!st) return;
          const k = !st.phone ? 'phone' : !st.father ? 'father' : !st.mother ? 'mother' : 'phone';
          if (k === 'phone' && st.phone && !confirm(`${st.name}-এর মোবাইল ${st.phone} বদলে ${dg.mobStr} হবে?`)) return;
          st[k] = dg.mobStr; await DB.put('students', st); toast('মোবাইল সেভ হয়েছে'); view(); };
        if (nb('ns_ok')) nb('ns_ok').onclick = async () => {
          const name = nb('ns_name').value.trim(), roll = toEn(nb('ns_roll').value).trim();
          if (!name || !roll) return toast('নাম আর রোল দুটোই দিন');
          if (!/^\d+$/.test(roll)) return toast('রোল শুধু সংখ্যা হবে');
          if (byRoll.get(normRoll(roll))) return toast(`রোল ${roll} আরেকজন শিক্ষার্থীর (${byRoll.get(normRoll(roll)).name}), অন্য রোল দিন`, 3500);
          let bid = nb('ns_b') ? nb('ns_b').value : nbOpts[0].id;
          if (bid === '_new') { bid = DB.uid(); await DB.put('batches', { id: bid, name: nbOpts[0].name, cls: exam.cls || '', created: Date.now() }); }
          const stu = { id: DB.uid(), batchId: bid, roll, name, school: '', phone: '', father: '', mother: '' };
          stu[nb('ns_who').value] = phoneOf(nb('ns_mob').value);
          await DB.put('students', stu); students.push(stu); byRoll.set(normRoll(roll), stu);
          if (nc && !nc.wait && !nc.err) { nc.same = true; nc.exp = normRoll(roll); }
          toast(`${name} (রোল ${roll}) নতুন শিক্ষার্থী হিসেবে যোগ হয়েছে`, 3000);
          if (normRoll(roll) !== normRoll(r.roll)) { syncSeg(); r.roll = roll; rebase(); }
          view(); save(true);
        };
        const rp = card.querySelector('#rp'); if (rp) rp.onchange = e => { syncSeg(); page = e.target.value === '' ? null : +e.target.value; issues.splice(0, issues.length, ...issues.filter(x => !x.startsWith('পাতা'))); setWarns(); rebase(); canvas = OMR.rectify(res, tpl, keySeg()); view(); };
        const rs = card.querySelector('#rs'); if (rs) rs.onchange = e => { r.set = e.target.value === '' ? null : +e.target.value; issues.splice(0, issues.length, ...issues.filter(x => !x.startsWith('সেট'))); canvas = OMR.rectify(res, tpl, keySeg()); view(); };
        card.querySelector('#dc').onclick = () => card.remove();
        card.querySelector('#rsc').onclick = rescan;
        card.querySelector('#ed').onclick = () => answerEditor(exam, r, card.querySelector('#edbox'), view, P > 1 ? [off(), off() + segLen()] : null);
        card.querySelector('#sv').onclick = () => save(true);
        return probs.length;
      };
      // take a new photo of this same sheet; it replaces this card (and, once saved, the earlier result of that roll)
      const rescan = () => pickImages(false, files => { card.innerHTML = '<p class="mut">পড়া হচ্ছে…</p>'; processOne(files[0], card, true); }, false, { tpl });
      const save = async manual => {
        if (!r.roll) return toast('রোল নম্বর দিন');
        if (P > 1 && page == null) return toast('পাতা নম্বর বেছে নিন');
        if (exam.sets.length && r.set == null) return toast('সেট বেছে নিন');
        syncSeg(); rebase();
        const prev = doneRoll.get(normRoll(r.roll));
        if (prev && prev.id !== r.id && (P === 1 || (prev.pagesDone || []).includes(page)) && !again &&
          !confirm(`রোল ${r.roll}${prev.name ? ' (' + prev.name + ')' : ''} এর খাতা আগেই সেভ আছে${prev.nKey ? ', ' + num(prev.score) + ' নম্বর' : ''}।\n\nএটা কি একই শিক্ষার্থীর খাতা? OK চাপলে আগেরটা মুছে এটা থাকবে।\nঅন্য শিক্ষার্থীর খাতা হলে Cancel চেপে সঠিক শিক্ষার্থী বেছে নিন।`)) return;
        if (prev && prev.id !== r.id) { r.id = prev.id; }
        const st = byRoll.get(normRoll(r.roll));
        const im = S.keepImg ? shrink(canvas, 2.5 / 4) : '';
        r.imgs = Object.assign({}, (prev && prev.imgs) || (prev && prev.img ? { 0: prev.img } : {}), im ? { [page || 0]: im } : {});
        r.img = r.imgs[0] || Object.values(r.imgs)[0] || '';
        if (nc && !nc.wait && !nc.err) r.nameRead = nc.blank ? '' : nc.written;
        if (!r.zero) delete r.zero;
        Object.assign(r, grade(exam, r.answers, r.set, r.roll, r.zero), { name: st ? st.name : (prev && prev.name) || '', studentId: st ? st.id : '' });
        await DB.put('results', r); doneRoll.set(normRoll(r.roll), Object.assign({}, r)); if ($('s_cnt')) $('s_cnt').textContent = bn(doneRoll.size);
        const left = P > 1 ? Array.from({ length: needP(exam) }, (_, i) => i).filter(i => !r.pagesDone.includes(i)) : [];
        card.innerHTML = `<div class="row"><div class="grow"><b>রোল ${esc(r.roll)}</b> ${esc(r.name)} ${exam.sets.length ? '· সেট ' + esc(exam.sets[r.set]) : ''}${P > 1 ? ` · পাতা ${bn(page + 1)}` : ''}${left.length ? ` <span class="mut">(বাকি পাতা ${left.map(i => bn(i + 1)).join(', ')})</span>` : ''}</div><span class="pill ok">${r.nKey ? num(r.score) + ' নম্বর · ' : ''}সেভ হয়েছে</span>${r.nKey && left.length === 0 ? '<button class="btn2 sm_go">📩 SMS</button>' : ''}<button class="btn2 rsc2">🔄 পুনরায় স্ক্যান</button></div><div class="sm_here"></div>
          <button class="big nx_scan" style="margin-top:10px">📷 পরের OMR স্ক্যান</button>`;
        card.querySelector('.nx_scan').onclick = () => $('s_cam').click();
        card.querySelector('.rsc2').onclick = rescan;
        const sg = card.querySelector('.sm_go'); if (sg) sg.onclick = async () => { const fresh = await DB.get('results', r.id);
          smsBox(exam, fresh, card.querySelector('.sm_here'), null, () => { if (!card.querySelector('.sm_ok')) sg.insertAdjacentHTML('beforebegin', '<span class="pill ok sm_ok">SMS ✓</span>'); }); };
        if (manual) toast('সেভ হয়েছে');
        if (sg) sg.click();   // the SMS box opens right after saving: send now, or go to the next sheet
        card.scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
      view(); checkName();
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
    box.innerHTML = `<p class="mut">শিক্ষার্থীর দাগ ঠিকমতো পড়া না হলে এখানে ঠিক করুন। নীল বর্ডার = সঠিক উত্তর।</p><div class="keygrid">${r.answers.slice(lo, hi).map((a, j) => { const i = lo + j; return `<div class="kq ${a < -1 ? 'flag' : ''}" title="${ACode[a] || ''}"><b>${bn(i + 1)}</b>${Array.from({ length: exam.nOpt }, (_, o) =>
      `<button class="op ${a === o ? (key[i] === o ? 'good' : 'wrong') : ''} ${key[i] === o ? 'key' : ''}" data-q="${i}" data-o="${o}">${optLab(exam, o)}</button>`).join('')}</div>`; }).join('')}</div>
      <button class="big btn2" id="edok">ঠিক আছে</button>`;
    box.querySelectorAll('.op').forEach(b => b.onclick = () => { const q = +b.dataset.q, o = +b.dataset.o; r.answers[q] = r.answers[q] === o ? -1 : o; r.edited = true; answerEditor(exam, r, box, after, range); });
    box.querySelector('#edok').onclick = () => { box.innerHTML = ''; after(); };
  }

  // ---------- result notice: A4, institution header, merit list, signatures (for the notice board) ----------
  function printResults(exam, rs, absent, st) {
    const I = S.inst || {}, d = exam.date ? new Date(exam.date + 'T00:00') : new Date(exam.created || Date.now());
    const date = `${bn(d.getDate())} ${MONTHS_BN[d.getMonth()]} ${bn(d.getFullYear())}`, full = rs[0].full;
    const sets = exam.sets.length > 0, pct = r => full ? Math.round(r.score / full * 100) : 0;
    const medal = ['🥇', '🥈', '🥉'], tone = ['#fff6d6', '#f1f3f6', '#fbeee3'];
    const top = rs.filter(r => r.rank <= 3).slice(0, 3);
    const meta = [exam.cls ? clsName(exam.cls) : '', exam.subject, exam.examCode ? 'কোড: ' + exam.examCode : '', 'তারিখ: ' + date].filter(Boolean).join('  •  ');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc((exam.name + ' Result').replace(/[\\/:*?"<>|]/g, '_'))}</title>
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Bengali:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>
@page{size:A4;margin:12mm 12mm 14mm}*{box-sizing:border-box}
body{margin:0;font-family:'Noto Sans Bengali',sans-serif;color:#1d2733;font-size:11pt;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.band{height:6px;background:linear-gradient(90deg,#1f4e79,#2b6cb0 60%,#c9a227);border-radius:3px;margin-bottom:10px}
.hd{display:flex;align-items:center;gap:14px;padding:0 0 10px;border-bottom:3px double #1f4e79}
.hd img{width:64px;height:64px;object-fit:contain}
.hd .t{flex:1;text-align:center}.hd h1{margin:0;font-size:22pt;font-weight:800;color:#1f4e79;line-height:1.2}
.hd .a{font-size:10pt;color:#555;margin-top:2px}.hd .sp{width:64px}
.rib{margin:12px auto 4px;text-align:center}.rib span{display:inline-block;background:#1f4e79;color:#fff;font-weight:700;font-size:13pt;padding:4px 26px;border-radius:999px;letter-spacing:.5px}
.ex{text-align:center;font-size:15pt;font-weight:700;margin:6px 0 2px}.mt{text-align:center;color:#555;font-size:10pt}
.sum{display:flex;justify-content:center;gap:0;margin:12px 0;border:1px solid #d5dde8;border-radius:10px;overflow:hidden}
.sum div{flex:1;text-align:center;padding:6px 4px;border-right:1px solid #d5dde8}.sum div:last-child{border-right:0}
.sum b{display:block;font-size:14pt;color:#1f4e79}.sum small{color:#666;font-size:9pt}
.top{display:flex;gap:10px;margin:4px 0 12px}.top>div{flex:1;border-radius:10px;padding:8px 10px;border:1px solid #e3d9b8;text-align:center}
.top .m{font-size:20pt;line-height:1}.top .nm{font-weight:700;font-size:11.5pt;margin-top:2px}.top .s{color:#555;font-size:9.5pt}
table{width:100%;border-collapse:collapse}thead{display:table-header-group}tr{page-break-inside:avoid}
th{background:#1f4e79;color:#fff;font-weight:600;font-size:10pt;padding:6px 6px;text-align:left}
td{padding:5px 6px;border-bottom:1px solid #e6ebf1;font-size:10.5pt}tbody tr:nth-child(even) td{background:#f7f9fc}
.n{text-align:right}.c{text-align:center}td.sc{font-weight:700;color:#1f4e79}
.ab{margin-top:12px;font-size:10pt;color:#444;border:1px dashed #c8d0db;border-radius:8px;padding:6px 10px}
.sig{display:flex;justify-content:space-between;margin-top:46px;page-break-inside:avoid}.sig div{width:30%;text-align:center;border-top:1px solid #333;padding-top:4px;font-size:10pt}
.ft{margin-top:14px;display:flex;justify-content:space-between;color:#888;font-size:8.5pt}
</style></head><body>
<div class="band"></div><div class="hd">${I.logo ? `<img src="${I.logo}">` : '<div class="sp"></div>'}<div class="t"><h1>${esc(I.name || '')}</h1><div class="a">${esc(instAddr(I))}${I.est ? ` • স্থাপিত ${bn(I.est)}` : ''}</div></div><div class="sp"></div></div>
<div class="rib"><span>পরীক্ষার ফলাফল</span></div>
<div class="ex">${esc(exam.name)}</div><div class="mt">${esc(meta)}</div>
<div class="sum"><div><b>${bn(rs.length)}</b><small>পরীক্ষার্থী</small></div><div><b>${num(full)}</b><small>পূর্ণমান</small></div><div><b>${num(st.hi)}</b><small>সর্বোচ্চ</small></div><div><b>${num(st.avg)}</b><small>গড়</small></div><div><b>${num(st.lo)}</b><small>সর্বনিম্ন</small></div>${absent.length ? `<div><b>${bn(absent.length)}</b><small>অনুপস্থিত</small></div>` : ''}</div>
${top.length >= 2 ? `<div class="top">${top.map(r => `<div style="background:${tone[r.rank - 1]}"><div class="m">${medal[r.rank - 1]}</div><div class="nm">${esc(r.name || 'রোল ' + r.roll)}</div><div class="s">রোল ${esc(r.roll)} • ${num(r.score)}/${num(full)}</div></div>`).join('')}</div>` : ''}
<table><thead><tr><th class="c" style="width:9%">মেধা</th><th style="width:13%">রোল</th><th>নাম</th>${sets ? '<th class="c" style="width:7%">সেট</th>' : ''}<th class="n" style="width:9%">সঠিক</th><th class="n" style="width:8%">ভুল</th><th class="n" style="width:11%">নম্বর</th><th class="n" style="width:9%">%</th></tr></thead><tbody>
${rs.map(r => `<tr${r.rank <= 3 ? ` style="background:${tone[r.rank - 1]}"` : ''}><td class="c"${r.rank <= 3 ? ` style="background:${tone[r.rank - 1]}"` : ''}><b>${bn(r.rank)}</b></td><td>${esc(r.roll)}</td><td>${esc(r.name || '')}</td>${sets ? `<td class="c">${esc(exam.sets[r.set] || '')}</td>` : ''}<td class="n">${bn(r.correct)}</td><td class="n">${bn(r.wrong)}</td><td class="n sc">${num(r.score)}</td><td class="n">${bn(pct(r))}%</td></tr>`).join('')}
</tbody></table>
${absent.length ? `<div class="ab"><b>অনুপস্থিত (${bn(absent.length)}):</b> ${absent.map(x => esc(x.roll + (x.name ? ' ' + x.name : ''))).join(', ')}</div>` : ''}
<div class="sig"><div>শ্রেণি শিক্ষক</div><div>পরীক্ষা নিয়ন্ত্রক</div><div>পরিচালক</div></div>
<div class="ft"><span>প্রকাশ: ${bn(new Date().getDate())} ${MONTHS_BN[new Date().getMonth()]} ${bn(new Date().getFullYear())}</span><span>OMR Checker</span></div>
<script>document.fonts.ready.then(()=>setTimeout(()=>print(),500))<\/script></body></html>`;
    const w = window.open('', '_blank'); if (!w) return toast('পপ-আপ বন্ধ আছে, ব্রাউজারে অনুমতি দিন');
    w.document.write(html); w.document.close();
  }

  // ---------- results ----------
  async function resultsTab(exam, el) {
    const all = await DB.by('results', 'exam', exam.id);
    const students = (await examStudents(exam));
    all.sort((a, b) => b.score - a.score || (+a.roll || 0) - (+b.roll || 0));
    // results taken off the merit list (r.noMerit) keep their marks but get no position and don't count in highest/average
    const rs = all.filter(r => !r.noMerit), outM = all.filter(r => r.noMerit);
    let rank = 0, last = null; rs.forEach((r, i) => { if (r.score !== last) { rank = i + 1; last = r.score; } r.rank = rank; });
    if (!all.length) { el.innerHTML = '<div class="card empty">এখনো কোনো খাতা স্ক্যান হয়নি।</div>'; return; }
    const sc = (rs.length ? rs : all).map(r => r.score), avg = sc.reduce((a, b) => a + b, 0) / sc.length;
    const seen = new Set(all.map(r => normRoll(r.roll))), absent = students.filter(s => !seen.has(normRoll(s.roll)));
    // per question analysis
    const P = tplOf(exam).pages, pagesLeft = r => P > 1 ? Array.from({ length: needP(exam) }, (_, i) => i).filter(i => !(r.pagesDone || [0]).includes(i)) : [];
    const noKey = keyMissing(exam).length;
    const qa = Array.from({ length: exam.nQ }, (_, i) => { let c = 0, n = 0; all.forEach(r => { const k = keyOf(exam, r.set, r.roll)[i]; if (k == null || bonusOf(exam, r.set)[i]) return; n++; if (r.answers[i] === k) c++; }); return n ? c / n : null; });
    el.innerHTML = `${noKey ? `<div class="probs noprint">উত্তরপত্র অসম্পূর্ণ, তাই নম্বর পুরো হিসাব হয়নি। <a href="#/exam/${exam.id}/key">উত্তরপত্র দিন</a>, সব খাতার নম্বর নিজে থেকে হিসাব হবে।</div>` : ''}
      <div class="card"><div class="mut">${esc(examLine(exam))}</div><div class="stat"><div><b>${bn(all.length)}</b>খাতা</div><div><b>${num(Math.max(...sc))}</b>সর্বোচ্চ</div><div><b>${num(avg)}</b>গড়</div><div><b>${num(Math.min(...sc))}</b>সর্বনিম্ন</div><div><b>${num(all[0].full)}</b>পূর্ণমান</div></div>
      <div class="row rowsm noprint" style="margin-top:8px"><button id="r_csv">Excel</button><button class="btn2" id="r_print">প্রিন্ট</button><a class="btn btnok" href="#/exam/${exam.id}/sms">📩 সবাইকে SMS (${bn(all.filter(r => r.smsAt).length)}/${bn(all.length)})</a></div></div>
      <div class="card"><h3>মেধাতালিকা</h3><div class="scroll"><table><tr><th>মেধা</th><th>রোল</th><th>নাম</th>${exam.sets.length ? '<th>সেট</th>' : ''}<th class="n">সঠিক</th><th class="n">ভুল</th><th class="n">খালি</th><th class="n">নম্বর</th><th class="noprint"></th></tr>
      ${rs.map(r => `<tr data-id="${r.id}" style="cursor:pointer"><td>${bn(r.rank)}</td><td>${esc(r.roll)}</td><td>${esc(r.name)}${r.zero ? ' <span class="pill" style="background:#fdecec;color:#b00020">নাম মেলেনি · ০</span>' : ''}${r.smsAt ? ` <span class="pill ok" title="${esc((r.smsTo || []).join(', '))}">SMS ✓</span>` : ''}${pagesLeft(r).length ? ` <span class="pill">পাতা ${pagesLeft(r).map(i => bn(i + 1)).join(', ')} বাকি</span>` : ''}</td>${exam.sets.length ? `<td>${esc(exam.sets[r.set] || '')}</td>` : ''}<td class="n">${bn(r.correct)}</td><td class="n">${bn(r.wrong)}</td><td class="n">${bn(r.blank)}</td><td class="n"><b>${num(r.score)}</b></td><td class="noprint"><button class="btn2" data-nom="${r.id}" title="মেধাতালিকা থেকে বাদ দিন" style="padding:2px 7px;font-size:12px">বাদ</button></td></tr>`).join('')}</table></div></div>
      ${outM.length ? `<div class="card"><h3>মেধাতালিকার বাইরে (${bn(outM.length)})</h3><p class="mut">এদের নম্বর থাকবে, কিন্তু মেধাক্রম, সর্বোচ্চ, গড় আর নোটিশ প্রিন্টে ধরা হবে না।</p>
        ${outM.map(r => `<div class="row" style="align-items:center;margin-top:6px"><span class="grow">রোল ${esc(r.roll)} · ${esc(r.name || '')} · <b>${num(r.score)}</b></span><button class="btn2" data-yesm="${r.id}" style="flex:0 0 auto;padding:4px 10px">ফিরিয়ে আনুন</button></div>`).join('')}</div>` : ''}
      ${absent.length ? `<div class="card"><h3>অনুপস্থিত / খাতা স্ক্যান হয়নি (${bn(absent.length)})</h3><div class="mut">${absent.map(s => esc(s.roll + ' ' + s.name)).join(', ')}</div></div>` : ''}
      <div class="card noprint"><h3>প্রশ্নভিত্তিক বিশ্লেষণ</h3><p class="mut">কত শতাংশ শিক্ষার্থী সঠিক করেছে। কম হলে সেই টপিক আবার পড়ানো দরকার।</p>
      <div class="keygrid">${qa.map((p, i) => `<div class="kq"><b>${bn(i + 1)}</b><div class="bar" style="flex:1"><i style="width:${p == null ? 0 : Math.round(p * 100)}%;background:${p == null ? '#ccc' : p < 0.4 ? 'var(--bad)' : p < 0.7 ? 'var(--warn)' : 'var(--ok)'}"></i></div><span class="mut" style="width:38px;text-align:right">${p == null ? '–' : bn(Math.round(p * 100)) + '%'}</span></div>`).join('')}</div></div>`;
    el.querySelectorAll('tr[data-id]').forEach(tr => tr.onclick = () => location.hash = `#/result/${tr.dataset.id}`);
    const setMerit = async (rid, off) => { const r = all.find(x => x.id === rid); if (!r) return; if (off) r.noMerit = true; else delete r.noMerit;
      await DB.put('results', r); toast(off ? `রোল ${r.roll} মেধাতালিকা থেকে বাদ দেওয়া হয়েছে` : `রোল ${r.roll} আবার মেধাতালিকায় এসেছে`); resultsTab(exam, el); };
    el.querySelectorAll('[data-nom]').forEach(b => b.onclick = ev => { ev.stopPropagation(); const r = all.find(x => x.id === b.dataset.nom);
      if (confirm(`রোল ${r.roll}${r.name ? ' (' + r.name + ')' : ''} মেধাতালিকা থেকে বাদ যাবে। নম্বর থেকে যাবে, পরে ফিরিয়ে আনা যাবে।`)) setMerit(r.id, true); });
    el.querySelectorAll('[data-yesm]').forEach(b => b.onclick = () => setMerit(b.dataset.yesm, false));
    $('r_print').onclick = () => printResults(exam, rs, absent, { avg, hi: Math.max(...sc), lo: Math.min(...sc) });
    $('r_csv').onclick = () => {
      const L = q => q;
      const head = ['মেধা', 'রোল', 'নাম'].concat(exam.sets.length ? ['সেট'] : [], ['সঠিক', 'ভুল', 'খালি', 'নম্বর'], Array.from({ length: exam.nQ }, (_, i) => 'প্র' + (i + 1)));
      const ans = a => a >= 0 ? optLab(exam, a) : a === -1 ? '' : '*';
      const rows = rs.map(r => [r.rank, r.roll, r.name].concat(exam.sets.length ? [exam.sets[r.set] || ''] : [], [r.correct, r.wrong, r.blank, r.score], r.answers.map(ans)));
      outM.forEach(r => rows.push(['মেধাতালিকার বাইরে', r.roll, r.name].concat(exam.sets.length ? [exam.sets[r.set] || ''] : [], [r.correct, r.wrong, r.blank, r.score], r.answers.map(ans))));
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
    const studs = (await examStudents(exam)).sort((a, b) => (+normRoll(a.roll) || 0) - (+normRoll(b.roll) || 0));
    const others = (await DB.by('results', 'exam', exam.id)).filter(x => x.id !== r.id);
    // wrong roll on the sheet: move this sheet to the right student (or swap with the sheet saved under that roll)
    const moveTo = async roll => {
      const st = studs.find(x => normRoll(x.roll) === normRoll(roll)); if (!st) return;
      const o = others.find(x => normRoll(x.roll) === normRoll(roll));
      if (o && !confirm(`রোল ${st.roll} (${st.name}) এর নামে আগেই একটা খাতা আছে${o.nKey ? ' (' + num(o.score) + ' নম্বর)' : ''}।\n\nOK চাপলে দুটো খাতা অদলবদল হবে: এই খাতা যাবে ${st.name} এর নামে, আর ওই খাতা যাবে রোল ${r.roll}${r.name ? ' (' + r.name + ')' : ''} এর নামে।`)) return;
      if (!o && !confirm(`এই খাতা রোল ${r.roll}${r.name ? ' (' + r.name + ')' : ''} থেকে সরিয়ে রোল ${st.roll} (${st.name}) এর নামে দেওয়া হবে।`)) return;
      if (o) { const me = studs.find(x => normRoll(x.roll) === normRoll(r.roll));
        Object.assign(o, { roll: r.roll, name: me ? me.name : r.name, studentId: me ? me.id : (r.studentId || '') }, grade(exam, o.answers, o.set, r.roll, o.zero)); delete o.smsAt; delete o.smsTo; await DB.put('results', o); }
      delete r.zero; Object.assign(r, { roll: st.roll, name: st.name, studentId: st.id }, grade(exam, r.answers, r.set, st.roll)); delete r.smsAt; delete r.smsTo;
      await DB.put('results', r); toast(`খাতাটি এখন ${st.name} (রোল ${st.roll}) এর নামে`, 3500); location.hash = `#/exam/${exam.id}/results`;
    };
    const render = () => {
      Object.assign(r, grade(exam, r.answers, r.set, r.roll, r.zero));
      main.innerHTML = `<div class="card"><div class="score">${num(r.score)} <span class="mut">/ ${num(r.full)}</span></div><div><b>${esc(r.name)}</b>${r.smsAt ? ' <span class="pill ok">SMS ✓</span>' : ''} · রোল ${esc(r.roll)} ${exam.sets.length ? '· সেট ' + esc(exam.sets[r.set]) : ''}</div>
        <div class="mut">সঠিক ${bn(r.correct)} · ভুল ${bn(r.wrong)} · খালি ${bn(r.blank)} · ${esc(exam.name)}</div>${r.edited ? '<div class="mut">হাতে সংশোধন করা হয়েছে</div>' : ''}
        ${r.nameRead != null ? `<div class="mut">✍️ খাতায় লেখা নাম: ${esc(r.nameRead || 'কিছু লেখা নেই')}</div>` : ''}
        <div class="chk"><input type="checkbox" id="zr" ${r.zero ? 'checked' : ''}><span>নাম না মেলায় এই খাতায় ০ নম্বর</span></div>
        ${studs.length ? `<label style="margin-top:8px">ভুল রোল লিখেছে? খাতাটি সঠিক শিক্ষার্থীর নামে দিন</label><select id="mv"><option value="">শিক্ষার্থী বেছে নিন…</option>${studs.filter(x => normRoll(x.roll) !== normRoll(r.roll)).map(x => `<option value="${esc(x.roll)}">${esc(x.roll)} · ${esc(x.name)}${others.some(o => normRoll(o.roll) === normRoll(x.roll)) ? ' (খাতা আছে, অদলবদল হবে)' : ''}</option>`).join('')}</select>` : ''}</div>
        <div class="card" id="edbox"></div>
        ${Object.entries(r.imgs || (r.img ? { 0: r.img } : {})).map(([p, im]) => `<div class="card">${Object.keys(r.imgs || {}).length > 1 ? `<b>পাতা ${bn(+p + 1)}</b>` : ''}<img class="scanimg" src="${im}"></div>`).join('')}
        <div class="row"><button class="btnok" id="sv">পরিবর্তন সেভ করুন</button><button class="btn2" id="sm">📩 SMS</button><a class="btn btn2" href="#/exam/${exam.id}/scan">🔄 পুনরায় স্ক্যান করুন</a><button class="btnr" id="dl">এই খাতা মুছে ফেলুন</button></div><div id="smbox"></div>`;
      $('sm').onclick = () => smsBox(exam, r, $('smbox'), null, () => render());
      $('zr').onchange = e => { if (e.target.checked) r.zero = true; else delete r.zero; render(); };
      if ($('mv')) $('mv').onchange = e => { if (e.target.value) moveTo(e.target.value); e.target.value = ''; };
      answerEditor(exam, r, $('edbox'), render);
      $('edbox').querySelector('#edok').remove();
      $('sv').onclick = async () => { await DB.put('results', r); toast('সেভ হয়েছে'); location.hash = `#/exam/${exam.id}/results`; };
      $('dl').onclick = async () => { if (!confirm('এই খাতার ফলাফল মুছে যাবে। নিশ্চিত?')) return; await DB.del('results', r.id); location.hash = `#/exam/${exam.id}/results`; };
    };
    const orig = answerEditor;
    render();
    void orig;
  });

  // ---------- result SMS: message from a template, checked numbers, sent from the phone's own SMS app or WhatsApp ----------
  // two templates: right after a scan (merit not known yet) and for the whole exam at once (with merit and highest)
  const SMS_SCAN = 'Dear #student_name,\nYour #exam_title ( #exam_date ).\nMarks: #total_obtained_marks/#full_marks\nWrong:#wrong_answers\n#institute Result Team';
  const SMS_ALL = 'Dear #student_name,\nYour #exam_title ( #exam_date ).\nMarks: #total_obtained_marks/#full_marks\nMerit: #merit_possion\nHighest: #highest_marks/#full_marks\nWrong:#wrong_answers\n#institute Result Team';
  const SMS_VARS = [['student_name', 'নাম'], ['roll', 'রোল'], ['exam_title', 'পরীক্ষার শিরোনাম (পরীক্ষার সেটিংসে লিখুন)'], ['exam_date', 'পরীক্ষার তারিখ'], ['exam_code', 'পরীক্ষার কোড'], ['subject', 'বিষয়'],
    ['total_obtained_marks', 'প্রাপ্ত নম্বর'], ['full_marks', 'পূর্ণমান'], ['percent', 'শতকরা'], ['correct', 'সঠিক'], ['wrong', 'ভুল'], ['blank', 'খালি'],
    ['wrong_answers', 'ভুল প্রশ্ন ও সঠিক উত্তর (যেমন 3B,7D)'], ['merit_possion', 'মেধাক্রম'], ['total_examinee', 'মোট পরীক্ষার্থী'], ['highest_marks', 'সর্বোচ্চ নম্বর'], ['average', 'গড়'], ['institute', 'প্রতিষ্ঠান (SMS-এর নাম)']];
  const SMS_ALIAS = { merit_position: 'merit_possion', name: 'student_name', exam: 'exam_title', date: 'exam_date', score: 'total_obtained_marks', full: 'full_marks', rank: 'merit_possion', total: 'total_examinee', highest: 'highest_marks', avg: 'average', inst: 'institute', code: 'exam_code' };
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const MONTHS_BN = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
  // ranks of every result of an exam, same rule as the merit list
  async function examStats(exam) {
    const rs = (await DB.by('results', 'exam', exam.id)).filter(r => !r.noMerit).sort((a, b) => b.score - a.score);
    const rank = {}; let k = 0, last = null; rs.forEach((r, i) => { if (r.score !== last) { k = i + 1; last = r.score; } rank[r.id] = k; });
    const sc = rs.map(r => r.score);
    return { rank, total: rs.length, highest: sc.length ? Math.max(...sc) : 0, avg: sc.length ? sc.reduce((a, b) => a + b, 0) / sc.length : 0 };
  }
  // wrong questions with the right option, short to keep the SMS cheap: "3B,7D" = Q3 answer B, Q7 answer D (blank ones are left out)
  function wrongList(exam, r, en) {
    const key = keyOf(exam, r.set, r.roll), B = bonusOf(exam, r.set), L = en ? SHEET.LABELS.en : SHEET.LABELS.bn, out = [];
    (r.answers || []).forEach((a, i) => { const k = key[i]; if (B[i] || k == null || k < 0 || a === k || a === -1) return; out.push(`${en ? i + 1 : bn(i + 1)}${L[k]}`); });
    return out;
  }
  function smsText(tpl, exam, r, st) {
    tpl = String(tpl || SMS_SCAN);
    const en = !/[ঀ-৿]/.test(tpl.replace(/#\w+|\{\w+\}/g, '')), N = v => en ? String(Math.round(v * 100) / 100) : num(v), D = en ? String : bn;
    const d = exam.date ? new Date(exam.date + 'T00:00') : new Date(exam.created || Date.now());
    const I = S.inst || {};
    const v = { student_name: r.name || (en ? 'Student' : 'শিক্ষার্থী'), roll: r.roll, exam_title: exam.smsTitle || exam.name, exam_date: `${D(d.getDate())} ${(en ? MONTHS : MONTHS_BN)[d.getMonth()]}`,
      exam_code: exam.examCode || '', subject: exam.subject || '', total_obtained_marks: N(r.score), full_marks: N(r.full), percent: r.full ? N(r.score / r.full * 100) + '%' : '',
      correct: D(r.correct), wrong: D(r.wrong), blank: D(r.blank), wrong_answers: '\u0000W',
      merit_possion: D(st.rank[r.id] || ''), total_examinee: D(st.total), highest_marks: N(st.highest), average: N(st.avg), institute: I.short || I.name || '' };
    const get = k => { k = SMS_ALIAS[k] || k; return k in v ? v[k] : null; };
    let s = tpl.replace(/#([a-z_]+)/gi, (m, k) => { const x = get(k.toLowerCase()); return x == null ? m : x; }).replace(/\{(\w+)\}/g, (m, k) => { const x = get(k); return x == null ? m : x; })
      .split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    // wrong answers: only when switched on and there are some; otherwise that whole line goes
    const W = S.smsWrong === false ? [] : wrongList(exam, r, en);
    if (!W.length) return s.split('\n').filter(l => !l.includes('\u0000W')).join('\n');
    let n = W.length, out = s.replace('\u0000W', W.join(','));
    // keep it to one SMS if asked: drop the last ones and say how many more ("+4")
    if (S.smsFit !== false) { const one = smsParts(s.replace('\u0000W', '')).uni ? 70 : 160;
      while (n > 1 && [...out].length > one) { n--; out = s.replace('\u0000W', W.slice(0, n).join(',') + '+' + (en ? W.length - n : bn(W.length - n))); } }
    return out;
  }
  const smsTpl = bulk => bulk ? (S.smsAll || SMS_ALL) : (S.smsScan || SMS_SCAN);
  // how many SMS a message costs: Bengali (Unicode) 70 / 67 per part, English 160 / 153
  function smsParts(t) { const uni = /[^\x00-\x7F]/.test(t), n = [...t].length, one = uni ? 70 : 160, per = uni ? 67 : 153; return { n, parts: n <= one ? 1 : Math.ceil(n / per), uni }; }
  const smsWho = () => Object.assign({ phone: true, father: true, mother: false }, S.smsWho || {});
  const WHO = [['phone', 'শিক্ষার্থী'], ['father', 'বাবা'], ['mother', 'মা']];
  const WHO_OF = { phone: 'শিক্ষার্থীর', father: 'বাবার', mother: 'মায়ের' };
  async function studentOf(exam, r) { if (r.studentId) { const s = await DB.get('students', r.studentId); if (s) return s; } return (await examStudents(exam)).find(s => normRoll(s.roll) === normRoll(r.roll)) || null; }
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const smsHref = (nums, body) => isIOS ? `sms:${nums.join(',')}&body=${encodeURIComponent(body)}` : `sms:${nums.join(',')}?body=${encodeURIComponent(body)}`;
  const waHref = (n, body) => `https://wa.me/${n.replace(/^0/, '880')}?text=${encodeURIComponent(body)}`;
  const defaultNums = (st, who) => [...new Set(WHO.filter(([k]) => who[k] && st && st[k]).map(([k]) => phoneOf(st[k])).filter(Boolean))];
  // SMS company (BulkSMSBD): the key and sender ID stay on this device only (kept out of backups)
  const BS = 'https://bulksmsbd.net/api/';
  const BS_ERR = { 1001: 'নম্বর ভুল', 1002: 'Sender ID ভুল', 1003: 'সব তথ্য দেওয়া হয়নি', 1005: 'সার্ভারে সমস্যা', 1006: 'Balance validity নেই', 1007: 'Balance শেষ, রিচার্জ করুন', 1011: 'API key ঠিক নেই', 1012: 'মাস্কিং SMS বাংলায় যায় না', 1013: 'Sender ID এর gateway নেই', 1014: 'Sender ID এর মেয়াদ নেই', 1015: 'Sender ID এর gateway নেই', 1016: 'IP whitelist এ নেই', 1017: 'IP whitelist এ নেই', 1018: 'অ্যাকাউন্ট বন্ধ', 1019: 'অ্যাকাউন্ট বন্ধ', 1020: 'অ্যাকাউন্ট পাওয়া যায়নি', 1021: 'অ্যাকাউন্ট পাওয়া যায়নি', 1031: 'অ্যাকাউন্ট যাচাই হয়নি', 1032: 'IP whitelist এ নেই' };
  const bsOn = () => !!(S.bsKey && S.bsSender);
  const bsErr = j => (j && (BS_ERR[j.response_code] || j.error_message)) || 'পাঠানো যায়নি';
  async function bsSend(nums, msg) {
    const q = new URLSearchParams({ api_key: S.bsKey, type: 'text', senderid: S.bsSender, number: nums.map(n => '88' + n).join(','), message: msg });
    const res = await fetch(BS + 'smsapi?' + q, { cache: 'no-store' }); let j = null; try { j = JSON.parse(await res.text()); } catch (e) {}
    if (!j || +j.response_code !== 202) throw new Error(bsErr(j)); return j;
  }
  async function bsBalance(key) { const res = await fetch(BS + 'getBalanceApi?' + new URLSearchParams({ api_key: key || S.bsKey }), { cache: 'no-store' }); const j = JSON.parse(await res.text());
    if (j.balance == null) throw new Error(bsErr(j)); return (Math.round(j.balance * 100) / 100).toFixed(2); }
  const markSent = async (r, nums, msg, how) => { r.smsAt = Date.now(); r.smsTo = nums.slice(); r.smsMsg = msg; if (how) r.smsVia = how; await DB.put('results', r); };
  // the send box: message (editable for this student), the numbers it goes to (add / remove), and send buttons
  async function smsBox(exam, r, box, stats, onSent, bulk) {
    const st = await studentOf(exam, r), who = smsWho();
    stats = stats || await examStats(exam);
    let msg = smsText(smsTpl(bulk), exam, r, stats);
    let nums = r.smsTo && r.smsTo.length ? r.smsTo.slice() : defaultNums(st, who);
    const label = n => { const w = st ? WHO.filter(([k]) => st[k] && phoneOf(st[k]) === n).map(x => x[1]) : []; return w.length ? w.join('/') : 'অন্য'; };
    const draw = () => {
      const p = smsParts(msg);
      box.innerHTML = `<div class="card" style="background:#f6f9ff"><b>SMS · রোল ${esc(r.roll)} ${esc(r.name || '')}</b>${r.smsAt ? ` <span class="pill ok">পাঠানো হয়েছে ${new Date(r.smsAt).toLocaleDateString('bn-BD')}</span>` : ''}
        <textarea class="sm_t" rows="6">${esc(msg)}</textarea><div class="mut">${bn(p.n)} অক্ষর · ${bn(p.parts)}টি SMS${p.uni ? ' (বাংলা: ৭০ অক্ষরে ১টি)' : ''}</div>
        <label>যে নম্বরে যাবে</label><div class="sm_n">${nums.length ? nums.map((n, i) => `<span class="pill" style="margin:2px">${esc(n)} <small>${label(n)}</small> <a href="#" data-x="${i}">✕</a></span>`).join('') : '<span class="mut">কোনো নম্বর নেই</span>'}</div>
        <div style="display:flex;gap:6px;margin-top:6px"><input class="sm_add" inputmode="tel" placeholder="নম্বর যোগ করুন 01XXXXXXXXX" style="flex:1"><button class="btn2 sm_plus">যোগ</button></div>
        ${bsOn() && nums.length ? `<div class="row" style="margin-top:8px"><button class="btnok sm_bs">📨 সরাসরি পাঠান (${bn(nums.length)}টি নম্বরে, SMS কোম্পানি দিয়ে)</button></div>` : ''}
        <div class="row" style="margin-top:8px">${nums.map(n => `<a class="btn" href="${smsHref([n], msg)}" data-sent="1">SMS ${esc(n.slice(-4))}</a><a class="btn btn2" href="${waHref(n, msg)}" target="_blank" rel="noopener" data-sent="1">WhatsApp ${esc(n.slice(-4))}</a>`).join('')}
        ${nums.length > 1 && !isIOS ? `<a class="btn btnok" href="${smsHref(nums, msg)}" data-sent="1">সব নম্বরে একসাথে SMS</a>` : ''}</div>
        <p class="mut">বোতাম চাপলে ফোনের SMS অ্যাপ/WhatsApp এ মেসেজ লেখা অবস্থায় খুলবে, সেখান থেকে পাঠান। খরচ আপনার সিমের প্যাকেজ অনুযায়ী।</p></div>`;
      box.querySelector('.sm_t').onchange = e => { msg = e.target.value.trim(); draw(); };
      box.querySelectorAll('[data-x]').forEach(a => a.onclick = ev => { ev.preventDefault(); nums.splice(+a.dataset.x, 1); r.smsTo = nums.slice(); DB.put('results', r); draw(); });
      const add = () => { const n = phoneOf(box.querySelector('.sm_add').value); if (!/^01\d{9}$/.test(n)) return toast('নম্বর ঠিক নেই (01 দিয়ে ১১ অঙ্ক)');
        if (!nums.includes(n)) nums.push(n); r.smsTo = nums.slice(); DB.put('results', r); draw(); };
      box.querySelector('.sm_plus').onclick = add; box.querySelector('.sm_add').onkeydown = e => { if (e.key === 'Enter') add(); };
      const bb = box.querySelector('.sm_bs'); if (bb) bb.onclick = async () => { bb.disabled = true; bb.textContent = 'পাঠানো হচ্ছে…';
        try { await bsSend(nums, msg); await markSent(r, nums, msg, 'bulksmsbd'); toast('পাঠানো হয়েছে'); onSent && onSent(r); draw(); }
        catch (e) { toast(e.message, 5000); bb.disabled = false; bb.textContent = 'আবার চেষ্টা করুন'; } };
      box.querySelectorAll('[data-sent]').forEach(a => a.addEventListener('click', async () => { r.smsAt = Date.now(); r.smsTo = nums.slice(); r.smsMsg = msg; await DB.put('results', r); onSent && onSent(r); setTimeout(draw, 500); }));
    };
    draw();
  }
  // send to the whole exam: every message ready at once (with merit and highest); a file for an SMS company's bulk upload, or one by one from the phone
  route(/^\/exam\/([^/]+)\/sms$/, async id => {
    const exam = await DB.get('exams', id); if (!exam) { location.hash = '#/'; return; }
    head('সবাইকে রেজাল্ট SMS', `#/exam/${id}/results`);
    const stats = await examStats(exam), rs = (await DB.by('results', 'exam', id)).sort((a, b) => (stats.rank[a.id] - stats.rank[b.id]) || ((+a.roll || 0) - (+b.roll || 0)));
    const who = smsWho();
    let onlyLeft = true;
    const draw = () => {
      const list = rs.filter(r => !onlyLeft || !r.smsAt), sent = rs.filter(r => r.smsAt).length;
      const sample = rs[0] ? smsText(smsTpl(true), exam, rs[0], stats) : '';
      main.innerHTML = `<div class="card"><div class="mut">${esc(examLine(exam))}</div><b>${bn(sent)} / ${bn(rs.length)} জনকে পাঠানো হয়েছে</b>
        <label>SMS-এ পরীক্ষার শিরোনাম (#exam_title)</label><div style="display:flex;gap:6px"><input id="m_title" value="${esc(exam.smsTitle || '')}" placeholder="${esc(exam.name)}" style="flex:1"><button class="btn2" id="m_tsave">সেভ</button></div>
        ${sample ? `<label>নমুনা (প্রথম জনের)</label><pre style="white-space:pre-wrap;background:#f6f9ff;border-radius:8px;padding:8px;margin:0;font:inherit">${esc(sample)}</pre>` : ''}
        <p class="mut">এই পাতার মেসেজে মেধাক্রম আর সর্বোচ্চ নম্বর থাকে। লেখা বদলাতে: <a href="#/settings">সেটিংস → রেজাল্ট SMS</a>।</p>
        ${bsOn() ? `<div class="row"><button class="big btnok" id="m_bs">📨 এক চাপে সবাইকে পাঠান (${bn(rs.filter(r => !r.smsAt).length)} জন বাকি)</button></div><div id="m_bsmsg" class="mut"></div>`
          : '<p class="probs">এক চাপে সবাইকে পাঠাতে <a href="#/settings">সেটিংস → SMS কোম্পানি</a> এ BulkSMSBD এর API key আর Sender ID বসান।</p>'}
        <div class="row"><button class="btn2" id="m_csv">সবার মেসেজ একসাথে (Excel/CSV)</button></div>
        <p class="mut">ফাইলে প্রতি লাইনে নম্বর আর সেই শিক্ষার্থীর মেসেজ থাকে, SMS কোম্পানির প্যানেলে "Dynamic / Excel SMS" এ আপলোড করা যায়। ফোন থেকে পাঠাতে চাইলে নিচে একজন একজন করে পাঠান; পাঠানোর পর পরের জনেরটা নিজে থেকে খুলবে।</p>
        <div class="chk"><input type="checkbox" id="m_left" ${onlyLeft ? 'checked' : ''}><span>শুধু যাদের পাঠানো হয়নি</span></div></div>
        ${list.map(r => `<div class="card" data-r="${r.id}" style="padding:10px"><div style="display:flex;align-items:center;gap:8px"><span class="grow"><b>${bn(stats.rank[r.id])}.</b> রোল ${esc(r.roll)} ${esc(r.name || '')} · ${num(r.score)}</span>${r.smsAt ? '<span class="pill ok">পাঠানো</span>' : ''}<button class="btn2" data-open="${r.id}">খুলুন</button></div><div class="sm_box"></div></div>`).join('') || '<div class="card empty">সবাইকে পাঠানো হয়ে গেছে</div>'}`;
      $('m_left').onchange = () => { onlyLeft = $('m_left').checked; draw(); };
      $('m_tsave').onclick = async () => { exam.smsTitle = $('m_title').value.trim(); await DB.put('exams', exam); toast('সেভ হয়েছে'); draw(); };
      $('m_csv').onclick = async () => {
        const q = s => '"' + String(s).replace(/"/g, '""') + '"', rows = [['number', 'message', 'roll', 'name'].join(',')];
        let n = 0, none = 0;
        for (const r of rs) { const st = await studentOf(exam, r), nums = r.smsTo && r.smsTo.length ? r.smsTo : defaultNums(st, who), m = smsText(smsTpl(true), exam, r, stats);
          if (!nums.length) none++; nums.forEach(x => { rows.push([q('88' + x), q(m), q(r.roll), q(r.name || '')].join(',')); n++; }); }
        download(new Blob(['﻿' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }), omrName(exam) + '_SMS.csv');
        toast(`${bn(n)}টি মেসেজ ফাইলে রাখা হয়েছে${none ? `; ${bn(none)} জনের কোনো নম্বর নেই` : ''}`, 4500);
      };
      if ($('m_bs')) $('m_bs').onclick = async () => {
        const todo = rs.filter(r => !r.smsAt), jobs = [];
        for (const r of todo) { const st = await studentOf(exam, r), nums = r.smsTo && r.smsTo.length ? r.smsTo : defaultNums(st, who); if (nums.length) jobs.push([r, nums, smsText(smsTpl(true), exam, r, stats)]); }
        if (!jobs.length) return toast('পাঠানোর মতো কেউ নেই (নম্বর নেই বা সবাইকে পাঠানো হয়ে গেছে)', 4000);
        const nSms = jobs.reduce((a, [, n, m]) => a + n.length * smsParts(m).parts, 0), noNum = todo.length - jobs.length;
        if (!confirm(`${jobs.length} জন শিক্ষার্থীর ${jobs.reduce((a, j) => a + j[1].length, 0)}টি নম্বরে মোট প্রায় ${nSms}টি SMS যাবে, খরচ SMS কোম্পানির ব্যালেন্স থেকে কাটবে।${noNum ? `\n${noNum} জনের কোনো নম্বর নেই, তাদের বাদ যাবে।` : ''}\nপাঠাবেন?`)) return;
        const b = $('m_bs'), m = $('m_bsmsg'); b.disabled = true; let ok = 0, bad = [];
        for (const [r, nums, msg] of jobs) {
          m.textContent = `পাঠানো হচ্ছে ${bn(ok + bad.length + 1)}/${bn(jobs.length)}: রোল ${r.roll}`;
          try { await bsSend(nums, msg); await markSent(r, nums, msg, 'bulksmsbd'); ok++; }
          catch (e) { bad.push(`রোল ${r.roll}: ${e.message}`); if (/Balance|API key|Sender ID|অ্যাকাউন্ট|IP/.test(e.message) && !/নম্বর/.test(e.message)) break; }
        }
        toast(`${bn(ok)} জনকে পাঠানো হয়েছে${bad.length ? `, ${bn(bad.length)} জনের যায়নি` : ''}`, 5000);
        draw(); if (bad.length) $('m_bsmsg').innerHTML = '<div class="probs">' + bad.map(esc).join('<br>') + '</div>';
      };
      const open = id2 => { const c = main.querySelector(`[data-r="${id2}"]`); if (!c) return; main.querySelectorAll('.sm_box').forEach(b => b.innerHTML = '');
        smsBox(exam, rs.find(x => x.id === id2), c.querySelector('.sm_box'), stats, () => {
          // after a send, move on to the next one still waiting
          setTimeout(() => { const i = list.findIndex(x => x.id === id2), nx = list.slice(i + 1).find(x => !x.smsAt); if (nx) open(nx.id); }, 1500);
        }, true); c.scrollIntoView({ block: 'start' }); };
      main.querySelectorAll('[data-open]').forEach(b => b.onclick = () => open(b.dataset.open));
      if (list.length) open(list[0].id);
    };
    draw();
  });

  // ---------- batches & students ----------
  route(/^\/batches$/, async () => {
    head('ব্যাচ ও শিক্ষার্থী');
    const [bs, st] = await Promise.all([DB.all('batches'), DB.all('students')]);
    const IC = Object.keys(instClasses());
    main.innerHTML = `<div class="card"><h3>নতুন ব্যাচ</h3><div class="row"><select id="b_cls" style="flex:0 1 170px">${IC.map(k => `<option value="${k}">${esc(clsName(k))}</option>`).join('')}<option value="">শ্রেণি ছাড়া</option></select><input id="b_name" placeholder="ব্যাচের নাম, যেমন: সকাল ৮টা"><button id="b_add" style="flex:0 0 auto">যোগ করুন</button></div></div>
      ${(IC.concat([''])).map(k => { const list = bs.filter(b => (b.cls || '') === k); if (!list.length) return '';
        return `<div class="card list"><h3>${k ? esc(clsName(k)) : 'শ্রেণি ছাড়া'}</h3>${list.map(b => `<div class="item" data-id="${b.id}"><div class="grow"><b>${esc(b.name)}</b></div><span class="pill">${bn(st.filter(s => s.batchId === b.id).length)} জন</span></div>`).join('')}</div>`; }).join('')
      || '<div class="card empty">কোনো ব্যাচ নেই। শ্রেণি বেছে ব্যাচের নাম দিয়ে যোগ করুন, তারপর ব্যাচে ঢুকে শিক্ষার্থী যোগ বা Excel থেকে ইমপোর্ট করুন।</div>'}
      ${bs.filter(b => b.cls && !IC.includes(b.cls)).length ? `<div class="card list"><h3>অন্যান্য</h3>${bs.filter(b => b.cls && !IC.includes(b.cls)).map(b => `<div class="item" data-id="${b.id}"><div class="grow"><b>${esc(b.name)}</b> <span class="mut">${esc(clsName(b.cls))}</span></div></div>`).join('')}</div>` : ''}`;
    $('b_add').onclick = async () => { const n = $('b_name').value.trim(); if (!n) return toast('ব্যাচের নাম দিন'); const id = DB.uid(); await DB.put('batches', { id, name: n, cls: $('b_cls').value }); location.hash = '#/batch/' + id; };
    main.querySelectorAll('.item').forEach(el => el.onclick = () => location.hash = '#/batch/' + el.dataset.id);
  });

  // student import: column names people are likely to use, in Bengali or English
  const COLS = [['roll', 'রোল *', /রোল|roll/i], ['name', 'নাম *', null], ['school', 'স্কুল / কলেজ', /স্কুল|কলেজ|school|college|institut|প্রতিষ্ঠান/i],
    ['father', 'বাবার মোবাইল', /বাবা|পিতা|father/i], ['mother', 'মায়ের মোবাইল', /মায়ের|মাতা|মা\b|mother/i], ['phone', 'শিক্ষার্থীর মোবাইল', /মোবাইল|ফোন|phone|mobile|contact|নম্বর|number/i], ['name', '', /নাম|name/i]];
  const TEMPLATE_HEAD = ['রোল *', 'নাম *', 'স্কুল / কলেজ', 'শিক্ষার্থীর মোবাইল', 'বাবার মোবাইল', 'মায়ের মোবাইল'];
  const TEMPLATE_KEYS = ['roll', 'name', 'school', 'phone', 'father', 'mother'];
  function loadXLSX() {
    if (window.XLSX) return Promise.resolve(window.XLSX);
    return new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
      sc.onload = () => ok(window.XLSX); sc.onerror = () => no(new Error('Excel পড়ার অংশটা লোড হয়নি। ইন্টারনেট চালু করে আবার চেষ্টা করুন, অথবা CSV ফাইল দিন।')); document.head.appendChild(sc); });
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
      const help = X.utils.aoa_to_sheet([['কীভাবে পূরণ করবেন'], ['১. প্রথম লাইনের কলামের নাম বদলাবে না।'], ['২. রোল আর নাম দিতেই হবে। বাকি কলাম ঐচ্ছিক, খালি রাখা যাবে।'],
        ['৩. রোল শুধু সংখ্যা (যেমন 101)। একই ব্যাচে একই রোল দুবার দিলে শেষেরটা থাকবে।'], ['৪. উদাহরণের দুই লাইন মুছে নিজের শিক্ষার্থীদের তথ্য বসান।'], ['৫. সেভ করে অ্যাপে ব্যাচের পাতায় "Excel থেকে ইমপোর্ট" চাপুন।']]);
      help['!cols'] = [{ wch: 70 }];
      const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'শিক্ষার্থী'); X.utils.book_append_sheet(wb, help, 'নিয়ম');
      X.writeFile(wb, 'শিক্ষার্থী-ইমপোর্ট-টেমপ্লেট.xlsx');
    } catch (e) {
      const csv = '\ufeff' + [TEMPLATE_HEAD].concat(sample).map(r => r.map(v => `"${v}"`).join(',')).join('\r\n');
      download(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'শিক্ষার্থী-ইমপোর্ট-টেমপ্লেট.csv'); toast('Excel অংশ লোড হয়নি, তাই CSV টেমপ্লেট দেওয়া হলো', 4000);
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
    main.innerHTML = `<div class="card"><h3>Excel থেকে শিক্ষার্থী ইমপোর্ট</h3><p class="mut">প্রথমে টেমপ্লেট নামান, সেখানে শিক্ষার্থীদের তথ্য বসিয়ে সেভ করুন, তারপর ইমপোর্ট চাপুন। রোল আর নাম দিতেই হবে; স্কুল/কলেজ, শিক্ষার্থীর মোবাইল, বাবার মোবাইল, মায়ের মোবাইল ঐচ্ছিক। .xlsx, .xls আর .csv চলবে।</p>
      <div class="row"><button class="btn2" id="x_tpl">⬇️ টেমপ্লেট ডাউনলোড</button><button id="x_imp">📥 Excel থেকে ইমপোর্ট</button></div><div id="x_prev"></div></div>
      <div class="card" id="s_card"><h3 id="s_h">একজন শিক্ষার্থী যোগ করুন</h3><div class="row"><input id="s_roll" placeholder="রোল *" inputmode="numeric" style="flex:0 1 110px"><input id="s_name" placeholder="নাম *"></div>
      <div class="row"><input id="s_school" placeholder="স্কুল / কলেজ"><input id="s_phone" placeholder="শিক্ষার্থীর মোবাইল" inputmode="tel"></div>
      <div class="row"><input id="s_father" placeholder="বাবার মোবাইল" inputmode="tel"><input id="s_mother" placeholder="মায়ের মোবাইল" inputmode="tel"><button id="s_add" style="flex:0 0 auto">যোগ</button></div><button class="btn2 hide" id="s_cancel" style="margin-top:8px">বাতিল</button></div>
      <div class="card"><h3>শিক্ষার্থী (${bn(list.length)})</h3>${list.length ? `<div class="scroll"><table><tr><th>রোল</th><th>নাম</th><th>স্কুল/কলেজ</th><th>শিক্ষার্থী</th><th>বাবা</th><th>মা</th><th></th></tr>${list.map(s => `<tr><td>${esc(s.roll)}</td><td>${esc(s.name)}</td><td>${esc(s.school || '')}</td><td>${esc(s.phone || '')}</td><td>${esc(s.father || '')}</td><td>${esc(s.mother || '')}</td><td style="white-space:nowrap"><button class="btn2" data-edit="${s.id}" title="তথ্য বদলান" style="padding:4px 9px">✏️</button> <button class="btnr" data-del="${s.id}" title="মুছুন" style="padding:4px 9px">✕</button></td></tr>`).join('')}</table></div>` : '<div class="empty">এখনো কোনো শিক্ষার্থী নেই।</div>'}</div>
      <div class="card"><h3>ব্যাচ</h3><div class="row"><select id="b_cls2" style="flex:0 1 170px">${IC.map(k => `<option value="${k}" ${k === b.cls ? 'selected' : ''}>${esc(clsName(k))}</option>`).join('')}<option value="" ${b.cls ? '' : 'selected'}>শ্রেণি ছাড়া</option></select><input id="b_rename" value="${esc(b.name)}"><button class="btn2" id="b_ren" style="flex:0 0 auto">সেভ</button></div>
      <button class="btnr" id="b_del" style="margin-top:8px">ব্যাচ মুছে ফেলুন</button></div>`;
    const exists = r => list.find(s => normRoll(s.roll) === normRoll(r));
    $('x_tpl').onclick = downloadTemplate;
    $('x_imp').onclick = () => { const i = $('anyfile'); i.accept = '.xlsx,.xls,.csv,.ods,text/csv'; i.onchange = async () => { const f = i.files[0]; i.value = ''; if (!f) return;
      $('x_prev').innerHTML = '<p class="mut">ফাইল পড়া হচ্ছে…</p>';
      let got; try { got = await readStudentFile(f); } catch (e) { $('x_prev').innerHTML = `<div class="probs bad">${esc(e.message)}</div>`; return; }
      const seen = new Map(); got.list.forEach(s => seen.set(normRoll(s.roll), s)); const uniq = [...seen.values()], dup = got.list.length - uniq.length;
      const upd = uniq.filter(s => exists(s.roll)).length;
      $('x_prev').innerHTML = `<div class="probs ${uniq.length ? '' : 'bad'}" style="margin-top:10px"><b>${esc(f.name)}</b>: ${bn(uniq.length)} জন শিক্ষার্থী পাওয়া গেছে${upd ? ` (এর মধ্যে ${bn(upd)} জন আগে থেকেই আছে, তাদের তথ্য বদলে যাবে)` : ''}।${dup ? ` একই রোল ${bn(dup)} বার দুবার এসেছে, শেষেরটা রাখা হবে।` : ''}${got.header ? '' : ' প্রথম লাইনে কলামের নাম পাওয়া যায়নি, তাই টেমপ্লেটের ক্রম ধরে পড়া হয়েছে।'}
        ${got.bad.length ? `<br>বাদ যাবে ${bn(got.bad.length)}টি লাইন: ${got.bad.slice(0, 8).map(esc).join('; ')}${got.bad.length > 8 ? '…' : ''}` : ''}</div>
        ${uniq.length ? `<div class="scroll" style="max-height:220px"><table><tr><th>রোল</th><th>নাম</th><th>স্কুল/কলেজ</th><th>শিক্ষার্থী</th><th>বাবা</th><th>মা</th></tr>${uniq.slice(0, 50).map(s => `<tr><td>${esc(s.roll)}</td><td>${esc(s.name)}</td><td>${esc(s.school)}</td><td>${esc(s.phone)}</td><td>${esc(s.father)}</td><td>${esc(s.mother)}</td></tr>`).join('')}</table></div>${uniq.length > 50 ? `<p class="mut">আরও ${bn(uniq.length - 50)} জন…</p>` : ''}
        <button class="big btnok" id="x_go">${bn(uniq.length)} জন শিক্ষার্থী যোগ করুন</button>` : ''}`;
      if (uniq.length) $('x_go').onclick = async () => {
        await DB.putMany('students', uniq.map(s => { const ex = exists(s.roll); return Object.assign({ id: ex ? ex.id : DB.uid(), batchId: id }, s); }));
        toast(`${bn(uniq.length)} জন শিক্ষার্থী যোগ হয়েছে`); go(); };
    }; i.click(); };
    // edit: the same form, filled with the student's details
    let editing = null;
    const F = ['roll', 'name', 'school', 'phone', 'father', 'mother'];
    const setEdit = st => { editing = st;
      F.forEach(k => $('s_' + k).value = st ? (st[k] || '') : '');
      $('s_h').textContent = st ? `শিক্ষার্থীর তথ্য বদলান (রোল ${st.roll})` : 'একজন শিক্ষার্থী যোগ করুন';
      $('s_add').textContent = st ? 'সেভ' : 'যোগ'; $('s_cancel').classList.toggle('hide', !st);
      if (st) { $('s_card').scrollIntoView({ behavior: 'smooth', block: 'center' }); $('s_name').focus(); } };
    main.querySelectorAll('[data-edit]').forEach(x => x.onclick = () => setEdit(list.find(s => s.id === x.dataset.edit)));
    $('s_cancel').onclick = () => setEdit(null);
    $('s_add').onclick = async () => {
      const roll = toEn($('s_roll').value).trim(), name = $('s_name').value.trim(); if (!roll || !name) return toast('রোল আর নাম দুটোই দিন');
      if (!/^\d+$/.test(roll)) return toast('রোল শুধু সংখ্যা হবে');
      const ex = exists(roll);
      const rec = { batchId: id, roll, name, school: $('s_school').value.trim(), phone: phoneOf($('s_phone').value), father: phoneOf($('s_father').value), mother: phoneOf($('s_mother').value) };
      if (editing) {
        if (ex && ex.id !== editing.id) return toast(`রোল ${roll} আরেকজন শিক্ষার্থীর (${ex.name}), অন্য রোল দিন`, 3500);
        const old = editing.roll;
        await DB.put('students', Object.assign({}, editing, rec));
        // keep this student's scanned results in step: new name, and the new roll if it changed
        let moved = 0; const rc = normRoll(old) !== normRoll(roll);
        for (const exm of await DB.all('exams')) {
          if (exm.batchId ? exm.batchId !== id : (exm.cls && b.cls && exm.cls !== b.cls)) continue;
          const rs = await DB.by('results', 'exam', exm.id), clash = rc && rs.some(r => normRoll(r.roll) === normRoll(roll));
          for (const r of rs.filter(r => r.studentId === editing.id || normRoll(r.roll) === normRoll(old))) {
            const nr = rc && !clash ? roll : r.roll; if (r.name === name && r.roll === nr) continue;
            if (nr !== r.roll) moved++; r.name = name; r.roll = nr; r.studentId = editing.id; await DB.put('results', r);
          }
        }
        toast(moved ? `সেভ হয়েছে। ${bn(moved)}টি খাতার রোলও বদলানো হলো` : 'সেভ হয়েছে', 3000);
        return go();
      }
      await DB.put('students', Object.assign({ id: ex ? ex.id : DB.uid() }, rec)); go();
    };
    main.querySelectorAll('[data-del]').forEach(x => x.onclick = async () => { await DB.del('students', x.dataset.del); go(); });
    $('b_ren').onclick = async () => { b.name = $('b_rename').value.trim() || b.name; b.cls = $('b_cls2').value; await DB.put('batches', b); toast('সেভ হয়েছে'); go(); };
    $('b_del').onclick = async () => { if (!confirm(`"${b.name}" ব্যাচ আর এর ${list.length} জন শিক্ষার্থী মুছে যাবে। নিশ্চিত?`)) return;
      for (const s of list) await DB.del('students', s.id); await DB.del('batches', id); location.hash = '#/batches'; };
  });

  // ---------- institution registration ----------
  const DISTRICTS = 'বাগেরহাট বান্দরবান বরগুনা বরিশাল ভোলা বগুড়া ব্রাহ্মণবাড়িয়া চাঁদপুর চাঁপাইনবাবগঞ্জ চট্টগ্রাম চুয়াডাঙ্গা কুমিল্লা কক্সবাজার ঢাকা দিনাজপুর ফরিদপুর ফেনী গাইবান্ধা গাজীপুর গোপালগঞ্জ হবিগঞ্জ জামালপুর যশোর ঝালকাঠি ঝিনাইদহ জয়পুরহাট খাগড়াছড়ি খুলনা কিশোরগঞ্জ কুড়িগ্রাম কুষ্টিয়া লক্ষ্মীপুর লালমনিরহাট মাদারীপুর মাগুরা মানিকগঞ্জ মেহেরপুর মৌলভীবাজার মুন্সিগঞ্জ ময়মনসিংহ নওগাঁ নড়াইল নারায়ণগঞ্জ নরসিংদী নাটোর নেত্রকোণা নীলফামারী নোয়াখালী পাবনা পঞ্চগড় পটুয়াখালী পিরোজপুর রাজবাড়ী রাজশাহী রাঙ্গামাটি রংপুর সাতক্ষীরা শরীয়তপুর শেরপুর সিরাজগঞ্জ সুনামগঞ্জ সিলেট টাঙ্গাইল ঠাকুরগাঁও'.split(' ').sort((a, b) => a.localeCompare(b, 'bn'));
  route(/^\/register$/, async () => {
    const first = !S.inst, I = Object.assign({ name: '', type: 'কোচিং সেন্টার', head: '', mobile: '', email: '', address: '', district: '', est: '', classes: {}, custom: {} }, S.inst || {});
    head(first ? 'প্রতিষ্ঠান নিবন্ধন' : 'প্রতিষ্ঠানের তথ্য', first ? '' : '#/settings');
    const cls = JSON.parse(JSON.stringify(I.classes || {}));
    const custom = JSON.parse(JSON.stringify(I.custom || {}));
    let logo = (S.inst || {}).logo || '';
    main.innerHTML = `${first && SYNC.configured() ? `<div class="card" style="background:#eef6ff"><b>আগে থেকে অ্যাকাউন্ট আছে, বা কেউ আপনাকে যুক্ত করেছে?</b><div class="mut">লগইন করলে আপনার প্রতিষ্ঠানের সব ডেটা এই ডিভাইসে চলে আসবে, নতুন করে নিবন্ধন লাগবে না।</div><button class="btn" id="i_login" style="margin-top:8px">🔐 Google দিয়ে লগইন করুন</button></div>` : ''}${first ? '<div class="card"><b>স্বাগতম!</b><div class="mut">শুরুতে আপনার প্রতিষ্ঠানের তথ্য দিন আর কোন কোন শ্রেণি ও বিষয় পড়ান সেটা বেছে নিন। পরীক্ষা বানানোর সময় এখান থেকেই শ্রেণি আর বিষয় আসবে। পরে সেটিংস থেকে বদলানো যাবে।</div></div>' : ''}
      <div class="card"><h3>প্রতিষ্ঠানের তথ্য</h3>
      <label>প্রতিষ্ঠানের নাম *</label><input id="i_name" value="${esc(I.name)}" placeholder="যেমন: আনন্দ কোচিং সেন্টার">
      <div class="row"><div><label>ধরন</label><select id="i_type">${['কোচিং সেন্টার', 'স্কুল', 'কলেজ', 'মাদ্রাসা', 'প্রাইভেট শিক্ষক', 'অন্যান্য'].map(t => `<option ${t === I.type ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div><label>প্রতিষ্ঠার সাল</label><select id="i_est"><option value="">বেছে নিন</option>${Array.from({ length: 2050 - 1900 + 1 }, (_, i) => 2050 - i).map(y => `<option value="${y}" ${String(I.est) === String(y) ? 'selected' : ''}>${bn(y)}</option>`).join('')}</select></div></div>
      <div class="row"><div><label>পরিচালক / প্রধান শিক্ষকের নাম</label><input id="i_head" value="${esc(I.head)}"></div><div><label>মোবাইল *</label><input id="i_mobile" inputmode="tel" value="${esc(I.mobile)}"></div></div>
      <div class="row"><div><label>ইমেইল</label><input id="i_email" type="email" value="${esc(I.email)}"></div><div><label>জেলা</label><select id="i_district"><option value="">বেছে নিন</option>${DISTRICTS.concat(I.district && !DISTRICTS.includes(I.district) ? [I.district] : []).map(d => `<option ${d === I.district ? 'selected' : ''}>${d}</option>`).join('')}</select></div></div>
      <label>ঠিকানা</label><input id="i_address" value="${esc(I.address)}">
      <label>লোগো (ঐচ্ছিক)</label><div class="row" style="align-items:center"><div id="i_logoprev" style="flex:0 0 auto"></div><button class="btn2" id="i_logo" style="flex:0 0 auto">লোগো আপলোড করুন</button><button class="btnr" id="i_nologo" style="flex:0 0 auto">লোগো সরান</button></div>
      <p class="mut">এখানের নাম, ঠিকানা, জেলা, মোবাইল আর লোগো OMR শিটের উপরে নিজে থেকে বসবে।</p></div>
      <div class="card"><h3>কোন শ্রেণি পড়ান?</h3><p class="mut">শ্রেণিতে টিক দিলে নিচে সেই শ্রেণির বিষয়গুলো আসবে। যে বিষয়গুলো পড়ান সেগুলো বেছে নিন, তালিকায় না থাকলে নিজে যোগ করুন।</p>
      <div class="row" id="i_cls" style="flex-wrap:wrap"></div></div><div id="i_subj"></div>
      <button class="big" id="i_save">${first ? 'নিবন্ধন সম্পন্ন করুন' : 'সেভ করুন'}</button>`;
    if ($('i_login')) $('i_login').onclick = () => cloudLogin();
    const drawLogo = () => { $('i_logoprev').innerHTML = logo ? `<img src="${logo}" style="width:48px;height:48px;object-fit:contain;border-radius:50%">` : ''; $('i_nologo').style.display = logo ? '' : 'none'; };
    const draw = () => {
      $('i_cls').innerHTML = CLASSES.map(([k, n]) => `<label class="chk" style="flex:0 0 auto;color:inherit;font-size:15px;border:1px solid #ccd;border-radius:10px;padding:6px 10px;margin:0"><input type="checkbox" data-c="${k}" ${cls[k] ? 'checked' : ''}> ${n}</label>`).join('');
      $('i_subj').innerHTML = CLASSES.filter(([k]) => cls[k]).map(([k, n]) => {
        const all = [...new Set(SUBJ[k].concat(custom[k] || [], cls[k]))];
        return `<div class="card"><h3>${n}: বিষয় (${bn(cls[k].length)}টি বাছা)</h3><div class="row" style="flex-wrap:wrap">${all.map(sb => `<label class="chk" style="flex:0 0 auto;color:inherit;font-size:14px;margin:0 6px 4px 0"><input type="checkbox" data-k="${k}" data-s="${esc(sb)}" ${cls[k].includes(sb) ? 'checked' : ''}> ${esc(sb)}</label>`).join('')}</div>
          <div class="row" style="margin-top:6px"><input id="i_new_${k}" placeholder="অন্য বিষয়ের নাম"><button class="btn2" data-add="${k}" style="flex:0 0 auto">যোগ করুন</button><button class="btn2" data-allk="${k}" style="flex:0 0 auto">সব</button></div></div>`;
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
    $('i_nologo').onclick = () => { logo = ''; drawLogo(); };
    $('i_logo').onclick = () => { const i = $('anyfile'); i.accept = 'image/*'; i.onchange = async () => { const f = i.files[0]; i.value = ''; if (!f) return;
      const img = await loadImg(f), c = document.createElement('canvas'), k = Math.min(1, 300 / Math.max(img.width, img.height)); c.width = img.width * k; c.height = img.height * k;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); logo = c.toDataURL('image/png'); drawLogo(); }; i.click(); };
    $('i_save').onclick = async () => {
      const v = k => $('i_' + k).value.trim();
      const n = { name: v('name'), type: $('i_type').value, est: v('est'), logo, short: (S.inst || {}).short || '', head: v('head'), mobile: toEn(v('mobile')), email: v('email'), district: v('district'), address: v('address'), classes: cls, custom };
      if (!n.name) return toast('প্রতিষ্ঠানের নাম দিন');
      if (!/^\+?\d[\d -]{5,}$/.test(n.mobile)) return toast('সঠিক মোবাইল নম্বর দিন');
      if (!Object.keys(cls).length) return toast('অন্তত একটা শ্রেণি বেছে নিন');
      const empty = Object.keys(cls).filter(k => !cls[k].length); if (empty.length) return toast(`${empty.map(clsName).join(', ')}: অন্তত একটা বিষয় বেছে নিন`, 4000);
      const old = S.inst;
      S.inst = n; n.created = (old && old.created) || Date.now();
      await DB.setKV('settings', S); toast('সেভ হয়েছে'); SYNC.rename(n.name).catch(() => {});
      location.hash = first ? '#/' : '#/settings';
    };
  });

  // ---------- settings ----------
  // ---------- online account: same data on every device, people added by the owner ----------
  const ROLE = { owner: 'মালিক', editor: 'সব কাজ করতে পারবে', viewer: 'শুধু দেখতে পারবে' };
  async function cloudLogin() {
    if (!SYNC.configured()) return toast('অনলাইন অ্যাকাউন্ট এখনো চালু হয়নি', 4000);
    if (!navigator.onLine) return toast('ইন্টারনেট সংযোগ নেই');
    try { await SYNC.signIn(); } catch (e) { toast('লগইন হয়নি: ' + (e.code || e.message), 5000); }
  }
  function cloudCard(box) {
    if (!box) return;
    const C = SYNC.state;
    if (!SYNC.configured()) { box.innerHTML = ''; return; }
    if (!C.user) {
      box.innerHTML = `<div class="card" style="background:#eef6ff"><h3>☁️ অনলাইন অ্যাকাউন্ট</h3><p class="mut">লগইন করলে আপনার সব পরীক্ষা, শিক্ষার্থী আর রেজাল্ট অনলাইনে থাকবে। ফোন, ল্যাপটপ যেখানেই লগইন করবেন একই ডেটা পাবেন, একটায় বদলালে অন্যটায় নিজে থেকে চলে আসবে। শিক্ষক বা সহকারীদেরও যুক্ত করতে পারবেন। ইন্টারনেট না থাকলেও অ্যাপ চলবে, পরে সংযোগ পেলে মিলিয়ে নেবে।</p>
        <button class="btn" id="c_login">🔐 Google দিয়ে লগইন করুন</button></div>`;
      $('c_login').onclick = cloudLogin; return;
    }
    const o = C.org || {}, owner = C.role === 'owner', mem = Object.entries(o.members || {}), inv = o.invites || [];
    const stat = C.status === 'ok' ? `✅ সব মিলানো আছে${C.last ? ' · ' + new Date(C.last).toLocaleTimeString('bn-BD', { hour: 'numeric', minute: '2-digit' }) : ''}` : C.status === 'connecting' ? '⏳ মিলানো হচ্ছে…' : C.status === 'error' ? '⚠️ সমস্যা: ' + esc(C.err) : '';
    box.innerHTML = `<div class="card" style="background:#eef6ff"><h3>☁️ অনলাইন অ্যাকাউন্ট</h3>
      <div><b>${esc(C.user.email)}</b> <span class="pill">${ROLE[C.role] || ''}</span></div>
      <div class="mut">${esc(o.name || '')} · ${navigator.onLine ? stat : 'ইন্টারনেট নেই, সংযোগ পেলে মিলিয়ে নেবে'}</div>
      <p class="mut" style="margin:6px 0">স্ক্যান করা খাতার ছবি শুধু যে ডিভাইসে স্ক্যান হয়েছে সেখানেই থাকে। SMS আর AI এর key প্রতিটি ডিভাইসে আলাদা করে বসাতে হয়।</p>
      ${owner ? `<h3 style="margin-top:12px">যুক্ত মানুষ</h3><p class="mut">যাকে যুক্ত করবেন তার Gmail দিন। সে এই অ্যাপে সেই Gmail দিয়ে লগইন করলেই আপনার প্রতিষ্ঠানের সব কাজ দেখতে পাবে।</p>
        ${mem.filter(([u]) => u !== C.user.uid).map(([u, m]) => `<div class="item" style="padding:6px 0"><span class="grow">${esc(m.name || m.email)}<div class="mut">${esc(m.email)}</div></span><select data-role="${u}" style="width:auto">${['editor', 'viewer'].map(r => `<option value="${r}" ${m.role === r ? 'selected' : ''}>${ROLE[r]}</option>`).join('')}</select><button class="btnr" data-rm="${u}" style="flex:0 0 auto">বাদ</button></div>`).join('')}
        ${inv.map(e => `<div class="item" style="padding:6px 0"><span class="grow">${esc(e)}<div class="mut">এখনো লগইন করেননি · ${ROLE[(o.inviteRoles || {})[e]] || ''}</div></span><button class="btnr" data-rm="${esc(e)}" style="flex:0 0 auto">বাদ</button></div>`).join('')}
        ${!mem.filter(([u]) => u !== C.user.uid).length && !inv.length ? '<p class="mut">এখনো কাউকে যুক্ত করা হয়নি।</p>' : ''}
        <div class="row"><div><label>Gmail</label><input id="c_email" type="email" autocomplete="off" placeholder="teacher@gmail.com"></div><div><label>অনুমতি</label><select id="c_role"><option value="viewer">${ROLE.viewer}</option><option value="editor">${ROLE.editor}</option></select></div></div>
        <button class="btn2" id="c_add" style="margin-top:8px">যুক্ত করুন</button>` : `<p class="mut">আপনি এই প্রতিষ্ঠানের সাথে যুক্ত আছেন।${C.role === 'viewer' ? ' আপনি শুধু দেখতে পারবেন, কিছু বদলাতে পারবেন না।' : ''}</p>`}
      <div class="row" style="margin-top:10px"><button class="btn2" id="c_out">লগআউট</button></div></div>`;
    $('c_out').onclick = async () => { if (!confirm('লগআউট করবেন? এই ডিভাইসে ডেটা থেকে যাবে, কিন্তু আর অনলাইনের সাথে মিলবে না।')) return; await SYNC.signOut(); toast('লগআউট হয়েছে'); };
    if (!owner) return;
    $('c_add').onclick = async () => { try { await SYNC.invite($('c_email').value, $('c_role').value); toast('যুক্ত করা হয়েছে। এখন সে এই Gmail দিয়ে লগইন করলেই হবে।', 4500); } catch (e) { toast(e.message, 4000); } };
    box.querySelectorAll('[data-role]').forEach(x => x.onchange = () => SYNC.setRole(x.dataset.role, x.value).then(() => toast('অনুমতি বদলানো হয়েছে')).catch(e => toast(e.message, 4000)));
    box.querySelectorAll('[data-rm]').forEach(x => x.onclick = async () => { if (!confirm('বাদ দেবেন? সে আর আপনার প্রতিষ্ঠানের ডেটা দেখতে পারবে না।')) return; try { await SYNC.remove(x.dataset.rm); toast('বাদ দেওয়া হয়েছে'); } catch (e) { toast(e.message, 4000); } });
  }
  // header cloud mark
  function syncDot() {
    let d = $('syncdot'); if (!d) { d = document.createElement('a'); d.id = 'syncdot'; d.href = '#/settings'; d.style.cssText = 'margin-left:auto;font-size:16px;text-decoration:none;color:#fff;opacity:.9'; document.querySelector('header').appendChild(d); }
    const C = SYNC.state; d.textContent = !C.user ? '' : !navigator.onLine ? '☁️✕' : C.status === 'ok' ? '☁️' : C.status === 'error' ? '☁️⚠' : '☁️…';
    d.title = C.user ? C.user.email : '';
  }
  // something changed on another device: refresh the screen, unless the teacher is in the middle of something
  let pendingRefresh = false;
  const busy = () => { const a = document.activeElement; return (a && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) || document.querySelector('video') || /\/scan$|\/edit$|exam-new|\/register|\/design|\/qset|\/sms$/.test(location.hash); };
  const refresh = () => { clearTimeout(refresh.t); refresh.t = setTimeout(() => { if (busy()) { pendingRefresh = true; return; } pendingRefresh = false; go(); }, 400); };
  window.addEventListener('hashchange', () => { pendingRefresh = false; });
  document.addEventListener('focusout', () => { if (pendingRefresh) refresh(); });
  window.addEventListener('omr-readonly', () => toast('আপনার শুধু দেখার অনুমতি আছে, কিছু বদলানো যাবে না', 4000));
  window.addEventListener('online', syncDot); window.addEventListener('offline', syncDot);
  async function startSync() {
    SYNC.on(async (what) => {
      syncDot();
      if (/^(loaded|changed):kv/.test(what)) {
        const had = !!S.inst; S = Object.assign({}, DEF, await DB.getKV('settings', {}));
        if (!had && S.inst) { location.hash = '#/'; return go(); }
      }
      if (/^(loaded|changed):/.test(what)) { if (!/register|settings/.test(location.hash)) refresh(); return; }
      if (['auth', 'org', 'error', 'removed'].includes(what) && /settings/.test(location.hash)) cloudCard($('g_cloud'));
      if (what === 'removed') toast('আপনাকে প্রতিষ্ঠান থেকে বাদ দেওয়া হয়েছে', 5000);
    });
    await SYNC.init({
      mergeLocal: async () => confirm('এই ডিভাইসে আগের কিছু ডেটা আছে। এগুলো আপনার অনলাইন অ্যাকাউন্টের ডেটার সাথে যোগ করবেন?\n\nঠিক আছে = যোগ হবে\nবাতিল = এই ডিভাইসে শুধু অনলাইনের ডেটা থাকবে (আগের ডেটার একটা ব্যাকআপ ফাইল নামানো হবে)'),
      beforeReplace: async () => { const d = await DB.exportAll(); download(new Blob([JSON.stringify(d)], { type: 'application/json' }), `omr-backup-before-login-${new Date().toISOString().slice(0, 10)}.json`); }
    }).catch(e => console.error(e));
  }

  route(/^\/settings$/, async () => {
    head('সেটিংস');
    main.innerHTML = `<div id="g_cloud"></div><a class="card" href="#/register" style="display:flex;align-items:center;gap:12px;text-decoration:none;color:inherit"><span style="font-size:28px">🏫</span><div class="grow"><b>${esc((S.inst || {}).name || 'প্রতিষ্ঠানের তথ্য')}</b><div class="mut">প্রতিষ্ঠানের তথ্য, শ্রেণি আর বিষয়: ${esc(Object.keys(instClasses()).map(clsName).join(', ') || 'কিছু বাছা হয়নি')}</div></div><span>›</span></a>
      <a class="card" href="#/design" style="display:flex;align-items:center;gap:12px;text-decoration:none;color:inherit"><span style="font-size:28px">🎨</span><div class="grow"><b>OMR শিট ডিজাইন</b><div class="mut">কোচিংয়ের নাম, লোগো, রং, কোন ঘর থাকবে, নির্দেশনা</div></div><span>›</span></a>
      <a class="card" href="#/stock" style="display:flex;align-items:center;gap:12px;text-decoration:none;color:inherit"><span style="font-size:28px">🖨️</span><div class="grow"><b>সাধারণ OMR শিট প্রিন্ট</b><div class="mut">পরীক্ষার নাম ছাড়া শিট, একবারে অনেক কপি ছাপিয়ে যেকোনো পরীক্ষায় ব্যবহারের জন্য</div></div><span>›</span></a>
      ${S.pro ? `<a class="card" href="#/qsets" style="display:flex;align-items:center;gap:12px;text-decoration:none;color:inherit"><span style="font-size:28px">📚</span><div class="grow"><b>প্রশ্নের সেট</b><div class="mut">প্রতি শিক্ষার্থীর আলাদা প্রশ্নপত্রের জন্য প্রশ্ন: নিজে লিখে বা ফাইল থেকে AI দিয়ে</div></div><span>›</span></a>
      <div class="card"><h3>AI (Gemini বা Claude)</h3><p class="mut">ছবি/PDF/PPTX থেকে প্রশ্নের ছাঁচ বানাতে লাগে। <b>Gemini (ফ্রি):</b> <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> এ Google অ্যাকাউন্ট দিয়ে "Create API key" চাপুন, key টা (AQ.… বা AIza… দিয়ে শুরু) এখানে বসান। ফ্রি সীমায় দিনে কয়েকবার ব্যবহার করা যায়। <b>Claude:</b> <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener">platform.claude.com</a> এর key (sk-ant-…) দিলেও চলবে। key দেখে অ্যাপ নিজেই বুঝে নেয় কোনটা। key শুধু এই ডিভাইসে থাকে, ফাইলগুলো এখান থেকে সরাসরি Google বা Claude এর কাছে যায়। শেয়ার করা কম্পিউটারে key রাখবেন না।${S.aiKey ? `<br><b>এখন চালু: ${QAI.isGemini(S.aiKey) ? 'Gemini' : 'Claude'}</b>` : ''}</p>
      <label>API key</label><input id="g_key" type="password" autocomplete="off" value="${esc(S.aiKey || '')}" placeholder="AQ.… / AIza… (Gemini) বা sk-ant-… (Claude)">
      <div class="row"><button class="btn2" id="g_ksave">key সেভ করুন</button>${S.aiKey ? '<button class="btnr" id="g_kdel">key মুছুন</button>' : ''}</div>
      <div class="chk"><input type="checkbox" id="g_nchk" ${S.nameChk === false ? '' : 'checked'}><span>স্ক্যানের সময় খাতায় লেখা নাম পড়ে রোলের শিক্ষার্থীর সাথে মিলিয়ে দেখুন (Gemini key লাগবে, ইন্টারনেট লাগবে; নামের ঘরের ছবি আর শিক্ষার্থীদের নাম Google-এ যায়)</span></div></div>` : ''}
      <div class="card"><h3>রেজাল্ট SMS</h3><p class="mut"># দিয়ে লেখা শব্দগুলো প্রতি শিক্ষার্থীর তথ্যে বদলে যাবে। ইংরেজিতে লিখলে সংখ্যাও ইংরেজিতে আসবে। নিচের শব্দে চাপ দিলে যে বক্সে কার্সর আছে সেখানে বসবে।</p>
      <label>১. স্ক্যানের পরপরই পাঠানোর মেসেজ (মেধাক্রম আর সর্বোচ্চ নম্বর ছাড়া, কারণ তখনো সবার খাতা দেখা হয়নি)</label>
      <textarea id="g_sms1" rows="6">${esc(smsTpl(false))}</textarea><div class="mut" id="g_smsp1"></div>
      <label>২. সবাইকে একসাথে পাঠানোর মেসেজ (মেধাক্রম আর সর্বোচ্চ নম্বরসহ)</label>
      <textarea id="g_sms2" rows="7">${esc(smsTpl(true))}</textarea><div class="mut" id="g_smsp2"></div>
      <div class="mut" style="margin:6px 0">${SMS_VARS.map(([k, t]) => `<a href="#" data-v="${k}" title="${t}">#${k}</a> ${t}`).join(' · ')}</div>
      <p class="mut">#exam_title প্রতিটি পরীক্ষার সেটিংসে নিজে লিখুন (না লিখলে পরীক্ষার নাম বসবে)। #exam_date পরীক্ষার তারিখ থেকে নিজে আসবে। #institute হলো নিচের "SMS-এ প্রতিষ্ঠানের নাম"। খরচ কম রাখতে মেসেজ ইংরেজিতে রাখুন: ইংরেজিতে ১৬০ অক্ষরে ১টি SMS, বাংলায় মাত্র ৭০ অক্ষরে।</p>
      <div class="chk"><input type="checkbox" id="g_wrong" ${S.smsWrong === false ? '' : 'checked'}><span>মেসেজে ভুল প্রশ্ন ও সঠিক উত্তর পাঠান (#wrong_answers, যেমন Wrong:3B,7D মানে ৩ নম্বরের উত্তর B, ৭ নম্বরের D)। কোনো ভুল না থাকলে লাইনটা বাদ যাবে।</span></div>
      <div class="chk"><input type="checkbox" id="g_fit" ${S.smsFit === false ? '' : 'checked'}><span>খরচ কম রাখতে মেসেজ ১টি SMS-এর মধ্যে রাখুন (ভুল বেশি হলে শেষেরগুলো বাদ দিয়ে লেখা হবে +৫ এর মতো)</span></div>
      <label>SMS-এ প্রতিষ্ঠানের নাম (#institute)</label><input id="g_short" value="${esc((S.inst || {}).short || '')}" placeholder="${esc((S.inst || {}).name || 'যেমন: ABC')}">
      <label>যাদের নম্বরে যাবে (নিজে থেকে)</label>${WHO.map(([k]) => `<div class="chk"><input type="checkbox" data-who="${k}" ${smsWho()[k] ? 'checked' : ''}><span>${WHO_OF[k]} মোবাইল</span></div>`).join('')}
      <div class="row"><button class="btn2" id="g_smssave">SMS সেটিংস সেভ করুন</button><button class="btn2" id="g_smsdef">ডিফল্ট লেখায় ফেরত</button></div></div>
      <div class="card"><h3>SMS কোম্পানি (BulkSMSBD)</h3><p class="mut">এটা দিলে অ্যাপ থেকে এক চাপে সব শিক্ষার্থীর রেজাল্ট নিজ নিজ নম্বরে চলে যাবে। <a href="https://bulksmsbd.net/dashboard" target="_blank" rel="noopener">bulksmsbd.net</a> এ ঢুকে API key আর Sender ID দেখে এখানে বসান। এগুলো শুধু এই ডিভাইসে থাকে, ব্যাকআপ ফাইলেও যায় না। খরচ BulkSMSBD এর ব্যালেন্স থেকে কাটে।</p>
      <label>API key</label><input id="g_bskey" type="password" autocomplete="off" value="${esc(S.bsKey || '')}">
      <label>Sender ID</label><input id="g_bssid" autocomplete="off" value="${esc(S.bsSender || '')}" placeholder="যেমন 8809XXXXXXXXX">
      <div class="row"><button class="btn2" id="g_bssave">সেভ করুন</button><button class="btn2" id="g_bsbal">ব্যালেন্স দেখুন</button>${S.bsKey ? '<button class="btnr" id="g_bsdel">মুছুন</button>' : ''}</div><div class="mut" id="g_bsmsg"></div></div>
      <div class="card"><h3>নতুন পরীক্ষার ডিফল্ট</h3>
      <div class="row"><div><label>প্রশ্ন সংখ্যা</label><input id="g_nQ" type="number" value="${S.nQ}"></div><div><label>অপশন</label><input id="g_nOpt" type="number" min="2" max="6" value="${S.nOpt}"></div><div><label>রোলের ঘর</label><input id="g_roll" type="number" min="1" max="10" value="${S.rollDigits}"></div><div><label>কোডের ঘর</label><input id="g_cd" type="number" min="0" max="4" value="${S.codeDigits || 0}"></div></div>
      <div class="row"><div><label>সেট সংখ্যা (০ = নেই)</label><input id="g_sets" type="number" min="0" max="6" value="${S.nSets}"></div><div><label>সঠিকে নম্বর</label><input id="g_mark" type="number" step="0.01" value="${S.mark}"></div><div><label>ভুলে কাটা</label><input id="g_neg" type="number" step="0.01" value="${S.neg}"></div></div>
      <div class="row"><div><label>অপশনের অক্ষর</label><select id="g_lang"><option value="bn" ${S.lang === 'bn' ? 'selected' : ''}>ক খ গ ঘ</option><option value="en" ${S.lang === 'en' ? 'selected' : ''}>A B C D</option></select></div>
</div>
      <div class="chk"><input type="checkbox" id="g_inv" ${S.invalidWrong ? 'checked' : ''}><span>একাধিক/অস্পষ্ট দাগ ভুল ধরা হবে</span></div>
      <div class="chk"><input type="checkbox" id="g_img" ${S.keepImg ? 'checked' : ''}><span>স্ক্যান করা খাতার ছবি রেখে দিন</span></div>
      <button class="big" id="g_save">সেভ করুন</button></div>
      <div class="card"><h3>ব্যাকআপ</h3><p class="mut">সব ডাটা শুধু এই ফোন/কম্পিউটারে থাকে। নিয়মিত ব্যাকআপ ফাইল নামিয়ে রাখুন, অন্য ডিভাইসে "ফেরত আনুন" দিয়ে খোলা যাবে।</p>
      <div class="row"><button id="g_exp">ব্যাকআপ ফাইল নামান</button><button class="btn2" id="g_imp">ব্যাকআপ থেকে ফেরত আনুন</button></div>
      <details style="margin-top:10px"><summary class="mut">এই ফোন/কম্পিউটার থেকে সব ডেটা মুছুন</summary><p class="mut">প্রতিষ্ঠানের তথ্য, শিক্ষার্থী, পরীক্ষা, রেজাল্ট, সেটিংস সব মুছে অ্যাপ একদম নতুনের মতো হয়ে যাবে। ডিভাইসটা অন্য প্রতিষ্ঠানকে দেওয়ার আগে ব্যবহার করুন। আগে ব্যাকআপ নামিয়ে রাখুন।</p><button class="btnr" id="g_wipe">সব ডেটা মুছে নতুন করে শুরু করুন</button></details></div>
      <p class="mut" style="text-align:center">ফোনে অ্যাপের মতো রাখতে: ব্রাউজারের মেনু থেকে "Add to Home screen"।</p>
      <details class="card"><summary class="mut">বিশেষ ফিচার</summary>${S.pro ? '<p>প্রশ্নের সেট ও AI চালু আছে।</p><button class="btn2" id="g_lock">লুকিয়ে ফেলুন</button>'
        : '<label>কোড</label><input id="g_code" autocomplete="off"><button class="btn2" id="g_unlock" style="margin-top:6px">চালু করুন</button>'}</details>`;
    cloudCard($('g_cloud'));
    $('g_save').onclick = async () => {
      Object.assign(S, { codeDigits: Math.min(4, Math.max(0, +$('g_cd').value || 0)), nQ: +$('g_nQ').value || 30, nOpt: Math.min(6, Math.max(2, +$('g_nOpt').value || 4)), rollDigits: Math.min(10, Math.max(1, +$('g_roll').value || 6)),
        nSets: Math.min(6, Math.max(0, +$('g_sets').value || 0)), mark: +$('g_mark').value || 1, neg: Math.abs(+$('g_neg').value || 0), lang: $('g_lang').value,
        invalidWrong: $('g_inv').checked, keepImg: $('g_img').checked });
      await DB.setKV('settings', S); toast('সেভ হয়েছে');
    };
    const demoEx = { name: 'Physics MCQ', smsTitle: 'Model Test result of Physics CQ Exam', examCode: 'P1', subject: 'পদার্থবিজ্ঞান', date: '2026-10-14', keys: { 0: [0, 1, 2, 3, 1, 2, 0, 3] } };
    const demoR = { id: 'x', name: 'Rahim', roll: '101', score: 6, full: 8, correct: 6, wrong: 2, blank: 0, set: 0, answers: [0, 1, 0, 3, 1, 2, 2, 3] };
    let lastTa = 'g_sms1';
    const smsPrev = () => { [1, 2].forEach(i => { const t = smsText($('g_sms' + i).value, demoEx, demoR, { rank: { x: 3 }, total: 52, highest: 8, avg: 5.4 }), p = smsParts(t);
      $('g_smsp' + i).innerHTML = `নমুনা:<pre style="white-space:pre-wrap;margin:2px 0;font:inherit;background:#f6f9ff;padding:6px;border-radius:6px">${esc(t)}</pre><b>${bn(p.n)} অক্ষর · ${bn(p.parts)}টি SMS</b>${p.uni ? ' (বাংলা লেখায় ৭০ অক্ষরে ১টি SMS; ইংরেজিতে ১৬০ অক্ষরে ১টি)' : ' (ইংরেজিতে ১৬০ অক্ষরে ১টি SMS)'}`; }); };
    ['g_sms1', 'g_sms2'].forEach(k => { $(k).addEventListener('input', smsPrev); $(k).addEventListener('focus', () => lastTa = k); });
    ['g_wrong', 'g_fit'].forEach(k => $(k).onchange = () => { S.smsWrong = $('g_wrong').checked; S.smsFit = $('g_fit').checked; smsPrev(); });
    $('g_short').addEventListener('input', () => { S.inst && (S.inst.short = $('g_short').value.trim()); smsPrev(); }); smsPrev();
    main.querySelectorAll('[data-v]').forEach(a => a.onclick = ev => { ev.preventDefault(); const ta = $(lastTa), at = ta.selectionStart || ta.value.length; ta.value = ta.value.slice(0, at) + `#${a.dataset.v}` + ta.value.slice(at); smsPrev(); });
    $('g_smssave').onclick = async () => { S.smsScan = $('g_sms1').value.trim() || SMS_SCAN; S.smsAll = $('g_sms2').value.trim() || SMS_ALL; delete S.smsTpl;
      if (S.inst) S.inst.short = $('g_short').value.trim();
      S.smsWrong = $('g_wrong').checked; S.smsFit = $('g_fit').checked; S.smsWho = {}; main.querySelectorAll('[data-who]').forEach(c => S.smsWho[c.dataset.who] = c.checked); await DB.setKV('settings', S); toast('সেভ হয়েছে'); };
    $('g_smsdef').onclick = () => { $('g_sms1').value = SMS_SCAN; $('g_sms2').value = SMS_ALL; smsPrev(); };
    $('g_bssave').onclick = async () => { S.bsKey = $('g_bskey').value.trim(); S.bsSender = $('g_bssid').value.trim(); await DB.setKV('settings', S); toast('সেভ হয়েছে'); go(); };
    $('g_bsbal').onclick = async () => { const k = $('g_bskey').value.trim(); if (!k) return toast('আগে API key দিন'); $('g_bsmsg').textContent = 'দেখা হচ্ছে…';
      try { $('g_bsmsg').textContent = `ব্যালেন্স: ${await bsBalance(k)} টাকা`; } catch (e) { $('g_bsmsg').textContent = e.message || 'সংযোগ হয়নি'; } };
    if ($('g_bsdel')) $('g_bsdel').onclick = async () => { S.bsKey = ''; S.bsSender = ''; await DB.setKV('settings', S); toast('মুছে ফেলা হয়েছে'); go(); };
    const sec = $('g_code'); if (sec) $('g_unlock').onclick = async () => {
      const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sec.value.trim().toUpperCase())))].map(b => b.toString(16).padStart(2, '0')).join('');
      if (h !== PRO_HASH) return toast('কোড মেলেনি', 3000); S.pro = true; await DB.setKV('settings', S); toast('বিশেষ ফিচার চালু হয়েছে'); go(); };
    if ($('g_lock')) $('g_lock').onclick = async () => { S.pro = false; await DB.setKV('settings', S); toast('বিশেষ ফিচার লুকানো হয়েছে'); go(); };
    if ($('g_nchk')) $('g_nchk').onchange = async e => { S.nameChk = e.target.checked; await DB.setKV('settings', S); toast(e.target.checked ? 'নাম মেলানো চালু' : 'নাম মেলানো বন্ধ'); };
    if ($('g_ksave')) $('g_ksave').onclick = async () => { const k = $('g_key').value.trim(); if (k && (k.length < 20 || /\s/.test(k))) return toast('key টা পুরো আসেনি মনে হচ্ছে। Gemini key AQ.… বা AIza…, Claude key sk-ant-… দিয়ে শুরু হয়।', 4500); S.aiKey = k; await DB.setKV('settings', S); toast('সেভ হয়েছে'); go(); };
    if ($('g_kdel')) $('g_kdel').onclick = async () => { S.aiKey = ''; await DB.setKV('settings', S); toast('key মুছে ফেলা হয়েছে'); go(); };
    $('g_wipe').onclick = async () => { if (!confirm('এই ডিভাইসের সব ডেটা চিরতরে মুছে যাবে। নিশ্চিত?')) return; if (prompt('নিশ্চিত হলে "মুছুন" লিখুন') !== 'মুছুন') return toast('মোছা হয়নি');
      await SYNC.signOut().catch(() => {}); Object.keys(localStorage).filter(k => k.startsWith('omrSynced:')).forEach(k => localStorage.removeItem(k));
      await DB.importAll({ app: 'omr-app' }, true); S = Object.assign({}, DEF); location.hash = '#/register'; location.reload(); };
    $('g_exp').onclick = async () => { const d = await DB.exportAll(); download(new Blob([JSON.stringify(d)], { type: 'application/json' }), `omr-backup-${new Date().toISOString().slice(0, 10)}.json`); };
    $('g_imp').onclick = () => { const i = $('anyfile'); i.accept = '.json,application/json'; i.onchange = async () => { const f = i.files[0]; i.value = ''; if (!f) return;
      try { const d = JSON.parse(await f.text()); if (!confirm('এখনকার সব ডাটা মুছে ব্যাকআপের ডাটা বসবে। নিশ্চিত?')) return; await DB.importAll(d); S = Object.assign({}, DEF, await DB.getKV('settings', {})); toast('ফেরত আনা হয়েছে'); location.hash = '#/'; }
      catch (e) { toast(e.message, 4000); } }; i.click(); };
  });

  // ---------- question sets: teacher writes or pastes one set, AI turns each question into a template ----------
  const KIND = { mcq: 'ধারণামূলক', numeric: 'সংখ্যার অঙ্ক' };
  const strip = h => String(h || '').replace(/<[^>]+>/g, '');
  route(/^\/qsets$/, async () => {
    if (!S.pro) { location.hash = '#/settings'; return; }
    head('প্রশ্নের সেট', '#/settings');
    const list = await getQsets(), IC = instClasses();
    main.innerHTML = `<div class="card"><p class="mut">শিক্ষক একটা প্রশ্নসেট দেবেন (লিখে, পেস্ট করে, অথবা ছবি/PDF/PPTX/Word/লিংক থেকে AI দিয়ে)। প্রতিটি প্রশ্ন একটা "ছাঁচ" হয়ে যায়: প্রতি শিক্ষার্থীর প্রশ্নপত্রে ওই নম্বরে একই ধরনের প্রশ্ন আসে, কিন্তু সংখ্যা বা রূপ আলাদা। পরীক্ষা বানানোর সময় "প্রতি শিক্ষার্থীর আলাদা প্রশ্নপত্র" দিয়ে এই সেট বেছে নিন।</p></div>
      <div class="card list">${list.length ? list.map(q => `<div class="item" data-id="${q.id}"><div class="grow"><b>${esc(q.name)}</b><div class="mut">${esc([q.cls ? clsName(q.cls) : '', q.subject].filter(Boolean).join(' · '))}</div></div><span class="pill">${bn(q.specs.length)}টি প্রশ্ন</span></div>`).join('') : '<div class="empty">এখনো কোনো সেট নেই</div>'}</div>
      <div class="card"><h3>নতুন সেট</h3><label>নাম *</label><input id="q_name" placeholder="যেমন: পদার্থ ১ম অধ্যায় - সাপ্তাহিক">
      <div class="row"><div><label>শ্রেণি</label><select id="q_cls"><option value="">যেকোনো</option>${Object.keys(IC).map(k => `<option value="${k}">${esc(clsName(k))}</option>`).join('')}</select></div><div><label>বিষয়</label><input id="q_sub"></div></div>
      <button class="big" id="q_add">সেট তৈরি করুন</button></div>`;
    main.querySelectorAll('.item').forEach(el => el.onclick = () => location.hash = '#/qset/' + el.dataset.id);
    $('q_add').onclick = async () => { const n = $('q_name').value.trim(); if (!n) return toast('সেটের নাম দিন');
      const q = { id: DB.uid(), name: n, cls: $('q_cls').value, subject: $('q_sub').value.trim(), specs: [], created: Date.now() };
      const l = await getQsets(); l.push(q); await putQsets(l); location.hash = '#/qset/' + q.id; };
  });
  const aiFiles = []; // files picked for AI; kept while the page is open
  route(/^\/qset\/([^/]+)$/, async id => {
    if (!S.pro) { location.hash = '#/settings'; return; }
    const all = await getQsets(), q = all.find(x => x.id === id); if (!q) { location.hash = '#/qsets'; return; }
    head(q.name, '#/qsets');
    const save = async () => { const l = await getQsets(), i = l.findIndex(x => x.id === id); if (i < 0) l.push(q); else l[i] = q; await putQsets(l); };
    const smp = (sp, i) => { try { const x = QGEN.sample(sp, 'p' + i); return `<div>${x.stem}</div><div class="mut">${x.opts.map((o, k) => `(${SHEET.LABELS.bn[k]}) ${o}${k === x.answer ? ' ✓' : ''}`).join(' &nbsp; ')}</div>`; }
      catch (e) { return `<div class="probs bad">ভুল: ${esc(e.message)}</div>`; } };
    main.innerHTML = `<div class="card"><h3>AI দিয়ে প্রশ্ন থেকে ছাঁচ বানান</h3>
      <p class="mut">ছবি, PDF, PPTX, Word, টেক্সট ফাইল যত খুশি দিন, চাইলে লেখা বা লিংকও (Google Drive এর ফাইল হলে "Anyone with the link" শেয়ার করা থাকতে হবে)। AI প্রতিটি প্রশ্ন থেকে একটা ছাঁচ বানাবে।</p>
      <button class="btn2" id="a_pick">ফাইল যোগ করুন</button><div id="a_files" class="mut" style="margin:6px 0"></div>
      <label>লেখা (ঐচ্ছিক)</label><textarea id="a_text" rows="4" placeholder="প্রশ্ন বা অধ্যায়ের লেখা পেস্ট করুন"></textarea>
      <label>লিংক (ঐচ্ছিক, প্রতি লাইনে একটা)</label><textarea id="a_links" rows="2" placeholder="https://drive.google.com/..."></textarea>
      <label>AI এর জন্য নির্দেশনা (ঐচ্ছিক)</label><textarea id="a_ins" rows="2" placeholder="যেমন: শুধু ৫ থেকে ৩০ নম্বর প্রশ্ন নিন / অধ্যায় থেকে ৪০টি প্রশ্ন বানান / সংখ্যা ছোট রাখুন"></textarea>
      <div class="row"><div><label>ধারণামূলক প্রশ্নে কয়টি রূপ</label><input id="a_var" type="number" min="2" max="20" value="${S.aiVariants || 6}"></div>
      <div><label>নতুন ছাঁচ</label><select id="a_mode"><option value="add">শেষে যোগ হবে</option><option value="replace">সব বদলে দেবে</option></select></div></div>
      <button class="big" id="a_run">AI দিয়ে ছাঁচ বানান</button>
      ${q.specs.length ? '<button class="btn2" id="a_conv" style="width:100%;margin-top:6px">এই সেটের লেখা প্রশ্নগুলো থেকে AI দিয়ে ছাঁচ বানান</button>' : ''}
      <div id="a_msg"></div>${S.aiKey ? '' : '<p class="probs">আগে <a href="#/settings">সেটিংসে</a> AI key (Gemini ফ্রি, বা Claude) দিন।</p>'}</div>
      <div class="card"><h3>নিজে প্রশ্ন যোগ করুন</h3>
      <p class="mut">অনেক প্রশ্ন একসাথে পেস্ট করা যায়, এভাবে:<br>১. বলের একক কোনটি?<br>(ক) N (খ) J (গ) W (ঘ) Pa<br>উত্তর: ক</p>
      <textarea id="m_paste" rows="5"></textarea><button class="btn2" id="m_add">প্রশ্নগুলো যোগ করুন</button>
      <div class="row" style="margin-top:8px"><a class="btn" href="#/qset/${id}/t/new-mcq">একটা ধারণামূলক প্রশ্ন</a><a class="btn" href="#/qset/${id}/t/new-numeric">একটা সংখ্যার অঙ্কের ছাঁচ</a></div></div>
      <div class="card"><h3>এই সেটের প্রশ্ন (${bn(q.specs.length)}টি)</h3>
      ${q.specs.map((sp, i) => `<div style="border-top:1px solid var(--line);padding:8px 0"><div style="display:flex;gap:6px;align-items:center"><b>${bn(i + 1)}.</b><span class="grow"><b>${esc(sp.topic || '')}</b> <span class="pill">${KIND[sp.kind] || ''}${sp.kind === 'mcq' ? ' · ' + bn((sp.variants || []).length) + 'টি রূপ' : ''}</span></span>
        <button class="btn2" data-up="${i}" ${i ? '' : 'disabled'}>↑</button><button class="btn2" data-ed="${i}">সম্পাদনা</button><button class="btnr" data-del="${i}">✕</button></div>${smp(sp, i)}</div>`).join('') || '<div class="empty">এখনো প্রশ্ন নেই</div>'}
      </div><div class="card"><div class="row"><div><label>সেটের নাম</label><input id="q_rn" value="${esc(q.name)}"></div><div><label>বিষয়</label><input id="q_sub" value="${esc(q.subject || '')}"></div></div>
      <div class="row"><button class="btn2" id="q_ren">সেভ</button><button class="btn2" id="q_json">ফাইলে নামান (JSON)</button><button class="btn2" id="q_jin">ফাইল থেকে আনুন</button><button class="btnr" id="q_del">সেট মুছুন</button></div></div>`;
    const showFiles = () => { $('a_files').innerHTML = aiFiles.length ? aiFiles.map((f, i) => `${esc(f.name)} (${bn(Math.ceil(f.size / 1024))} KB) <a href="#" data-rm="${i}">✕</a>`).join('<br>') : 'কোনো ফাইল নেই';
      $('a_files').querySelectorAll('[data-rm]').forEach(a => a.onclick = ev => { ev.preventDefault(); aiFiles.splice(+a.dataset.rm, 1); showFiles(); }); };
    showFiles();
    $('a_pick').onclick = () => { const i = $('anyfile'); i.multiple = true; i.accept = 'image/*,.pdf,.pptx,.docx,.txt,.md,.csv,.html'; i.onchange = () => { aiFiles.push(...i.files); i.value = ''; i.multiple = false; showFiles(); }; i.click(); };
    const runAI = async (opts, mode) => {
      if (!S.aiKey) return toast('আগে সেটিংসে AI key (Gemini বা Claude) দিন', 4000);
      const btns = [$('a_run'), $('a_conv')].filter(Boolean); btns.forEach(b => b.disabled = true);
      const msg = t => $('a_msg').innerHTML = `<p class="mut">${esc(t)}</p>`;
      try {
        const nv = Math.min(20, Math.max(2, +$('a_var').value || 6)); if (nv !== S.aiVariants) { S.aiVariants = nv; await DB.setKV('settings', S); }
        const r = await QAI.run(Object.assign({ key: S.aiKey, variants: nv, onStatus: msg }, opts));
        const good = [], bad = [];
        r.specs.forEach(sp => { try { QGEN.sample(sp, 'chk'); good.push(sp); } catch (e) { bad.push(`${sp.topic}: ${e.message}`); } });
        if (!good.length) throw new Error('AI কোনো ব্যবহারযোগ্য ছাঁচ দেয়নি' + (r.notes.length ? ': ' + r.notes.join(' ') : ''));
        q.specs = mode === 'replace' ? good : q.specs.concat(good); await save();
        if (mode === 'replace' || !opts.text) aiFiles.length = 0;
        sessionStorage.setItem('qmsg', `AI ${bn(good.length)}টি ছাঁচ বানিয়েছে।${bad.length ? ` ${bn(bad.length)}টি বাদ গেছে (${bad.join('; ')})।` : ''}${r.notes.length ? ' AI এর নোট: ' + r.notes.join(' ') : ''} প্রতিটি দেখে নিন।`);
        go();
      } catch (e) { $('a_msg').innerHTML = `<div class="probs bad">${esc(e.message)}</div>`; btns.forEach(b => b.disabled = false); }
    };
    $('a_run').onclick = () => runAI({ files: aiFiles.slice(), text: $('a_text').value, links: $('a_links').value, instruction: $('a_ins').value }, $('a_mode').value);
    if ($('a_conv')) $('a_conv').onclick = () => { if (!confirm('এই সেটের সব প্রশ্ন AI এর বানানো ছাঁচ দিয়ে বদলে যাবে। নিশ্চিত?')) return;
      runAI({ files: [], text: specsText(q.specs), links: '', instruction: ($('a_ins').value + ' প্রতিটি প্রশ্ন থেকে ঠিক একটি ছাঁচ, একই ক্রমে।').trim() }, 'replace'); };
    const m = sessionStorage.getItem('qmsg'); if (m) { sessionStorage.removeItem('qmsg'); $('a_msg').innerHTML = `<div class="probs">${esc(m)}</div>`; }
    $('m_add').onclick = async () => { const got = parseQuestions($('m_paste').value); if (!got.length) return toast('প্রশ্ন পাওয়া যায়নি। নমুনার মতো করে লিখুন।', 4000);
      q.specs.push(...got); await save(); toast(`${bn(got.length)}টি প্রশ্ন যোগ হয়েছে`); go(); };
    main.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => location.hash = `#/qset/${id}/t/${b.dataset.ed}`);
    main.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { if (!confirm('প্রশ্নটি মুছবে?')) return; q.specs.splice(+b.dataset.del, 1); await save(); go(); });
    main.querySelectorAll('[data-up]').forEach(b => b.onclick = async () => { const i = +b.dataset.up; [q.specs[i - 1], q.specs[i]] = [q.specs[i], q.specs[i - 1]]; await save(); go(); });
    $('q_ren').onclick = async () => { q.name = $('q_rn').value.trim() || q.name; q.subject = $('q_sub').value.trim(); await save(); toast('সেভ হয়েছে'); go(); };
    $('q_json').onclick = () => download(new Blob([JSON.stringify({ app: 'omr-qset', v: 1, name: q.name, cls: q.cls, subject: q.subject, specs: q.specs }, null, 1)], { type: 'application/json' }), q.name.replace(/[\\/:*?"<>|]+/g, '_') + '.json');
    $('q_jin').onclick = () => { const i = $('anyfile'); i.accept = '.json,application/json'; i.onchange = async () => { const f = i.files[0]; i.value = ''; if (!f) return;
      try { const d = JSON.parse(await f.text()); if (d.app !== 'omr-qset' || !Array.isArray(d.specs)) throw new Error('এটা প্রশ্নসেটের ফাইল নয়'); d.specs.forEach((sp, k) => QGEN.compile(sp, k)); q.specs = q.specs.concat(d.specs); await save(); toast(`${bn(d.specs.length)}টি প্রশ্ন যোগ হয়েছে`); go(); }
      catch (e) { toast(e.message, 4000); } }; i.click(); };
    $('q_del').onclick = async () => { if (!confirm(`"${q.name}" সেট মুছে যাবে। যে পরীক্ষায় আগেই প্রশ্নপত্র বানানো হয়েছে সেগুলোতে কপি থেকে যাবে।`)) return;
      await putQsets((await getQsets()).filter(x => x.id !== id)); location.hash = '#/qsets'; };
  });
  // the set's questions as plain numbered text, for the AI
  function specsText(specs) {
    return specs.map((sp, i) => { if (sp.kind === 'mcq') { const v = sp.variants[0];
      return `${i + 1}. ${strip(v.stem)}\n${v.opts.map((o, k) => `(${SHEET.LABELS.bn[k]}) ${strip(o)}`).join(' ')}\nউত্তর: ${SHEET.LABELS.bn[v.answer]}${sp.variants.length > 1 ? `\n(এই প্রশ্নের আরও ${sp.variants.length - 1}টি রূপ আছে)` : ''}`; }
      try { const x = QGEN.sample(sp, 't' + i); return `${i + 1}. ${strip(x.stem)}\n${x.opts.map((o, k) => `(${SHEET.LABELS.bn[k]}) ${strip(o)}`).join(' ')}\nউত্তর: ${SHEET.LABELS.bn[x.answer]}`; } catch (e) { return `${i + 1}. ${strip(sp.stem)}`; } }).join('\n\n');
  }
  // "১. প্রশ্ন (ক) .. (খ) .. (গ) .. (ঘ) .. উত্তর: খ" -> one-version questions
  function parseQuestions(text) {
    const t = toEnDigits(text).replace(/\r/g, '');
    const parts = t.split(/(?:^|\n)\s*(?:প্রশ্ন\s*)?(\d{1,3})\s*[.)।:]\s+/).slice(1), out = [];
    const L = { 'ক': 0, 'খ': 1, 'গ': 2, 'ঘ': 3, a: 0, b: 1, c: 2, d: 3 };
    for (let i = 0; i < parts.length; i += 2) {
      let body = parts[i + 1] || '', ans = -1;
      const am = body.match(/\n?\s*(?:সঠিক\s*)?(?:উত্তর|উঃ|ans(?:wer)?)\s*[:：ঃ\-=]?\s*\(?\s*([কখগঘa-dA-D])\s*\)?[^\n]*/i);
      if (am) { ans = L[am[1].toLowerCase()]; body = body.slice(0, am.index) + body.slice(am.index + am[0].length); }
      const om = [...body.matchAll(/(^|\s)\(?([কখগঘ]|[a-dA-D])\s*[).]\s*/g)].filter((m, k, a) => true);
      // take the first run of 4 markers in order
      let marks = []; for (const m of om) { const k = L[m[2].toLowerCase()]; if (k === marks.length) marks.push(m); if (marks.length === 4) break; }
      if (marks.length < 2) continue;
      const stem = body.slice(0, marks[0].index).trim(), opts = marks.map((m, k) => body.slice(m.index + m[0].length, k + 1 < marks.length ? marks[k + 1].index : undefined).trim());
      if (!stem) continue;
      while (opts.length < 4) opts.push(QGEN.NONE);
      out.push({ kind: 'mcq', topic: stem.slice(0, 30), variants: [{ stem: stem.replace(/\n+/g, ' '), opts: opts.map(o => o.replace(/\s+/g, ' ')), answer: ans < 0 ? 0 : ans }], needsKey: ans < 0 });
    }
    return out;
  }
  const toEnDigits = v => String(v || '').replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d));

  // one template: form for teachers (or for checking what the AI made)
  route(/^\/qset\/([^/]+)\/t\/([^/]+)$/, async (id, ti) => {
    if (!S.pro) { location.hash = '#/settings'; return; }
    const all = await getQsets(), q = all.find(x => x.id === id); if (!q) { location.hash = '#/qsets'; return; }
    const isNew = ti.startsWith('new-'), idx = isNew ? q.specs.length : +ti;
    const sp = JSON.parse(JSON.stringify(isNew ? (ti === 'new-numeric' ? { kind: 'numeric', topic: '', stem: '', vars: [], answer: '', wrong: [], unit: { ok: '', traps: [] }, decimals: 2, cond: '' }
      : { kind: 'mcq', topic: '', variants: [{ stem: '', opts: ['', '', '', QGEN.NONE], answer: 0 }] }) : q.specs[idx]));
    if (!sp) { location.hash = '#/qset/' + id; return; }
    head(isNew ? 'নতুন প্রশ্ন' : `প্রশ্ন ${bn(idx + 1)}`, '#/qset/' + id);
    const L = SHEET.LABELS.bn;
    const varLine = v => v.expr ? `${v.name} = ${v.expr}` : (v.list ? `${v.name} = [${v.list.join(', ')}]` : `${v.name} = ${v.min}..${v.max}${(+v.step || 1) !== 1 ? ' step ' + v.step : ''}`);
    const vHTML = (v, k) => `<div class="card" style="background:#fafafa"><div style="display:flex;justify-content:space-between"><b>রূপ ${bn(k + 1)}</b>${sp.variants.length > 1 ? `<a href="#" data-vd="${k}">মুছুন</a>` : ''}</div>
      <textarea data-vs="${k}" rows="2" placeholder="প্রশ্ন">${esc(v.stem)}</textarea>
      ${[0, 1, 2, 3].map(o => `<div style="display:flex;gap:6px;align-items:center;margin-top:4px"><input type="radio" name="va${k}" data-va="${k}" value="${o}" ${v.answer === o ? 'checked' : ''} title="সঠিক উত্তর"><span>(${L[o]})</span><input data-vo="${k}_${o}" value="${esc(v.opts[o] || '')}" style="flex:1"></div>`).join('')}</div>`;
    const render = () => {
      main.innerHTML = `<div class="card"><label>বিষয়/শিরোনাম</label><input id="t_topic" value="${esc(sp.topic || '')}">
        <label>ধরন</label><select id="t_kind"><option value="mcq" ${sp.kind === 'mcq' ? 'selected' : ''}>ধারণামূলক (কয়েকটি রূপ, অপশন এলোমেলো)</option><option value="numeric" ${sp.kind === 'numeric' ? 'selected' : ''}>সংখ্যার অঙ্ক (প্রতি শিক্ষার্থীর জন্য নতুন সংখ্যা)</option></select></div>
        ${sp.kind === 'mcq' ? `<p class="mut">প্রতিটি শিক্ষার্থী এই রূপগুলোর একটি পায়, অপশনের ক্রম এলোমেলো হয়ে। সঠিক উত্তরের পাশের গোল ঘরে দাগ দিন। ৪র্থ অপশন "কোনটিই নয়"/"সবগুলো" হলে সেটা শেষেই থাকে।</p>
          ${sp.variants.map(vHTML).join('')}<div class="row"><button class="btn2" id="t_addv">রূপ যোগ করুন</button><button class="btn2" id="t_aiv">AI দিয়ে আরও রূপ বানান</button></div>`
        : `<div class="card"><label>প্রশ্ন ({চলক} যেখানে সংখ্যা বদলাবে)</label><textarea id="t_stem" rows="3" placeholder="একটি বস্তুর উপর {F} N বল প্রয়োগে বস্তুটি {s} m সরলে কাজ কত?">${esc(sp.stem || '')}</textarea>
          <label>চলক (প্রতি লাইনে একটা)</label><textarea id="t_vars" rows="3" placeholder="F = 2..60\ns = 2..40 step 2\nm = [2, 4, 5]\nW = F*s">${esc((sp.vars || []).map(varLine).join('\n'))}</textarea>
          <p class="mut">"a..b" = ওই সীমার মধ্যে এলোমেলো সংখ্যা, [..] = তালিকা থেকে একটা, অন্য কিছু = আগের চলক দিয়ে সূত্র। সূত্রে + − * / ^ ( ) sqrt sin cos (ডিগ্রি) log চলে।</p>
          <div class="row"><div><label>সঠিক উত্তরের সূত্র</label><input id="t_ans" value="${esc(sp.answer || '')}" placeholder="F*s"></div><div><label>দশমিকের ঘর</label><input id="t_dec" type="number" min="0" max="6" value="${sp.decimals == null ? 2 : sp.decimals}"></div></div>
          <label>ভুল উত্তরের সূত্র (শিক্ষার্থীদের সাধারণ ভুল, প্রতি লাইনে একটা)</label><textarea id="t_wrong" rows="3" placeholder="F+s\n2*F*s">${esc((sp.wrong || []).join('\n'))}</textarea>
          <div class="row"><div><label>এককের সঠিক লেখা</label><input id="t_unit" value="${esc((sp.unit || {}).ok || '')}" placeholder="J  বা  m s<sup>−1</sup>"></div><div><label>শর্ত (ঐচ্ছিক)</label><input id="t_cond" value="${esc(sp.cond || '')}" placeholder="v>u"></div></div>
          <label>এককের ভুল লেখা (ফাঁদ, প্রতি লাইনে একটা)</label><textarea id="t_traps" rows="3" placeholder="j\nJoule\nJOULE">${esc(((sp.unit || {}).traps || []).join('\n'))}</textarea></div>`}
        <div class="card"><div style="display:flex;justify-content:space-between"><b>নমুনা</b><a href="#" id="t_again">আরেকটা দেখান</a></div><div id="t_prev"></div></div>
        <div id="t_msg"></div><button class="big" id="t_save">সেভ করুন</button>`;
      let seed = 1;
      const prev = () => { try { read(); const x = QGEN.sample(sp, 'e' + seed); $('t_prev').innerHTML = `<div>${x.stem}</div><div class="mut">${x.opts.map((o, k) => `(${L[k]}) ${o}${k === x.answer ? ' ✓' : ''}`).join(' &nbsp; ')}</div>`; return true; }
        catch (e) { $('t_prev').innerHTML = `<div class="probs bad">${esc(e.message)}</div>`; return false; } };
      main.querySelectorAll('input,textarea').forEach(el => el.addEventListener('change', prev));
      $('t_again').onclick = ev => { ev.preventDefault(); seed++; prev(); };
      $('t_kind').onchange = () => { read(); const k = $('t_kind').value; if (k === sp.kind) return;
        if (k === 'numeric') Object.assign(sp, { kind: 'numeric', stem: (sp.variants || [{}])[0].stem || '', vars: [], answer: '', wrong: [], unit: { ok: '', traps: [] }, decimals: 2, cond: '' });
        else Object.assign(sp, { kind: 'mcq', variants: [{ stem: strip(sp.stem || ''), opts: ['', '', '', QGEN.NONE], answer: 0 }] });
        render(); };
      if (sp.kind === 'mcq') {
        $('t_addv').onclick = () => { read(); sp.variants.push({ stem: '', opts: ['', '', '', QGEN.NONE], answer: 0 }); render(); };
        main.querySelectorAll('[data-vd]').forEach(a => a.onclick = ev => { ev.preventDefault(); read(); sp.variants.splice(+a.dataset.vd, 1); render(); });
        $('t_aiv').onclick = async () => { read(); if (!S.aiKey) return toast('আগে সেটিংসে AI key (Gemini বা Claude) দিন', 4000);
          const v0 = sp.variants.find(v => v.stem.trim()); if (!v0) return toast('আগে অন্তত একটা প্রশ্ন লিখুন');
          $('t_aiv').disabled = true; const msg = t => $('t_msg').innerHTML = `<p class="mut">${esc(t)}</p>`;
          try { const r = await QAI.run({ key: S.aiKey, variants: Math.max(S.aiVariants || 6, sp.variants.length + 4), onStatus: msg, files: [],
              text: specsText([sp]), instruction: 'এটা একটাই প্রশ্ন (তার কিছু রূপ সহ)। এর থেকে ঠিক একটি ধারণামূলক (mcq) ছাঁচ দিন, দেওয়া রূপগুলো প্রথমে রেখে।' });
            const t = r.specs.find(x => x.kind === 'mcq'); if (!t) throw new Error('AI নতুন রূপ দেয়নি');
            const have = new Set(sp.variants.map(v => strip(v.stem).trim())); t.variants.forEach(v => { if (!have.has(strip(v.stem).trim())) sp.variants.push(v); });
            $('t_msg').innerHTML = ''; render(); toast('নতুন রূপ যোগ হয়েছে, দেখে সেভ করুন', 4000);
          } catch (e) { $('t_msg').innerHTML = `<div class="probs bad">${esc(e.message)}</div>`; $('t_aiv').disabled = false; } };
      }
      $('t_save').onclick = async () => { if (!prev()) return toast('ভুল ঠিক করুন', 3000);
        if (sp.kind === 'mcq') { sp.variants = sp.variants.filter(v => v.stem.trim() && v.opts.filter(o => o.trim()).length >= 2); if (!sp.variants.length) return toast('প্রশ্ন আর অপশন লিখুন'); }
        if (!sp.topic) sp.topic = strip(sp.kind === 'mcq' ? sp.variants[0].stem : sp.stem).slice(0, 30);
        delete sp.needsKey;
        const l = await getQsets(), qq = l.find(x => x.id === id); if (isNew) qq.specs.push(sp); else qq.specs[idx] = sp; await putQsets(l);
        toast('সেভ হয়েছে'); location.hash = '#/qset/' + id; };
      prev();
    };
    const read = () => {
      if (!$('t_topic')) return; sp.topic = $('t_topic').value.trim();
      if (sp.kind === 'mcq') { sp.variants.forEach((v, k) => { v.stem = main.querySelector(`[data-vs="${k}"]`).value.trim(); v.opts = [0, 1, 2, 3].map(o => main.querySelector(`[data-vo="${k}_${o}"]`).value.trim());
        const c = main.querySelector(`[data-va="${k}"]:checked`); v.answer = c ? +c.value : 0; }); return; }
      if (!$('t_stem')) return;
      sp.stem = $('t_stem').value.trim(); sp.answer = $('t_ans').value.trim(); sp.decimals = +$('t_dec').value || 0; sp.cond = $('t_cond').value.trim();
      sp.wrong = $('t_wrong').value.split('\n').map(x => x.trim()).filter(Boolean);
      sp.unit = { ok: $('t_unit').value.trim(), traps: $('t_traps').value.split('\n').map(x => x.trim()).filter(Boolean) };
      sp.vars = $('t_vars').value.split('\n').map(x => x.trim()).filter(Boolean).map(line => {
        const m = line.match(/^([A-Za-z_][A-Za-z_0-9]*)\s*=\s*(.+)$/); if (!m) throw new Error(`চলকের লাইন বোঝা যাচ্ছে না: ${line}`);
        const [, name, rhs] = m, rg = rhs.match(/^(-?[\d.]+)\s*\.\.\s*(-?[\d.]+)(?:\s*step\s*([\d.]+))?$/i), ls = rhs.match(/^\[(.*)\]$/);
        if (rg) return { name, min: +rg[1], max: +rg[2], step: +(rg[3] || 1) };
        if (ls) return { name, list: ls[1].split(',').map(x => +x.trim()).filter(x => !isNaN(x)) };
        return { name, expr: rhs.trim() };
      });
    };
    render();
  });

  // ---------- stock sheet: no exam name, printed in bulk and used for any exam with the same layout ----------
  route(/^\/stock$/, async () => {
    head('সাধারণ OMR শিট প্রিন্ট', '#/settings');
    const C = Object.assign({ nQ: 100, nOpt: 4, rollDigits: S.rollDigits || 6, nSets: 4, codeDigits: 0, lang: S.lang || 'bn' }, S.stock || {});
    const sel = (id, list, v, lab) => `<select id="${id}">${list.map(n => `<option value="${n}" ${n === v ? 'selected' : ''}>${lab(n)}</option>`).join('')}</select>`;
    main.innerHTML = `<div class="row" style="align-items:flex-start"><div style="flex:1 1 300px"><div class="card">
      <p class="mut">পরীক্ষার নাম ছাড়া শিট। একবার অনেক কপি ছাপিয়ে রাখুন, তারপর যেকোনো পরীক্ষায় ব্যবহার করুন। পরীক্ষা বানানোর সময় "OMR শিটে প্রশ্নের ঘর" আর "OMR শিটে সেটের ঘর" এ এখানের সংখ্যাগুলো দিন, আর রোলের ঘর, অপশন ও কোডের ঘর একই রাখুন।</p>
      <div class="row"><div><label>প্রশ্নের ঘর (১–৩০০)</label><input id="k_nQ" type="number" min="1" max="300" value="${C.nQ}"></div><div><label>প্রতি প্রশ্নে অপশন</label>${sel('k_nOpt', [2, 3, 4, 5, 6], C.nOpt, n => n)}</div></div>
      <div class="row"><div><label>রোল নম্বরের ঘর</label>${sel('k_roll', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], C.rollDigits, n => n)}</div><div><label>সেটের ঘর</label>${sel('k_sets', [0, 2, 3, 4, 5, 6], C.nSets, n => n ? n + 'টি' : 'নেই')}</div></div>
      <div class="row"><div><label>কোডের ঘর</label>${sel('k_cd', [0, 1, 2, 3, 4], C.codeDigits, n => n ? n + ' অঙ্ক' : 'নেই')}</div><div><label>অপশনের লেখা</label>${sel('k_lang', ['bn', 'en'], C.lang, l => l === 'bn' ? 'ক খ গ ঘ' : 'A B C D')}</div></div>
      <label>শিটের ধরন</label>${sel('k_mob', [0, 1], C.mobile ? 1 : 0, n => n ? 'মোবাইল নম্বরসহ শিট' : 'সাধারণ শিট')}
      ${twoUpBox('k_two')}
      <p class="mut" id="k_info"></p>
      <button class="big" id="k_go">প্রিন্ট / PDF</button></div></div>
      <div style="flex:1 1 340px"><div class="sheetprev" id="k_prev"></div></div></div>`;
    const read = () => ({ nQ: Math.min(300, Math.max(1, +$('k_nQ').value || 1)), nOpt: +$('k_nOpt').value, rollDigits: +$('k_roll').value, nSets: +$('k_sets').value, codeDigits: +$('k_cd').value, lang: $('k_lang').value, mobile: +$('k_mob').value === 1 });
    const tplC = c => SHEET.paged({ nQ: c.nQ, nOpt: c.nOpt, rollDigits: c.rollDigits, sets: SHEET.LABELS[c.lang].slice(0, c.nSets), codeDigits: c.codeDigits, lang: c.lang, mobile: !!c.mobile });
    const draw = () => { try { const t = tplC(read()); $('k_prev').innerHTML = SHEET.svg(t, design(), { exam: '', page: 0 });
      $('k_info').textContent = t.pages > 1 ? `এই মাপের শিট ${bn(t.pages)} পাতার (প্রতি পাতায় ${bn(t.perPage)}টি প্রশ্ন)।` : ''; } catch (e) { $('k_prev').innerHTML = `<div class="probs bad">${esc(e.message)}</div>`; } };
    main.querySelectorAll('input,select').forEach(x => x.addEventListener('input', draw)); draw();
    $('k_go').onclick = async () => { const c = read(); let t; try { t = tplC(c); } catch (e) { return toast(e.message, 4000); }
      S.stock = c; await DB.setKV('settings', S);
      const two = twoUpOn('k_two'), pg = Array.from({ length: t.pages }, (_, p) => SHEET.svg(t, design(), { exam: '', page: p }));
      printPages(two && t.pages === 1 ? pg.concat(pg) : pg, `OMR_${c.nQ}Q_Blank`, two); };
  });

  // ---------- sheet designer ----------
  route(/^\/design$/, async () => {
    head('OMR শিট ডিজাইন', '#/settings');
    const D = design();
    const prev = { nQ: S.nQ, nOpt: S.nOpt, rollDigits: S.rollDigits, sets: SHEET.LABELS[S.lang].slice(0, S.nSets || 0), codeDigits: S.codeDigits || 0, lang: S.lang };
    const exams = (await DB.all('exams')).sort((a, b) => b.created - a.created);
    main.innerHTML = `<div class="row" style="align-items:flex-start"><div style="flex:1 1 300px">
      <div class="card"><h3>উপরের অংশ</h3>
      <div style="display:flex;gap:10px;align-items:center;background:#f6f9ff;border-radius:8px;padding:8px">${D.logo ? `<img src="${D.logo}" style="width:44px;height:44px;object-fit:contain;border-radius:50%">` : ''}<div class="grow"><b>${esc(D.title)}</b><div class="mut">${esc(D.address)}</div></div></div>
      <p class="mut">নাম, ঠিকানা, জেলা, মোবাইল আর লোগো প্রতিষ্ঠানের নিবন্ধন থেকে নিজে আসে। বদলাতে: <a href="#/register">প্রতিষ্ঠানের তথ্য</a>।</p>
      <label>দ্বিতীয় লাইন (ঐচ্ছিক)</label><input id="d_subtitle" value="${esc(D.subtitle)}" placeholder="যেমন: এইচএসসি ও এডমিশন প্রস্তুতি">
      <label>রং</label><div class="row" id="d_colors">${Object.entries(SHEET.THEMES).map(([k, t]) => `<button class="btn2" data-c="${k}" style="flex:0 0 auto;border:2px solid ${k === D.color ? '#1f4e79' : 'transparent'}"><span style="display:inline-block;width:14px;height:14px;border-radius:50%;background:${t.band};border:1px solid #999;vertical-align:-2px"></span> ${t.name}</button>`).join('')}</div>
      <p class="mut">নীল বা সবুজ রং রাখা হয়নি, কারণ ওই রঙে ছাপা ঘর স্ক্যানারে দাগের মতো দেখায়।</p></div>
      <div class="card"><h3>লেখার ঘর</h3>${Object.entries(SHEET.FIELDS).map(([k, l]) => `<label class="chk" style="color:inherit;font-size:15px"><input type="checkbox" data-f="${k}" ${D.fields.includes(k) ? 'checked' : ''}> ${l}</label>`).join('')}
      <label>আরও ঘর (কমা দিয়ে আলাদা করুন, সব মিলিয়ে সর্বোচ্চ ৬টা)</label><input id="d_extra" value="${esc(D.extra)}" placeholder="যেমন: কলেজ, শাখা"></div>
      <div class="card"><h3>নাম আর নির্দেশনা</h3>
      <div class="row"><div><label>রোলের ঘরের নাম</label><input id="d_rollLabel" value="${esc(D.rollLabel)}"></div><div><label>সেটের ঘরের নাম</label><input id="d_setLabel" value="${esc(D.setLabel)}"></div><div><label>কোডের ঘরের নাম</label><input id="d_codeLabel" value="${esc(D.codeLabel)}"></div></div>
      <label>নির্দেশনা (প্রতি লাইনে একটা)</label><textarea id="d_instructions" style="min-height:120px">${esc(D.instructions)}</textarea>
      <label>নিচের লাইন (ঐচ্ছিক)</label><input id="d_footer" value="${esc(D.footer)}" placeholder="যেমন: সফলতার পথে আমরা"></div>
      <button class="big" id="d_save">ডিজাইন সেভ করুন</button><button class="big btn2" id="d_reset">আগের মতো (ডিফল্ট) করুন</button>
      </div><div style="flex:1 1 340px;position:sticky;top:64px">
      <div class="card"><label style="margin-top:0">কোন পরীক্ষার মাপে দেখাবে</label><select id="d_exam"><option value="">ডিফল্ট সেটিংস</option>${exams.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></div>
      <div class="sheetprev" id="d_prev"></div></div></div>`;
    const cur = Object.assign({}, D);
    let pv = prev, pvLine = 'সাপ্তাহিক পরীক্ষা · বিষয়';
    const read = () => {
      ['subtitle', 'extra', 'rollLabel', 'setLabel', 'codeLabel', 'instructions', 'footer'].forEach(k => cur[k] = $('d_' + k).value);
      cur.fields = [...main.querySelectorAll('[data-f]')].filter(x => x.checked).map(x => x.dataset.f);
    };
    const draw = () => { read(); try { $('d_prev').innerHTML = SHEET.svg(SHEET.paged(pv), cur, { exam: pvLine }); } catch (e) { $('d_prev').innerHTML = `<div class="probs bad">${esc(e.message)}</div>`; } };
    main.querySelectorAll('input,textarea').forEach(x => x.addEventListener('input', draw));
    main.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { cur.color = b.dataset.c; main.querySelectorAll('[data-c]').forEach(x => x.style.borderColor = x === b ? '#1f4e79' : 'transparent'); draw(); });
    $('d_exam').onchange = async () => { const e = exams.find(x => x.id === $('d_exam').value);
      pv = e ? { nQ: e.nQ, nOpt: e.nOpt, rollDigits: e.rollDigits, sets: e.sets, codeDigits: e.codeDigits || 0, lang: e.lang } : prev;
      pvLine = e ? [e.name, e.subject].filter(Boolean).join(' · ') : 'সাপ্তাহিক পরীক্ষা · বিষয়'; draw(); };
    $('d_save').onclick = async () => { read(); S.design = Object.assign({}, cur); await DB.setKV('settings', S); toast('ডিজাইন সেভ হয়েছে'); };
    $('d_reset').onclick = async () => { if (!confirm('ডিজাইন আগের মতো হয়ে যাবে (নাম, ঠিকানা আর লোগো নিবন্ধন থেকেই আসবে)। নিশ্চিত?')) return;
      S.design = Object.assign({}, SHEET.DEFAULT_DESIGN); await DB.setKV('settings', S); go(); };
    draw();
  });

  // ---------- start ----------
  (async () => {
    S = Object.assign({}, DEF, await DB.getKV('settings', {}));
    if (S.inst && S.inst.logo === undefined) S.inst.logo = (S.design || {}).logo || '';
    if (S.smsTpl) delete S.smsTpl;
    // instructions saved with the old informal wording move to the formal one
    if (S.design && S.design.instructions) S.design.instructions = S.design.instructions.replace(/করো(?=[।,\s]|$)/g, 'করুন').replace(/করবে না/g, 'করবেন না').replace(/দেবে না/g, 'দেবেন না');
    if (!S.design) { S.design = Object.assign({}, SHEET.DEFAULT_DESIGN, S.org ? { title: S.org } : {}, S.logo ? { logo: S.logo } : {}, S.color === 'gray' ? { color: 'gray' } : {}); }
    go();
    startSync();
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  })();
  window.APP = { grade };
})();
