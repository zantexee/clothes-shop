// One interface, three homes: the real server (src/worker.js), a claude.ai preview,
// or a static host such as GitHub Pages, where everything stays on the visitor's own device.
const listeners = new Set();
export const state = { ready: false, admin: false, canLogin: false, device: false, settings: {}, products: [], orders: [] };
export const subscribe = f => listeners.add(f);
const emit = () => listeners.forEach(f => f());
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export class StoreError extends Error { constructor(code) { super(code); this.code = code; } }

function server() {
  let v = '';
  const call = async (path, method = 'GET', body) => {
    const blob = body instanceof Blob;
    const r = await fetch('/api/' + path, { method, headers: body ? { 'content-type': blob ? body.type : 'application/json' } : {}, body: blob ? body : body && JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new StoreError(d.error || 'server');
    return d;
  };
  const refresh = async () => {
    const d = await call('state?v=' + v);
    if (d.v === v) return;
    v = d.v;
    Object.assign(state, { orders: [] }, d, { ready: true });
    emit();
  };
  const then = async p => { const r = await p; await refresh(); return r; };
  setInterval(() => document.hidden || refresh().catch(() => {}), 20000);
  document.addEventListener('visibilitychange', () => document.hidden || refresh().catch(() => {}));
  state.canLogin = true;
  return {
    start: refresh,
    login: password => then(call('login', 'POST', { password })),
    logout: () => then(call('logout', 'POST')),
    save: p => then(call('products/' + p.id, 'PUT', p)),
    remove: p => then(call('products/' + p.id, 'DELETE')),
    stock: (p, size, by) => then(call(`products/${p.id}/stock`, 'POST', { size, by })),
    hide: (p, hidden) => then(call(`products/${p.id}/hidden`, 'POST', { hidden })),
    upload: async b => (await call('photo', 'POST', b)).src,
    settings: s => then(call('settings', 'PUT', s)),
    order: o => then(call('orders', 'POST', o)),
    confirm: o => then(call('orders/' + o.id, 'POST')),
    dropOrder: o => then(call('orders/' + o.id, 'DELETE')),
    link: p => `${location.origin}/p/${p.id}`,
  };
}

function preview() {
  let db, assets, queue = Promise.resolve();
  const one = f => queue = queue.catch(() => {}).then(f); // one write at a time
  const rows = s => s.docs.map(d => ({ ...d.data(), id: d.id })).sort((a, b) => b.created - a.created);
  const fresh = async id => { const s = await db.doc('products/' + id).get(); if (!s.exists) throw new StoreError('missing'); return s.data(); };
  const take = (id, size, by) => one(async () => {
    const p = await fresh(id), s = p.sizes.find(x => x.s === size);
    if (!s || s.q + by < 0) throw new StoreError('sold');
    await db.doc('products/' + id).update({ sizes: p.sizes.map(x => x.s === size ? { s: x.s, q: x.q + by } : { ...x }) });
  });
  const clear = async (old, keep = []) => {
    const kept = new Set(keep.flatMap(p => [p.src, p.thumb]));
    for (const s of (old || []).flatMap(p => [p.src, p.thumb])) if (s.startsWith('/_blob/') && !kept.has(s)) await assets.delete(s.slice(7)).catch(() => {});
  };
  return {
    async start() {
      [db, assets] = await Promise.all([claude.use('db'), claude.use('assets')]);
      if (!db) throw new StoreError('signin');
      state.admin = !!assets;
      const fail = e => console.error(e);
      db.collection('products').onSnapshot(s => { state.products = rows(s).filter(p => state.admin || !p.hidden); state.ready = true; emit(); }, fail);
      db.doc('meta/settings').onSnapshot(s => { state.settings = s.exists ? s.data() : {}; emit(); }, fail);
      if (state.admin) db.collection('orders').onSnapshot(s => { state.orders = rows(s); emit(); }, fail);
    },
    save: p => one(async () => {
      const ref = db.doc('products/' + p.id), s = await ref.get(), { id, ...d } = p;
      await ref.set({ ...d, created: s.exists ? s.data().created : Date.now() });
      if (s.exists) await clear(s.data().photos, p.photos);
    }),
    remove: p => one(async () => { await db.doc('products/' + p.id).delete(); await clear(p.photos); }),
    stock: (p, size, by) => take(p.id, size, by),
    hide: (p, hidden) => one(() => db.doc('products/' + p.id).update({ hidden })),
    upload: async b => '/_blob/' + (await assets.upload(b)).id,
    settings: s => one(() => db.doc('meta/settings').set(s)),
    order: async o => { const p = state.products.find(x => x.id === o.product); await db.doc('orders/' + newId()).set({ ...o, title: p.title, price: p.price, status: 'new', created: Date.now() }); },
    confirm: async o => { await take(o.product, o.size, -1); await one(() => db.doc('orders/' + o.id).update({ status: 'done' })); },
    dropOrder: o => one(() => db.doc('orders/' + o.id).delete()),
    link: null,
  };
}

function device() {
  const FILE = 'clothes-shop';
  let box;
  const done = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const table = (name, mode = 'readonly') => box.transaction(name, mode).objectStore(name);
  const put = (name, v) => done(table(name, 'readwrite').put(v));
  const drop = (name, id) => done(table(name, 'readwrite').delete(id));
  const one = (name, id) => done(table(name).get(id));
  const newest = a => a.sort((x, y) => y.created - x.created);
  const refresh = async () => {
    const [products, orders, settings] = await Promise.all([done(table('products').getAll()), done(table('orders').getAll()), one('meta', 'settings')]);
    Object.assign(state, { products: newest(products), orders: newest(orders), settings: settings || {}, ready: true });
    emit();
  };
  const then = async p => { const r = await p; await refresh(); return r; };
  const save = async p => { const old = await one('products', p.id); await put('products', { ...p, created: old?.created || p.created || Date.now() }); };
  const take = async (id, size, by) => {
    const p = await one('products', id), s = p?.sizes.find(x => x.s === size);
    if (!s || s.q + by < 0) throw new StoreError('sold');
    s.q += by;
    await put('products', p);
  };
  Object.assign(state, { admin: true, device: true });
  return {
    async start() {
      const open = indexedDB.open(FILE, 1);
      open.onupgradeneeded = () => ['products', 'orders', 'meta'].forEach(n => open.result.createObjectStore(n, { keyPath: 'id' }));
      box = await done(open);
      navigator.storage?.persist?.().catch(() => {});
      if (!await one('meta', 'started')) { // first visit on this device: start with the examples
        const demo = await (await fetch('samples/samples.json')).json();
        for (const [i, p] of demo.entries()) await save({ ...p, id: newId(), created: Date.now() - i * 1000 });
        await put('meta', { id: 'started' });
      }
      await refresh();
    },
    save: p => then(save(p)),
    remove: p => then(drop('products', p.id)),
    stock: (p, size, by) => then(take(p.id, size, by)),
    hide: (p, hidden) => then((async () => put('products', { ...await one('products', p.id), hidden }))()),
    upload: b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(b); }),
    settings: s => then(put('meta', { ...s, id: 'settings' })),
    order: o => then(put('orders', { ...o, id: newId(), title: state.products.find(p => p.id === o.product).title, price: state.products.find(p => p.id === o.product).price, status: 'new', created: Date.now() })),
    confirm: o => then((async () => { await take(o.product, o.size, -1); await put('orders', { ...o, status: 'done' }); })()),
    dropOrder: o => then(drop('orders', o.id)),
    link: null,
  };
}

export const store = window.claude?.use ? preview() : location.hostname.endsWith('.github.io') || document.querySelector('meta[name="shop-storage"][content="device"]') ? device() : server();
