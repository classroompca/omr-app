// Local database (IndexedDB) – everything stays on this device. Backup/restore as a JSON file.
(function () {
  'use strict';
  const STORES = ['kv', 'batches', 'students', 'exams', 'results'];
  let dbp;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('omr-app', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('kv');
        d.createObjectStore('batches', { keyPath: 'id' });
        d.createObjectStore('students', { keyPath: 'id' }).createIndex('batch', 'batchId');
        d.createObjectStore('exams', { keyPath: 'id' });
        d.createObjectStore('results', { keyPath: 'id' }).createIndex('exam', 'examId');
      };
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  async function tx(store, mode, fn) {
    const d = await open(), t = d.transaction(store, mode), s = t.objectStore(store);
    const out = await fn(s);
    await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
    return out;
  }
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const DB = {
    uid,
    all: store => tx(store, 'readonly', s => req(s.getAll())),
    get: (store, id) => tx(store, 'readonly', s => req(s.get(id))),
    put: (store, v) => tx(store, 'readwrite', s => req(s.put(v))),
    putMany: (store, list) => tx(store, 'readwrite', s => Promise.all(list.map(v => req(s.put(v))))),
    del: (store, id) => tx(store, 'readwrite', s => req(s.delete(id))),
    by: (store, index, val) => tx(store, 'readonly', s => req(s.index(index).getAll(val))),
    getKV: (k, def) => tx('kv', 'readonly', s => req(s.get(k))).then(v => v === undefined ? def : v),
    setKV: (k, v) => tx('kv', 'readwrite', s => req(s.put(v, k))),
    async exportAll() {
      const out = { app: 'omr-app', v: 1, at: new Date().toISOString() };
      for (const st of STORES) {
        if (st === 'kv') { out.kv = {}; const d = await open(); const t = d.transaction('kv').objectStore('kv');
          const keys = await req(t.getAllKeys()), vals = await req(d.transaction('kv').objectStore('kv').getAll());
          keys.forEach((k, i) => out.kv[k] = vals[i]);
          // the AI key stays on this device only, never in a backup file
          if (out.kv.settings) out.kv.settings = Object.assign({}, out.kv.settings, { aiKey: '', bsKey: '', bsSender: '' }); }
        else out[st] = await DB.all(st);
      }
      return out;
    },
    async importAll(data) {
      if (!data || data.app !== 'omr-app') throw new Error('এটা এই অ্যাপের ব্যাকআপ ফাইল নয়');
      for (const st of STORES) {
        await tx(st, 'readwrite', s => req(s.clear()));
        if (st === 'kv') { for (const k in data.kv || {}) await DB.setKV(k, data.kv[k]); }
        else await DB.putMany(st, data[st] || []);
      }
    }
  };
  window.DB = DB;
})();
