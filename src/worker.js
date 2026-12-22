// The whole back end: product data in D1, photos in KV, one password for the admin.
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const DAYS = 60;

async function hmac(key, text) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(text)));
}
// Comparing digests of equal length hides how much of a guess was right.
async function same(a, b, key) {
  const [x, y] = await Promise.all([hmac(key, 'cmp' + a), hmac(key, 'cmp' + b)]);
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return d === 0;
}
async function isAdmin(req, env) {
  const [, until, sig] = (req.headers.get('cookie') || '').match(/(?:^|;\s*)shop=(\d+)\.([0-9a-f]{64})/) || [];
  return !!until && +until > Date.now() && await same(sig, await hmac(env.ADMIN_PASSWORD, until), env.ADMIN_PASSWORD);
}

let ready;
const setup = db => ready ||= db.batch([
  'CREATE TABLE IF NOT EXISTS products(id TEXT PRIMARY KEY, data TEXT NOT NULL, created INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS stock(product TEXT NOT NULL, size TEXT NOT NULL, pos INTEGER NOT NULL, qty INTEGER NOT NULL, PRIMARY KEY(product,size))',
  'CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, data TEXT NOT NULL, status TEXT NOT NULL, created INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL)',
  'CREATE TABLE IF NOT EXISTS attempts(who TEXT NOT NULL, at INTEGER NOT NULL)',
  "INSERT OR IGNORE INTO meta VALUES('version','1')", "INSERT OR IGNORE INTO meta VALUES('settings','{}')",
].map(s => db.prepare(s))).catch(e => { ready = null; throw e; });

const bump = db => db.prepare("UPDATE meta SET v=CAST(v AS INTEGER)+1 WHERE k='version'");

// At most `max` tries per person in 15 minutes.
async function allowed(req, env, kind, max) {
  const who = kind + ':' + (req.headers.get('cf-connecting-ip') || 'local'), now = Date.now();
  const [, , r] = await env.DB.batch([
    env.DB.prepare('DELETE FROM attempts WHERE at<?').bind(now - 9e5),
    env.DB.prepare('INSERT INTO attempts VALUES(?,?)').bind(who, now),
    env.DB.prepare('SELECT COUNT(*) n FROM attempts WHERE who=?').bind(who)]);
  return r.results[0].n <= max;
}

async function readProducts(env, admin, id) {
  const where = id ? ' WHERE id=?' : '', q = env.DB.prepare('SELECT * FROM products' + where + ' ORDER BY created DESC');
  const s = env.DB.prepare('SELECT * FROM stock' + (id ? ' WHERE product=?' : '') + ' ORDER BY product,pos');
  const [p, st] = await env.DB.batch(id ? [q.bind(id), s.bind(id)] : [q, s]);
  const by = {};
  for (const r of st.results) (by[r.product] ||= []).push({ s: r.size, q: r.qty });
  return p.results.map(r => ({ ...JSON.parse(r.data), id: r.id, created: r.created, sizes: by[r.id] || [] })).filter(p => admin || !p.hidden);
}

const okId = s => /^[a-z0-9]{4,40}$/.test(s || '');
const text = (v, n) => String(v ?? '').trim().slice(0, n);
const okSrc = s => /^(\/img\/[a-z0-9]{4,40}|samples\/[a-z0-9-]+\.jpg)$/.test(s || '');

async function api(req, env, url) {
  const path = url.pathname.slice(5), m = req.method, db = env.DB;
  if (m !== 'GET' && req.headers.get('origin') !== url.origin) return json({ error: 'origin' }, 403);
  if (!env.ADMIN_PASSWORD) return json({ error: 'setup', message: 'Set the ADMIN_PASSWORD secret.' }, 500);
  await setup(db);
  const admin = await isAdmin(req, env);

  if (path === 'state' && m === 'GET') {
    const meta = Object.fromEntries((await db.prepare('SELECT * FROM meta').all()).results.map(r => [r.k, r.v]));
    const v = meta.version + (admin ? 'a' : 'p');
    if (url.searchParams.get('v') === v) return json({ v });
    const out = { v, admin, settings: JSON.parse(meta.settings), products: await readProducts(env, admin) };
    if (admin) out.orders = (await db.prepare('SELECT * FROM orders ORDER BY created DESC LIMIT 300').all()).results.map(r => ({ ...JSON.parse(r.data), id: r.id, status: r.status, created: r.created }));
    return json(out);
  }
  if (path === 'login' && m === 'POST') {
    if (!await allowed(req, env, 'login', 10)) return json({ error: 'wait' }, 429);
    const { password } = await req.json();
    if (!await same(String(password), env.ADMIN_PASSWORD, env.ADMIN_PASSWORD)) return json({ error: 'password' }, 401);
    const until = String(Date.now() + DAYS * 864e5);
    const secure = url.protocol === 'https:' ? '; Secure' : '';
    return json({ ok: 1 }, 200, { 'set-cookie': `shop=${until}.${await hmac(env.ADMIN_PASSWORD, until)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${DAYS * 86400}${secure}` });
  }
  if (path === 'logout' && m === 'POST') return json({ ok: 1 }, 200, { 'set-cookie': 'shop=; Path=/; HttpOnly; Max-Age=0' });

  if (path === 'orders' && m === 'POST') {
    if (!await allowed(req, env, 'order', 20)) return json({ error: 'wait' }, 429);
    const b = await req.json(), [p] = okId(b.product) ? await readProducts(env, false, b.product) : [];
    const o = { product: b.product, title: p?.title, price: p?.price, size: text(b.size, 20), name: text(b.name, 80), phone: text(b.phone, 30), note: text(b.note, 500) };
    if (!p || !o.name || o.phone.replace(/\D/g, '').length < 7) return json({ error: 'invalid' }, 400);
    if (!p.sizes.some(s => s.s === o.size && s.q > 0)) return json({ error: 'sold' }, 409);
    await db.batch([db.prepare('INSERT INTO orders VALUES(?,?,?,?)').bind(crypto.randomUUID().replaceAll('-', ''), JSON.stringify(o), 'new', Date.now()), bump(db)]);
    return json({ ok: 1 });
  }

  if (!admin) return json({ error: 'login' }, 401);

  if (path === 'photo' && m === 'POST') {
    const type = req.headers.get('content-type');
    if (type !== 'image/jpeg') return json({ error: 'type' }, 415);
    const body = await req.arrayBuffer();
    if (body.byteLength > 3e6) return json({ error: 'size' }, 413);
    const id = crypto.randomUUID().replaceAll('-', '');
    await env.PHOTOS.put(id, body);
    return json({ src: '/img/' + id });
  }
  if (path === 'settings' && m === 'PUT') {
    const b = await req.json();
    await db.batch([db.prepare("UPDATE meta SET v=? WHERE k='settings'").bind(JSON.stringify({ name: text(b.name, 40), phone: text(b.phone, 30), whatsapp: text(b.whatsapp, 30), about: text(b.about, 300) })), bump(db)]);
    return json({ ok: 1 });
  }
  const [kind, id, sub] = path.split('/');
  if (kind === 'products' && okId(id)) {
    if (sub === 'stock' && m === 'POST') {
      const { size, by } = await req.json();
      if (!Number.isInteger(by)) return json({ error: 'invalid' }, 400);
      await db.batch([db.prepare('UPDATE stock SET qty=MIN(999,MAX(0,qty+?)) WHERE product=? AND size=?').bind(by, id, String(size)), bump(db)]);
      return json({ ok: 1 });
    }
    if (sub === 'hidden' && m === 'POST') {
      const { hidden } = await req.json();
      await db.batch([db.prepare("UPDATE products SET data=json_set(data,'$.hidden',json(?)) WHERE id=?").bind(hidden ? 'true' : 'false', id), bump(db)]);
      return json({ ok: 1 });
    }
    const [old] = await readProducts(env, true, id);
    const drop = keep => Promise.all((old?.photos || []).flatMap(p => [p.src, p.thumb]).filter(s => s?.startsWith('/img/') && !keep.has(s)).map(s => env.PHOTOS.delete(s.slice(5))));
    if (m === 'PUT') {
      const b = await req.json(), data = { title: text(b.title, 100), price: Math.max(0, Math.min(1e6, +b.price || 0)), category: text(b.category, 20), condition: text(b.condition, 20), about: text(b.about, 1500), hidden: !!b.hidden, demo: !!b.demo,
        photos: (b.photos || []).slice(0, 4).filter(p => okSrc(p.src) && okSrc(p.thumb)).map(p => ({ src: p.src, thumb: p.thumb })) };
      if (!data.title || !data.photos.length) return json({ error: 'invalid' }, 400);
      const sizes = (b.sizes || []).slice(0, 40);
      await db.batch([
        db.prepare('INSERT INTO products VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').bind(id, JSON.stringify(data), Date.now()),
        db.prepare('DELETE FROM stock WHERE product=?').bind(id),
        ...sizes.map((s, i) => db.prepare('INSERT OR REPLACE INTO stock VALUES(?,?,?,?)').bind(id, text(s.s, 20), i, Math.max(0, Math.min(999, s.q | 0)))),
        bump(db)]);
      await drop(new Set(data.photos.flatMap(p => [p.src, p.thumb])));
      return json({ ok: 1 });
    }
    if (m === 'DELETE') {
      await db.batch([db.prepare('DELETE FROM products WHERE id=?').bind(id), db.prepare('DELETE FROM stock WHERE product=?').bind(id), bump(db)]);
      await drop(new Set());
      return json({ ok: 1 });
    }
  }
  if (kind === 'orders' && okId(id)) {
    if (m === 'DELETE') { await db.batch([db.prepare('DELETE FROM orders WHERE id=?').bind(id), bump(db)]); return json({ ok: 1 }); }
    if (m === 'POST') { // confirm: takes one from stock, once, and only if one is left
      const r = await db.prepare('SELECT * FROM orders WHERE id=?').bind(id).first();
      if (!r) return json({ error: 'missing' }, 404);
      const o = JSON.parse(r.data);
      const [took] = await db.batch([
        db.prepare("UPDATE stock SET qty=qty-1 WHERE product=?1 AND size=?2 AND qty>0 AND EXISTS(SELECT 1 FROM orders WHERE id=?3 AND status='new')").bind(o.product, o.size, id),
        db.prepare("UPDATE orders SET status='done' WHERE id=? AND changes()>0").bind(id), bump(db)]);
      return took.meta.changes ? json({ ok: 1 }) : json({ error: 'sold' }, 409);
    }
  }
  return json({ error: 'missing' }, 404);
}

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (url.pathname.startsWith('/api/')) return await api(req, env, url);
      if (url.pathname.startsWith('/img/')) {
        const body = await env.PHOTOS.get(url.pathname.slice(5), 'stream');
        return body ? new Response(body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } }) : new Response('Not found', { status: 404 });
      }
      // /p/<id> is the link to share: WhatsApp, Facebook and TikTok messages show the photo, name and price.
      if (url.pathname.startsWith('/p/') && env.ADMIN_PASSWORD) {
        await setup(env.DB);
        const id = url.pathname.slice(3), [p] = okId(id) ? await readProducts(env, false, id) : [];
        if (!p) return Response.redirect(url.origin + '/', 302);
        const img = url.origin + '/' + p.photos[0].src.replace(/^\//, ''), title = esc(`${p.title} · ${p.price} lei`);
        return new Response(`<!DOCTYPE html><html lang="ro"><meta charset="utf-8"><title>${title}</title><meta property="og:title" content="${title}"><meta property="og:description" content="${esc(p.about || p.title)}"><meta property="og:image" content="${esc(img)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="1500"><meta name="twitter:card" content="summary_large_image"><meta http-equiv="refresh" content="0;url=/#p-${id}"><a href="/#p-${id}">${title}</a></html>`, { headers: { 'content-type': 'text/html; charset=utf-8' } });
      }
      return new Response('Not found', { status: 404 });
    } catch (e) {
      console.error(e);
      return json({ error: 'server' }, 500);
    }
  },
};
