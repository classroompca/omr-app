// Online account + sync (Firebase): sign in with Google, the institution's data lives in the cloud and on every
// signed-in device (phone, laptop), and the owner can add people (teachers/staff) who see the same data.
// The device's own IndexedDB stays the working copy, so the app keeps working offline; changes go both ways.
(function () {
  'use strict';
  const VER = '11.10.0', CDN = `https://www.gstatic.com/firebasejs/${VER}/`;
  // public web config of the Firebase project (not a secret; access is controlled by the security rules)
  const CONFIG = { apiKey: "AIzaSyCK2fceGCVmd_H279wSDldG3dJCZ2sL62A", authDomain: "omr-checker-463a7.firebaseapp.com", projectId: "omr-checker-463a7", storageBucket: "omr-checker-463a7.firebasestorage.app", messagingSenderId: "309390770657", appId: "1:309390770657:web:45bc9df2685ca6fda6d2a0" };
  const STORES = ['exams', 'results', 'students', 'batches', 'kv'];
  // settings that stay on each device: API keys, the owner-code unlock
  const LOCAL_ONLY = ['aiKey', 'bsKey', 'bsSender', 'pro'];
  const cfg = () => { try { return JSON.parse(localStorage.getItem('omrFbCfg') || 'null') || CONFIG; } catch (e) { return CONFIG; } };

  let F = null, app, auth, db, unsubs = [], queue = [], qTimer = null;
  const st = { ready: false, user: null, org: null, orgId: null, role: null, status: 'off', err: '', last: 0 };
  const listeners = new Set();
  const emit = what => listeners.forEach(f => { try { f(what, st); } catch (e) { console.error(e); } });

  async function load() {
    if (F) return F;
    const [a, au, fs] = await Promise.all(['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js'].map(f => import(CDN + f)));
    F = Object.assign({}, a, au, fs);
    const c = cfg(); app = F.initializeApp(c);
    auth = F.getAuth(app);
    let local; try { local = F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }); } catch (e) { local = undefined; }
    db = F.initializeFirestore(app, Object.assign({ ignoreUndefinedProperties: true }, local ? { localCache: local } : {}));
    if (c.emulator) { F.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); F.connectFirestoreEmulator(db, '127.0.0.1', 8085); }
    return F;
  }
  const orgRef = id => F.doc(db, 'orgs', id);
  const colRef = s => F.collection(db, 'orgs', st.orgId, s);
  const lower = e => String(e || '').trim().toLowerCase();

  // what goes to the cloud: scan photos stay on the device (they are big), device-only settings are left out
  function toCloud(store, v) {
    if (store === 'results' && v) { v = Object.assign({}, v); delete v.img; delete v.imgs; }
    return JSON.parse(JSON.stringify(v));
  }
  function kvToCloud(k, v) {
    if (k === 'settings' && v) { v = Object.assign({}, v); LOCAL_ONLY.forEach(x => delete v[x]); }
    return { v: JSON.parse(JSON.stringify(v === undefined ? null : v)) };
  }

  // ---------- local writes -> cloud ----------
  function onLocal(op) {
    if (!st.orgId || st.applying) return;
    queue.push(op); clearTimeout(qTimer); qTimer = setTimeout(flush, 250);
  }
  async function flush() {
    if (!st.orgId || !queue.length) return;
    const ops = queue.splice(0);
    for (let i = 0; i < ops.length; i += 400) {
      const b = F.writeBatch(db);
      for (const o of ops.slice(i, i + 400)) {
        if (o.t === 'put') b.set(F.doc(colRef(o.s), String(o.v.id)), Object.assign(toCloud(o.s, o.v), { _by: st.user.uid }));
        else if (o.t === 'del') b.delete(F.doc(colRef(o.s), String(o.id)));
        else if (o.t === 'kv') b.set(F.doc(colRef('kv'), o.k), Object.assign(kvToCloud(o.k, o.v), { _by: st.user.uid }));
      }
      b.commit().then(() => { st.last = Date.now(); st.status = 'ok'; emit('saved'); }).catch(e => { st.status = 'error'; st.err = e.message; emit('error'); });
    }
  }
  async function uploadAll() {
    for (const s of ['exams', 'results', 'students', 'batches']) (await DB.raw.all(s)).forEach(v => queue.push({ t: 'put', s, v }));
    for (const k of await DB.raw.kvKeys()) queue.push({ t: 'kv', k, v: await DB.raw.getKV(k) });
    await flush();
  }

  // ---------- cloud -> local ----------
  async function applyRemote(store, changes, full) {
    st.applying = true;
    try {
      if (store === 'kv') {
        for (const c of changes) {
          if (c.type === 'removed') continue;
          let v = c.data.v;
          if (c.id === 'settings' && v) { const cur = await DB.raw.getKV('settings') || {}; LOCAL_ONLY.forEach(x => { if (cur[x] !== undefined) v[x] = cur[x]; }); }
          await DB.raw.setKV(c.id, v);
        }
      } else {
        const keep = full ? new Set(changes.map(c => c.id)) : null;
        for (const c of changes) {
          if (c.type === 'removed') { await DB.raw.del(store, c.id); continue; }
          const v = Object.assign({}, c.data); delete v._by;
          if (store === 'results') { const old = await DB.raw.get(store, c.id); if (old && (old.imgs || old.img)) { v.imgs = old.imgs; v.img = old.img; } }
          await DB.raw.put(store, v);
        }
        if (full) for (const v of await DB.raw.all(store)) if (!keep.has(String(v.id))) await DB.raw.del(store, v.id);
      }
    } finally { st.applying = false; }
  }
  function listen() {
    unsubs.forEach(u => u()); unsubs = [];
    STORES.forEach(s => {
      let first = true;
      unsubs.push(F.onSnapshot(colRef(s), { includeMetadataChanges: false }, async snap => {
        const full = first; first = false;
        const ch = full ? snap.docs.map(d => ({ type: 'added', id: d.id, data: d.data() }))
          : snap.docChanges().filter(c => !c.doc.metadata.hasPendingWrites).map(c => ({ type: c.type, id: c.doc.id, data: c.doc.data() }));
        if (!ch.length && !full) return;
        await applyRemote(s, ch, full);
        st.last = Date.now(); st.status = 'ok'; emit(full ? 'loaded:' + s : 'changed:' + s);
      }, e => { st.status = 'error'; st.err = e.message; emit('error'); }));
    });
    unsubs.push(F.onSnapshot(orgRef(st.orgId), snap => {
      if (!snap.exists()) return;
      st.org = snap.data(); const m = (st.org.members || {})[st.user.uid];
      if (!m) { st.status = 'error'; st.err = 'removed'; emit('removed'); return; }
      st.role = m.role; DB.readOnly = st.role === 'viewer'; emit('org');
    }));
  }

  // ---------- account ----------
  async function joinOrCreate(user, opts) {
    const email = lower(user.email);
    const uref = F.doc(db, 'users', user.uid);
    const u = await F.getDoc(uref);
    let orgId = u.exists() ? u.data().orgId : null;
    // an invitation always wins (a teacher who tried the app alone first and was then added by the owner)
    const inv = await F.getDocs(F.query(F.collection(db, 'orgs'), F.where('invites', 'array-contains', email)));
    if (!inv.empty && inv.docs[0].id !== orgId) orgId = null;
    if (orgId) { try { const o = await F.getDoc(orgRef(orgId)); if (!o.exists() || !(o.data().members || {})[user.uid]) orgId = null; } catch (e) { orgId = null; } }
    let created = false;
    if (!orgId) {
      // invited by someone?
      const q = inv;
      if (!q.empty) {
        const d = q.docs[0], o = d.data(), role = ((o.inviteRoles || {})[email]) || 'viewer';
        const members = Object.assign({}, o.members, { [user.uid]: { email, name: user.displayName || '', role, at: Date.now() } });
        await F.updateDoc(d.ref, { members, invites: (o.invites || []).filter(x => x !== email) });
        orgId = d.id;
      } else {
        orgId = user.uid; created = true;
        const inst = (await DB.raw.getKV('settings') || {}).inst || {};
        await F.setDoc(orgRef(orgId), { name: inst.name || '', owner: user.uid, members: { [user.uid]: { email, name: user.displayName || '', role: 'owner', at: Date.now() } }, invites: [], inviteRoles: {}, created: Date.now() });
      }
      await F.setDoc(uref, { orgId, email });
    }
    st.orgId = orgId;
    const o = (await F.getDoc(orgRef(orgId))).data(); st.org = o; st.role = o.members[user.uid].role; DB.readOnly = st.role === 'viewer';
    // first time on this device: either send this device's data up (new account), or decide what to do with it
    const mark = 'omrSynced:' + orgId + ':' + user.uid;
    if (!localStorage.getItem(mark)) {
      const hasLocal = (await DB.raw.all('exams')).length + (await DB.raw.all('students')).length > 0;
      if (created) await uploadAll();
      else if (hasLocal && st.role !== 'viewer' && opts.mergeLocal && await opts.mergeLocal()) await uploadAll();
      else if (hasLocal && opts.beforeReplace) await opts.beforeReplace();
      localStorage.setItem(mark, '1');
    }
    listen();
  }
  const SYNC = {
    state: st,
    configured: () => !!cfg(),
    on: f => { listeners.add(f); return () => listeners.delete(f); },
    async init(opts) {
      SYNC.opts = opts || {};
      if (!cfg()) { st.ready = true; return; }
      await load();
      DB.hook = onLocal;
      F.onAuthStateChanged(auth, async user => {
        st.user = user; st.ready = true;
        if (!user) { st.orgId = null; st.org = null; st.role = null; DB.readOnly = false; st.status = 'off'; unsubs.forEach(u => u()); unsubs = []; emit('auth'); return; }
        st.status = 'connecting'; emit('auth');
        try { await joinOrCreate(user, SYNC.opts); st.status = 'ok'; emit('org'); }
        catch (e) { console.error(e); st.status = 'error'; st.err = e.message; emit('error'); }
      });
    },
    async signIn() {
      await load(); const p = new F.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
      try { await F.signInWithPopup(auth, p); }
      catch (e) { if (/popup|cancel/i.test(e.code || '') && !/closed-by-user|cancelled/.test(e.code || '')) return F.signInWithRedirect(auth, p); throw e; }
    },
    // test only (Firebase emulator): a fake Google account
    async signInTest(sub, email) { await load(); await F.signInWithCredential(auth, F.GoogleAuthProvider.credential(JSON.stringify({ sub, email, email_verified: true, name: sub }))); },
    async signOut() { if (!F) return; unsubs.forEach(u => u()); unsubs = []; await F.signOut(auth); },
    flush,
    // people (owner only): add by Google email with a role, change role, remove
    async invite(email, role) {
      email = lower(email); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('ইমেইল ঠিক নেই');
      const o = st.org, ir = Object.assign({}, o.inviteRoles, { [email]: role });
      const existing = Object.entries(o.members).find(([, m]) => m.email === email);
      if (existing) return F.updateDoc(orgRef(st.orgId), { members: Object.assign({}, o.members, { [existing[0]]: Object.assign({}, existing[1], { role }) }) });
      await F.updateDoc(orgRef(st.orgId), { invites: [...new Set([...(o.invites || []), email])], inviteRoles: ir });
    },
    async setRole(uid, role) { const o = st.org; await F.updateDoc(orgRef(st.orgId), { members: Object.assign({}, o.members, { [uid]: Object.assign({}, o.members[uid], { role }) }) }); },
    async remove(uidOrEmail) {
      const o = st.org;
      if (o.members[uidOrEmail]) { const m = Object.assign({}, o.members); delete m[uidOrEmail]; return F.updateDoc(orgRef(st.orgId), { members: m }); }
      const ir = Object.assign({}, o.inviteRoles); delete ir[uidOrEmail];
      await F.updateDoc(orgRef(st.orgId), { invites: (o.invites || []).filter(x => x !== uidOrEmail), inviteRoles: ir });
    },
    async rename(name) { if (st.role === 'owner' && st.org && st.org.name !== name) await F.updateDoc(orgRef(st.orgId), { name }); }
  };
  window.SYNC = SYNC;
})();
