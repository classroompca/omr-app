// Per-student question papers: every student gets the same question TYPE at each position,
// but different numbers, so no two papers share a question and marking stays fair.
// A template = { id, topic, gen(R) -> { stem, value, unit, wrongValues } }; options are built from unit-notation traps.
(function (root) {
  'use strict';
  // seeded random, so a student's paper can always be rebuilt from (exam seed, roll)
  function rng(seed) {
    let a = 0; for (const ch of String(seed)) a = (Math.imul(a ^ ch.charCodeAt(0), 2654435761) + 0x9e3779b9) >>> 0;
    return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  const R = r => ({ r, int: (a, b) => a + Math.floor(r() * (b - a + 1)), pick: arr => arr[Math.floor(r() * arr.length)], shuffle: arr => { const x = arr.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; } });
  const fmt = n => { const v = Math.round(n * 1000) / 1000; return String(v); };
  const NONE = 'কোনটিই নয়';

  // Units: the correct SI way to write each one, and the usual wrong ways (each is a "trap").
  const sup = s => `<sup>${s}</sup>`;
  const U = {
    J: { ok: 'J', traps: ['j', 'Joule', 'JOULE'], nospace: true },
    W: { ok: 'W', traps: ['w', 'Watt', 'WATT'], nospace: true },
    N: { ok: 'N', traps: ['n', 'Newton', 'NEWTON'], nospace: true },
    Pa: { ok: 'Pa', traps: ['pa', 'PA', 'Pascal'], nospace: true },
    V: { ok: 'V', traps: ['v', 'Volt', 'VOLT'], nospace: true },
    mol: { ok: 'mol', traps: ['Mol', 'MOL', 'M'], nospace: true },
    ms1: { ok: `m s${sup('−1')}`, traps: [`ms${sup('−1')}`, `M s${sup('−1')}`, `m s${sup('1')}`, `m.s${sup('−1')}`] },
    ms2: { ok: `m s${sup('−2')}`, traps: [`ms${sup('−2')}`, `m s${sup('2')}`, `m s${sup('−1')}`, `M s${sup('−2')}`] },
    kgm3: { ok: `kg m${sup('−3')}`, traps: [`Kg m${sup('−3')}`, `kg m${sup('3')}`, `kgm${sup('−3')}`, `KG m${sup('−3')}`] },
    kgms: { ok: `kg m s${sup('−1')}`, traps: [`kg ms${sup('−1')}`, `Kg m s${sup('−1')}`, `kg m s`, `kgm s${sup('−1')}`] }
  };
  const write = (v, u) => `${v} ${u}`;

  // Build the 4 options. In 3 of 4 questions the correct answer is among them; otherwise only traps are and "none" is right, so every option letter is the answer about equally often.
  function options(Rn, value, unit, wrongValues) {
    const u = typeof unit === 'string' ? (U[unit] || { ok: unit, traps: [] }) : unit, v = fmt(value);
    // no unit traps (unitless answer, or a unit the teacher gave no traps for): the wrong options are wrong values only
    if (!u.traps || !u.traps.length) {
      const ws = Rn.shuffle([...new Set(wrongValues.map(fmt))].filter(x => x !== v)).slice(0, 3);
      const w = x => u.ok ? write(x, u.ok) : x;
      let three, answer;
      if (Rn.r() >= 0.25 || ws.length < 3) { three = Rn.shuffle([w(v)].concat(ws.slice(0, 2))); answer = three.indexOf(w(v)); }
      else { three = ws.map(w); answer = 3; }
      return { opts: three.concat(NONE), answer };
    }
    const wv = fmt(Rn.pick(wrongValues));
    const trapList = Rn.shuffle(u.traps.map(t => write(v, t)).concat(u.nospace ? [`${v}${u.ok}`] : []));
    const correct = write(v, u.ok), wrongProper = write(wv, u.ok);
    let three, answer;
    if (Rn.r() >= 0.25) { three = Rn.shuffle([correct, trapList[0], wrongProper]); answer = three.indexOf(correct); }
    else { three = Rn.shuffle([trapList[0], trapList[1], wrongProper]); answer = 3; }
    return { opts: three.concat(NONE), answer };
  }

  const TEMPLATES = [
    { id: 'work', topic: 'কাজ', gen: Rn => { const F = Rn.int(2, 60), s = Rn.int(2, 40);
      return { key: `${F}|${s}`, stem: `একটি বস্তুর উপর ${F} N বল প্রয়োগ করায় বলের দিকে বস্তুটির ${s} m সরণ হলো। কৃতকাজের মান ও একক সঠিকভাবে লেখা কোনটি?`, value: F * s, unit: 'J', wrong: [F + s, F * s * 2, F * s / 2].filter(x => x !== F * s) }; } },
    { id: 'power', topic: 'ক্ষমতা', gen: Rn => { const t = Rn.int(2, 40), P = Rn.int(5, 90) * 5, W = P * t;
      return { key: `${W}|${t}`, stem: `একটি মোটর ${t} s সময়ে ${W} J কাজ করে। মোটরটির ক্ষমতা কোনটি?`, value: P, unit: 'W', wrong: [W * t, P * 2, W - t].filter(x => x !== P) }; } },
    { id: 'ke', topic: 'গতিশক্তি', gen: Rn => { const m = Rn.int(2, 40), v = Rn.int(2, 30);
      return { key: `${m}|${v}`, stem: `${m} kg ভরের একটি বস্তু ${v} m s<sup>−1</sup> বেগে চলছে। বস্তুটির গতিশক্তি কোনটি?`, value: m * v * v / 2, unit: 'J', wrong: [m * v * v, m * v / 2, m * v].filter(x => x !== m * v * v / 2) }; } },
    { id: 'speed', topic: 'দ্রুতি', gen: Rn => { const t = Rn.int(4, 60), v = Rn.int(2, 40), s = v * t;
      return { key: `${s}|${t}`, stem: `একজন সাইকেল আরোহী সুষম দ্রুতিতে ${t} s এ ${s} m পথ অতিক্রম করে। তার দ্রুতি কোনটি?`, value: v, unit: 'ms1', wrong: [s * t, v * 2, s - t].filter(x => x !== v) }; } },
    { id: 'density', topic: 'ঘনত্ব', gen: Rn => { const V = Rn.pick([0.2, 0.25, 0.5, 2, 4, 5]), d = Rn.int(10, 999), m = Math.round(d * V * 100) / 100;
      return { key: `${m}|${V}`, stem: `কোনো বস্তুর ভর ${m} kg এবং আয়তন ${V} m<sup>3</sup>। বস্তুটির উপাদানের ঘনত্ব কোনটি?`, value: d, unit: 'kgm3', wrong: [Math.round(m * V * 100) / 100, Math.round(V / m * 10000) / 10000, d * 10].filter(x => x !== d) }; } },
    { id: 'pressure', topic: 'চাপ', gen: Rn => { const A = Rn.pick([0.5, 2, 4, 5, 10, 0.25]), p = Rn.int(4, 250) * 10, F = Math.round(p * A * 100) / 100;
      return { key: `${F}|${A}`, stem: `${A} m<sup>2</sup> ক্ষেত্রফলের একটি তলের উপর লম্বভাবে ${F} N বল ক্রিয়া করে। তলে প্রযুক্ত চাপ কোনটি?`, value: p, unit: 'Pa', wrong: [Math.round(F * A * 100) / 100, p / 10, p + A].filter(x => x !== p) }; } },
    { id: 'momentum', topic: 'ভরবেগ', gen: Rn => { const m = Rn.int(2, 80), v = Rn.int(2, 25);
      return { key: `${m}|${v}`, stem: `${m} kg ভরের একটি বস্তু ${v} m s<sup>−1</sup> বেগে চলছে। বস্তুটির ভরবেগ কোনটি?`, value: m * v, unit: 'kgms', wrong: [m + v, m * v * v / 2, m * v * 2].filter(x => x !== m * v) }; } },
    { id: 'accel', topic: 'ত্বরণ', gen: Rn => { const t = Rn.int(2, 20), a = Rn.int(1, 12), u = Rn.int(0, 30), v = u + a * t;
      return { key: `${u}|${v}|${t}`, stem: `একটি গাড়ির বেগ ${t} s এ ${u} m s<sup>−1</sup> থেকে বেড়ে ${v} m s<sup>−1</sup> হলো। গাড়িটির সুষম ত্বরণ কোনটি?`, value: a, unit: 'ms2', wrong: [Math.round((u + v) / t * 100) / 100, v - u, a * 2].filter(x => x !== a) }; } },
    { id: 'ohm', topic: 'ওহমের সূত্র', gen: Rn => { const I = Rn.pick([0.5, 1, 1.5, 2, 2.5, 3, 4, 5]), Rr = Rn.int(2, 300), V = I * Rr;
      return { key: `${I}|${Rr}`, stem: `${Rr} Ω রোধের একটি পরিবাহীর মধ্য দিয়ে ${I} A তড়িৎ প্রবাহিত হচ্ছে। পরিবাহীর দুই প্রান্তের বিভব পার্থক্য কোনটি?`, value: V, unit: 'V', wrong: [Math.round(Rr / I * 100) / 100, I + Rr, V * 2].filter(x => x !== V) }; } },
    { id: 'mole', topic: 'মোল সংখ্যা', gen: Rn => { const c = Rn.pick([['H<sub>2</sub>O', 18], ['CO<sub>2</sub>', 44], ['NaCl', 58.5], ['CaCO<sub>3</sub>', 100], ['NaOH', 40], ['H<sub>2</sub>SO<sub>4</sub>', 98], ['O<sub>2</sub>', 32], ['NH<sub>3</sub>', 17]]), n = Rn.int(1, 200) / 20, m = Math.round(c[1] * n * 100) / 100;
      return { key: `${c[0]}|${n}`, stem: `${m} g ${c[0]} এ কত মোল ${c[0]} আছে? (${c[0]} এর আণবিক ভর ${c[1]} g mol<sup>−1</sup>)`, value: n, unit: 'mol', wrong: [Math.round(m * c[1] * 100) / 100, n * 2, Math.round(c[1] / m * 1000) / 1000].filter(x => x !== n) }; } }
  ];

  // Papers for a list of students. Position i always uses template (i mod T). Within one position no two
  // students get the same numbers; within one paper a repeated type also gets new numbers.
  function makePapers({ seed, students, nQ, templates }) {
    const T = templates || TEMPLATES, used = Array.from({ length: nQ }, () => new Set());
    const warn = [];
    const papers = students.map(st => {
      const Rn = R(rng(seed + '|' + st.roll)), mine = new Set(), qs = [];
      for (let i = 0; i < nQ; i++) {
        const tp = T[i % T.length];
        let g, tries = 0;
        do { g = tp.gen(Rn); tries++; } while ((used[i].has(g.key) || mine.has(tp.id + g.key)) && tries < 400);
        if (tries >= 400) warn.push(tp.kind === 'mcq' ? `প্রশ্ন ${i + 1} (${tp.topic}): রূপ কম, তাই কয়েকজন একই প্রশ্ন পাবে (অপশন এলোমেলো)` : `প্রশ্ন ${i + 1} (${tp.topic}): এত শিক্ষার্থীর জন্য যথেষ্ট আলাদা সংখ্যা নেই`);
        used[i].add(g.key); mine.add(tp.id + g.key);
        const o = g.opts ? { opts: g.opts, answer: g.answer } : options(Rn, g.value, g.unit, g.wrong.length ? g.wrong : [g.value * 2]);
        qs.push({ n: i + 1, type: tp.id, topic: tp.topic, stem: g.stem, opts: o.opts, answer: o.answer });
      }
      return { roll: st.roll, name: st.name, qs, key: qs.map(q => q.answer) };
    });
    return { papers, warn: [...new Set(warn)] };
  }

  // ---------- templates written by a teacher or by AI (plain JSON, never code) ----------
  // numeric: { kind:'numeric', topic, stem:'... {F} N ... {s} m ...', vars:[{name,min,max,step}|{name,list:[..]}|{name,expr}],
  //            answer:'F*s', wrong:['F+s','2*F*s'], unit:{ok:'J', traps:['j','Joule']}, cond:'' }
  // mcq:     { kind:'mcq', topic, variants:[{stem, opts:[4], answer:0-3}], fixLast:true }  (one question, several versions)
  // A tiny arithmetic parser: numbers, variable names, + - * / ^ ( ), and a few math functions. Nothing else runs.
  const FN = { sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil, sin: x => Math.sin(x * Math.PI / 180), cos: x => Math.cos(x * Math.PI / 180), tan: x => Math.tan(x * Math.PI / 180), log: Math.log10, ln: Math.log, min: Math.min, max: Math.max, pow: Math.pow };
  function parseExpr(src) {
    const toks = String(src).replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[A-Za-z_][A-Za-z_0-9]*|\*\*|<=|>=|==|!=|&&|\|\||[-+*/^(),<>]|\S/g) || [];
    let i = 0; const peek = () => toks[i], take = t => { if (toks[i] !== t) throw new Error(`"${src}": ${t} দরকার`); i++; };
    function prim() {
      const t = toks[i++];
      if (t == null) throw new Error(`"${src}" অসম্পূর্ণ`);
      if (/^[\d.]/.test(t)) { const v = +t; return () => v; }
      if (t === '(') { const e = add(); take(')'); return e; }
      if (t === '-') { const e = pow(); return env => -e(env); }
      if (t === '+') return pow();
      if (/^[A-Za-z_]/.test(t)) {
        if (t === 'pi') return () => Math.PI;
        if (peek() === '(') { const f = FN[t]; if (!f) throw new Error(`অজানা ফাংশন ${t}`); i++; const args = [add()]; while (peek() === ',') { i++; args.push(add()); } take(')'); return env => f(...args.map(a => a(env))); }
        return env => { if (!(t in env)) throw new Error(`অজানা চলক ${t}`); return env[t]; };
      }
      throw new Error(`"${src}" এ ভুল চিহ্ন ${t}`);
    }
    function pow() { const b = prim(); if (peek() === '^' || peek() === '**') { i++; const e = pow(); return env => Math.pow(b(env), e(env)); } return b; }
    function mul() { let a = pow(); while (peek() === '*' || peek() === '/') { const op = toks[i++], b = pow(), x = a; a = op === '*' ? env => x(env) * b(env) : env => x(env) / b(env); } return a; }
    function add() { let a = mul(); while (peek() === '+' || peek() === '-') { const op = toks[i++], b = mul(), x = a; a = op === '+' ? env => x(env) + b(env) : env => x(env) - b(env); } return a; }
    const CMP = { '<': (a, b) => a < b, '>': (a, b) => a > b, '<=': (a, b) => a <= b, '>=': (a, b) => a >= b, '==': (a, b) => Math.abs(a - b) < 1e-9, '!=': (a, b) => Math.abs(a - b) >= 1e-9 };
    function cmp() { const a = add(); if (CMP[peek()]) { const f = CMP[toks[i++]], b = add(); return env => f(a(env), b(env)) ? 1 : 0; } return a; }
    function and() { let a = cmp(); while (peek() === '&&') { i++; const b = cmp(), x = a; a = env => x(env) && b(env) ? 1 : 0; } return a; }
    function or() { let a = and(); while (peek() === '||') { i++; const b = and(), x = a; a = env => x(env) || b(env) ? 1 : 0; } return a; }
    const e = or(); if (i < toks.length) throw new Error(`"${src}" এ বাড়তি ${toks[i]}`); return e;
  }
  const r6 = x => Math.round(x * 1e6) / 1e6;
  // keep only harmless formatting from teacher/AI text: sub, sup, b, i, br
  function clean(t) {
    return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      .replace(/&lt;(\/?)(sub|sup|b|i)&gt;/gi, '<$1$2>').replace(/&lt;br\s*\/?&gt;/gi, '<br>');
  }
  function compile(spec, idx) {
    const id = 'c' + idx, topic = String(spec.topic || ('প্রশ্ন ' + (idx + 1)));
    if (spec.kind === 'mcq') {
      const vs = (spec.variants || []).filter(v => v && v.stem && Array.isArray(v.opts) && v.opts.length >= 2 && v.answer >= 0 && v.answer < v.opts.length);
      if (!vs.length) throw new Error(`${topic}: কোনো প্রশ্ন নেই`);
      return { id, topic, kind: 'mcq', gen: Rn => {
        const k = Math.floor(Rn.r() * vs.length), v = vs[k], n = Math.min(4, v.opts.length);
        let order = Array.from({ length: n }, (_, j) => j);
        const fix = spec.fixLast !== false && n === 4 && /(কোনটিই|সবগুলো|সবকটি|উভয়|none|all of)/i.test(String(v.opts[3]));
        order = fix ? Rn.shuffle(order.slice(0, 3)).concat(3) : Rn.shuffle(order);
        while (order.length < 4) order.push(-1);
        return { key: k + '|' + order.join(''), stem: clean(v.stem), opts: order.map(j => j < 0 ? NONE : clean(v.opts[j])), answer: order.indexOf(v.answer) };
      } };
    }
    const vars = (spec.vars || []).map(v => Object.assign({}, v, v.expr != null && v.expr !== '' ? { f: parseExpr(v.expr) } : {}));
    const ans = parseExpr(spec.answer), wrongs = (spec.wrong || []).filter(Boolean).map(parseExpr), cond = spec.cond ? parseExpr(spec.cond) : null;
    const unit = spec.unit && typeof spec.unit === 'object' ? { ok: clean(spec.unit.ok || ''), traps: (spec.unit.traps || []).filter(Boolean).map(clean), nospace: !!spec.unit.ok && !/\s|<sup>/.test(spec.unit.ok) }
      : { ok: clean(spec.unit || ''), traps: [] };
    const rnd = vars.filter(v => !v.f).map(v => v.name);
    const gen = Rn => {
      for (let t = 0; t < 200; t++) {
        const env = {};
        for (const v of vars) {
          if (v.f) env[v.name] = r6(v.f(env));
          else if (Array.isArray(v.list) && v.list.length) env[v.name] = +Rn.pick(v.list);
          else { const st = +v.step || 1, lo = +v.min, hi = +v.max, n = Math.max(0, Math.floor((hi - lo) / st + 1e-9)); env[v.name] = r6(lo + Rn.int(0, n) * st); }
        }
        if (cond && !cond(env)) continue;
        const value = r6(ans(env)); if (!isFinite(value)) continue;
        const dec = spec.decimals != null ? +spec.decimals : 3, rd = x => Math.round(x * Math.pow(10, dec)) / Math.pow(10, dec);
        const wrong = wrongs.map(w => rd(w(env))).filter(x => isFinite(x) && x !== rd(value));
        const stem = clean(spec.stem).replace(/\{([A-Za-z_][A-Za-z_0-9]*)\}/g, (m, k) => k in env ? fmt(env[k]) : m);
        return { key: rnd.map(k => env[k]).join('|'), stem, value: rd(value), unit, wrong: wrong.length ? wrong : [rd(value * 2), rd(value / 2), rd(value + 1)] };
      }
      throw new Error(`${topic}: শর্ত মেলে এমন সংখ্যা পাওয়া যাচ্ছে না`);
    };
    return { id, topic, kind: 'numeric', gen };
  }
  // check every template once, and give a sample question for the editor
  function sample(spec, seed) {
    const tp = compile(spec, 0), Rn = R(rng(seed || String(Math.random()))), g = tp.gen(Rn);
    const o = g.opts ? { opts: g.opts, answer: g.answer } : options(Rn, g.value, g.unit, g.wrong);
    return { stem: g.stem, opts: o.opts, answer: o.answer };
  }
  const compileAll = specs => specs.map(compile);

  root.QGEN = { TEMPLATES, makePapers, NONE, compile, compileAll, sample, parseExpr, clean };
})(typeof window !== 'undefined' ? window : globalThis);
