import { store, state, subscribe, newId } from './store.js';
import { studio, prepare, encode, onLoading } from './photo.js';
import { t, pick, lang, setLang, CATS, CONDS } from './words.js';

// ---- small helpers ----
const $ = id => document.getElementById(id);
function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter(x => x != null && x !== false));
  return e;
}
const icon = d => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', d); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '1.6'); p.setAttribute('stroke-linejoin', 'round'); p.setAttribute('stroke-linecap', 'round'); s.append(p); return s; };
const CAMERA = 'M3 8h4l2-3h6l2 3h4v11H3zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8', PLUS = 'M12 5v14M5 12h14', MENU = 'M3 6h18M3 12h18M3 18h18', SEARCH = 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13M15.5 15.5L21 21', BAG = 'M5 8h14l1 13H4zM8.5 10.5V6.5a3.5 3.5 0 0 1 7 0v4', CLOSE = 'M5 5l14 14M19 5L5 19', SLIDERS = 'M3 8h8M17 8h4M3 16h4M13 16h8M14 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M10 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6';
const btn = (label, onclick, cls = '', more = {}) => h('button', { type: 'button', class: 'btn ' + cls, onclick, ...more }, label);
const link = (label, href, cls = 'text') => h('a', { class: cls, href }, label);
const go = hash => { if (location.hash === '#' + hash) route(); else location.hash = hash; };
let toastTimer;
function toast(msg) { $('toast').textContent = msg; $('toast').classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('on'), 3500); }
const why = e => (console.error(e), e.code === 'wait' ? t('waitTry') : e.code === 'sold' ? t('outNow') : t('oops'));
const attempt = async f => { try { return await f(); } catch (e) { toast(why(e)); } };
// kind: '' centred box, 'sheet' from the bottom (from the right on a computer), 'drawer' from the left
function dialog(kind, ...kids) { const d = $('dlg'); d.className = kind; d.replaceChildren(...kids); if (!d.open) d.showModal(); }
const shut = () => $('dlg').close();
$('dlg').addEventListener('click', e => { if (e.target === $('dlg')) shut(); });
const dialogHead = title => h('div', { class: 'dhead' }, h('h2', {}, title), h('button', { type: 'button', class: 'ico', 'aria-label': t('close'), onclick: shut }, icon(CLOSE)));
const ask = (title, body, action) => dialog('', h('div', { class: 'box' }, h('h2', {}, title), body && h('p', {}, body), h('div', { class: 'acts' }, btn(t('cancel'), shut, 'alt'), btn(t('del'), () => { shut(); attempt(action); }))));
const field = (label, input, hint) => h('label', { class: 'field' }, h('span', {}, label), input, hint && h('small', { class: 'hint' }, hint));
const empty = (title, body, action) => h('div', { class: 'empty' }, h('h2', {}, title), body && h('p', {}, body), action);

const money = p => `${new Intl.NumberFormat(lang() === 'ro' ? 'ro-RO' : 'en-GB', { minimumFractionDigits: p.price % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(p.price)} ${t('lei')}`;
const total = p => p.sizes.reduce((n, s) => n + s.q, 0);
const digits = s => { let d = (s || '').replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); else if (d.startsWith('0')) d = '40' + d.slice(1); return d; };
const ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL', '5XL'];
const bySize = (a, b) => { const [x, y] = [a, b].map(s => ORDER.includes(s) ? ORDER.indexOf(s) : 100 + (parseFloat(s) || 900)); return x - y || a.localeCompare(b); };
const plain = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); // so "fusta" finds "Fustă"
const whatsapp = text => `https://wa.me/${digits(state.settings.whatsapp)}?text=${encodeURIComponent(text)}`;

const look = document.documentElement.dataset.look; // '1' or '2' while an alternative look is being tried

// ---- shop ----
const onSale = () => state.products.filter(p => !p.hidden);
const soldLast = (a, b) => !total(a) - !total(b);
const catsOf = items => Object.keys(CATS).filter(c => items.some(p => p.category === c));
const grid = items => h('div', { class: 'grid' }, items.map(card));

function card(p) {
  const n = total(p);
  return h('a', { class: 'card' + (n ? '' : ' gone'), href: '#p-' + p.id },
    h('img', { src: p.photos[0].thumb, alt: '', loading: 'lazy', width: 480, height: 600 }),
    h('span', { class: 'cap' }, h('span', { class: 'title' }, p.title), h('b', {}, money(p)), n < 2 && h('small', {}, n ? t('last') : t('sold'))));
}

const emptyShop = () => [empty(t('emptyShop'), '', state.admin && link(t('add'), '#new', 'btn'))];

// The part of the alternative looks where the two sellers speak for themselves.
const personal = () => h('section', { class: 'note-home' }, h('div', { class: 'in' }, look === '1'
  ? [h('p', {}, t('note1')), h('p', { class: 'sign' }, t('sign'))]
  : [h('div', { class: 'frame' }, h('span', {}, t('photoSlot'))), h('div', { class: 'say' }, h('h2', {}, t('us')), h('p', {}, t('us2')))]));

function homeView() {
  const items = onSale().sort(soldLast);
  if (!items.length) return emptyShop();
  const stocked = items.filter(total), cats = catsOf(stocked), lead = items.slice(0, 2);
  // The oldest item of each type stands for it, so the tiles do not repeat the banner and the new arrivals.
  const face = c => stocked.filter(p => p.category === c).at(-1);
  return [
    h('section', { class: 'hero' + (lead.length > 1 ? '' : ' one') },
      lead.map(p => h('a', { class: 'pic', href: '#p-' + p.id, 'aria-label': p.title }, h('img', { src: p.photos[0].src, alt: '', width: 1200, height: 1500 }))),
      h('div', { class: 'say' }, h('h1', {}, look ? t('hello' + look) : t('newIn')), h('p', {}, state.settings.about || t('about0')), link(t('seeAll'), '#all', 'btn'))),
    cats.length > 1 && h('section', { class: 'in part' }, h('h2', {}, t('cats')),
      h('div', { class: 'row cats' }, cats.map(c => h('a', { href: '#cat-' + c }, h('img', { src: face(c).photos[0].thumb, alt: '', loading: 'lazy', width: 480, height: 600 }), pick(CATS[c]))))),
    h('section', { class: 'part' }, h('div', { class: 'in split' }, h('h2', {}, t('arrivals')), link(t('all'), '#all')), grid(items.length > 4 ? items.slice(1, 9) : items)),
    look && personal(),
    h('section', { class: 'in part how-to' }, h('h2', {}, t('howOrder')), h('ol', {}, t('steps').map(([a, b]) => h('li', {}, h('b', {}, a), h('p', {}, b))))),
  ].filter(Boolean);
}

const filter = { size: '', sort: 'new' };
const SORTS = { new: () => 0, low: (a, b) => a.price - b.price, high: (a, b) => b.price - a.price };
function listing(cat) {
  const all = onSale(), inCat = all.filter(p => !cat || p.category === cat);
  const sizes = [...new Set(inCat.flatMap(p => p.sizes.filter(s => s.q).map(s => s.s)))].sort(bySize);
  if (!sizes.includes(filter.size)) filter.size = '';
  const shown = inCat.filter(p => !filter.size || p.sizes.some(s => s.s === filter.size && s.q)).sort((a, b) => soldLast(a, b) || SORTS[filter.sort](a, b));
  return { all, sizes, shown };
}
function listView(cat) {
  const { all, shown } = listing(cat), cats = catsOf(all);
  if (!all.length) return emptyShop();
  const tab = (id, label) => h('a', { href: id ? '#cat-' + id : '#all', 'aria-current': id === cat ? 'page' : null }, label);
  return [
    h('h1', { class: 'sr' }, cat ? pick(CATS[cat]) : t('allClothes')),
    cats.length > 1 && h('nav', { class: 'in row texttabs', 'aria-label': t('cats') }, tab('', t('all')), cats.map(c => tab(c, pick(CATS[c])))),
    h('div', { class: 'in split tools' }, h('p', { class: 'hint', role: 'status' }, t('count')(shown.length)),
      h('button', { type: 'button', class: 'filterbtn', id: 'filter', onclick: () => filterSheet(cat) }, icon(SLIDERS), filter.size ? `${t('filter')}: ${filter.size}` : t('filter'))),
    shown.length ? grid(shown) : empty(t('nothing'), '', link(t('seeAll'), '#all', 'btn'))].filter(Boolean);
}
function filterSheet(cat) {
  const { sizes, shown } = listing(cat), at = document.activeElement?.id;
  const set = (k, v) => () => { filter[k] = v; draw(); filterSheet(cat); };
  const opt = (k, v, label) => h('button', { type: 'button', class: 'chip', id: `f-${k}-${v}`, 'aria-pressed': String(filter[k] === v), onclick: set(k, v) }, label);
  dialog('sheet', dialogHead(t('filter')), h('div', { class: 'box' },
    sizes.length > 0 && h('div', {}, h('p', { class: 'label' }, t('size')), h('div', { class: 'wrap' }, opt('size', '', t('any')), sizes.map(s => opt('size', s, s)))),
    h('div', {}, h('p', { class: 'label' }, t('sort')), h('div', { class: 'wrap' }, Object.keys(SORTS).map(k => opt('sort', k, t('sort_' + k))))),
    btn(t('showN')(shown.length), shut)));
  if (at?.startsWith('f-')) $(at)?.focus();
}

let query = '';
function searchView() {
  const out = h('div'), items = onSale().sort(soldLast);
  const find = () => {
    const words = plain(query).split(/\s+/).filter(Boolean);
    const hits = items.filter(p => { const hay = plain([p.title, p.about, ...(CATS[p.category] || [])].join(' ')); return words.every(w => hay.includes(w)); });
    out.replaceChildren(...(!words.length ? [h('nav', { class: 'in links' }, catsOf(items).map(c => link(pick(CATS[c]), '#cat-' + c, '')))]
      : hits.length ? [h('p', { class: 'in hint', role: 'status' }, t('count')(hits.length)), grid(hits)] : [empty(t('noHits'), t('noHits2'), link(t('seeAll'), '#all', 'btn'))]));
  };
  const box = h('input', { id: 'find', type: 'search', value: query, placeholder: t('searchEx'), 'aria-label': t('search'), autocomplete: 'off', enterkeyhint: 'search', oninput: e => { query = e.target.value; find(); }, onkeydown: e => e.key === 'Enter' && e.target.blur() });
  find();
  return [h('h1', { class: 'sr' }, t('search')), h('div', { class: 'in finder' }, box), out];
}

let chosen = {}, folded = {}; // size picked, and sections opened or closed, on each product page
function productView(id) {
  const p = state.products.find(x => x.id === id);
  if (!p) return [empty(t('missing'), '', link(t('back'), '#all', 'btn'))];
  const open = p.sizes.filter(s => s.q), many = p.photos.length > 1;
  if (!open.some(s => s.s === chosen[id])) chosen[id] = open.length === 1 ? open[0].s : '';
  const size = chosen[id], left = open.find(s => s.s === size)?.q;
  const need = f => e => { if (chosen[id]) return f?.(e); e.preventDefault(); toast(t('first')); $('sizes').scrollIntoView({ block: 'center' }); };
  const fold = (k, label, start, ...kids) => { const key = id + k, d = h('details', { open: folded[key] ?? start }, h('summary', {}, label), kids); d.addEventListener('toggle', () => { folded[key] = d.open; }); return d; };
  const others = onSale().filter(x => x.id !== id && total(x)).sort((a, b) => (b.category === p.category) - (a.category === p.category)).slice(0, 4);
  return [h('div', { class: 'product' },
    h('div', { class: 'gallery' }, h('div', { class: 'big', id: 'big', tabindex: many ? 0 : null }, p.photos.map((ph, i) => h('img', { src: ph.src, alt: i ? `${p.title}, ${i + 1}` : p.title, width: 1200, height: 1500 }))),
      many && h('div', { class: 'thumbs' }, p.photos.map((ph, i) => h('button', { type: 'button', id: 'th-' + i, 'aria-label': `${t('photo')} ${i + 1}`, onclick: () => $('big').scrollTo({ left: $('big').clientWidth * i, behavior: 'smooth' }) }, h('img', { src: ph.thumb, alt: '' }))))),
    h('div', { class: 'info' },
      h('div', {}, h('h1', {}, p.title), h('p', { class: 'price' }, money(p))),
      h('div', { id: 'sizes' }, h('p', { class: 'label' }, open.length ? t('pick') : t('allSold')),
        h('div', { class: 'sizes' }, p.sizes.map(s => h('button', { type: 'button', class: 'size', id: 's-' + s.s, disabled: !s.q, 'aria-label': s.q ? null : `${s.s}, ${t('sold')}`, 'aria-pressed': String(size === s.s), onclick: () => { chosen[id] = s.s; draw(); } }, s.s))),
        left && h('p', { class: 'hint', role: 'status' }, left === 1 ? t('last') : t('inStock')(left))),
      open.length > 0 && h('div', { class: 'buy' }, btn(t('toBag'), need(() => addToBag(p, chosen[id]))),
        digits(state.settings.whatsapp) && h('a', { class: 'btn alt', target: '_blank', rel: 'noopener', href: whatsapp(t('waText')({ title: p.title, price: money(p) }, size, store.link?.(p))), onclick: need() }, t('whats'))),
      h('div', { class: 'folds' },
        (p.about || CONDS[p.condition]) && fold('about', t('descr'), true, p.about && h('p', { class: 'about' }, p.about), CONDS[p.condition] && h('p', {}, `${t('state')}: ${pick(CONDS[p.condition]).toLowerCase()}`)),
        fold('pay', t('delivery'), false, h('p', {}, t('noPay')), state.settings.phone && h('p', {}, link(`${t('call')} ${state.settings.phone}`, 'tel:+' + digits(state.settings.phone))))),
      state.admin && h('div', {}, link(t('edit'), '#edit-' + p.id)))),
    others.length > 0 && h('section', { class: 'part' }, h('div', { class: 'in' }, h('h2', {}, t('also'))), grid(others))].filter(Boolean);
}

// ---- bag: kept on the shopper's own device, one entry per piece ----
const BAGKEY = 'shopBag';
let bag = []; try { bag = JSON.parse(localStorage[BAGKEY] || '[]'); } catch {}
const saveBag = () => { try { localStorage[BAGKEY] = JSON.stringify(bag); } catch {} };
function bagLines() {
  const used = {};
  return bag.map(b => {
    const p = onSale().find(x => x.id === b.id), key = b.id + '|' + b.size;
    used[key] = (used[key] || 0) + 1;
    return { b, p, ok: !!p && (p.sizes.find(s => s.s === b.size)?.q || 0) >= used[key] };
  }).filter(l => l.p);
}
function addToBag(p, size) {
  if (bag.filter(b => b.id === p.id && b.size === size).length >= p.sizes.find(s => s.s === size).q) return toast(t('allInBag'));
  bag.push({ id: p.id, size }); saveBag(); draw();
  dialog('sheet', dialogHead(t('added')), h('div', { class: 'box' }, h('div', { class: 'line' }, h('img', { src: p.photos[0].thumb, alt: '' }), h('div', {}, h('p', {}, p.title), h('b', {}, money(p)), h('p', { class: 'hint' }, `${t('size')} ${size}`))),
    h('a', { class: 'btn', href: '#bag' }, t('seeBag')), btn(t('goOn'), shut, 'alt')));
}
function bagView() {
  const lines = bagLines(), good = lines.filter(l => l.ok), sum = good.reduce((n, l) => n + l.p.price, 0), st = state.settings;
  if (!lines.length) return [h('h1', { class: 'sr' }, t('bag')), empty(t('bagEmpty'), t('bagEmpty2'), link(t('seeAll'), '#all', 'btn'))];
  const wa = digits(st.whatsapp), text = t('waBag')(good.map(l => t('waLine')(l.p.title, l.b.size, money(l.p))), money({ price: sum }));
  return [h('div', { class: 'in bag' }, h('h1', {}, t('bag')),
    h('div', { class: 'lines' }, lines.map(l => h('div', { class: 'line' + (l.ok ? '' : ' gone') }, h('a', { href: '#p-' + l.p.id }, h('img', { src: l.p.photos[0].thumb, alt: l.p.title })),
      h('div', {}, h('p', {}, l.p.title), h('b', {}, money(l.p)), h('p', { class: 'hint' }, `${t('size')} ${l.b.size}`), !l.ok && h('p', { class: 'err' }, t('goneNow')),
        h('button', { type: 'button', class: 'text', onclick: () => { bag.splice(bag.indexOf(l.b), 1); saveBag(); draw(); } }, t('takeOut')))))),
    good.length > 0 && h('div', { class: 'sum' }, h('p', { class: 'split total' }, h('span', {}, t('total')), h('b', {}, money({ price: sum }))), h('p', { class: 'hint' }, t('noPay')),
      btn(t('form'), () => orderForm(good)),
      wa && h('a', { class: 'btn alt', target: '_blank', rel: 'noopener', href: whatsapp(text) }, t('whats')),
      st.phone && h('a', { class: 'btn alt', href: 'tel:+' + digits(st.phone) }, `${t('call')} ${st.phone}`)))];
}

function orderForm(lines) {
  const name = h('input', { id: 'o-name', autocomplete: 'name', maxlength: 80 }), phone = h('input', { id: 'o-phone', type: 'tel', autocomplete: 'tel', maxlength: 30 }), note = h('textarea', { id: 'o-note', maxlength: 500 }), err = h('p', { class: 'err', role: 'alert' });
  const send = h('button', { class: 'btn' }, t('send'));
  let left = [...lines];
  dialog('sheet', dialogHead(t('form')), h('form', { class: 'box', novalidate: true, onsubmit: async e => {
    e.preventDefault();
    if (!name.value.trim()) { err.textContent = t('needName'); return name.focus(); }
    if (phone.value.replace(/\D/g, '').length < 9) { err.textContent = t('needPhone'); return phone.focus(); }
    send.disabled = true; err.textContent = '';
    try {
      // Each piece is its own order, so the seller can confirm them one by one. A sent piece leaves the bag at once, so trying again never sends it twice.
      while (left.length) {
        const { b } = left[0];
        await store.order({ product: b.id, size: b.size, name: name.value.trim(), phone: phone.value.trim(), note: note.value.trim() });
        left.shift(); bag.splice(bag.indexOf(b), 1); saveBag();
      }
      draw();
      dialog('sheet', dialogHead(t('sent')), h('div', { class: 'box' }, h('p', {}, t(state.device ? 'trialSent' : 'sent2')), btn(t('close'), shut)));
    } catch (x) { err.textContent = (x.code === 'sold' ? left[0].p.title + ': ' : '') + why(x); send.disabled = false; draw(); }
  } }, field(t('yourName'), name), field(t('yourPhone'), phone), field(t('note'), note), err, send));
}

function menu() {
  const a = (label, href) => h('a', { href, onclick: shut }, label);
  dialog('drawer', dialogHead(state.settings.name || t('shop')), h('nav', { class: 'links' }, a(t('allClothes'), '#all'), catsOf(onSale()).map(c => a(pick(CATS[c]), '#cat-' + c))),
    h('nav', { class: 'links minor' }, state.admin && a(t('admin'), '#admin'), langButton()));
}
const langButton = () => h('button', { type: 'button', class: 'text', lang: lang() === 'ro' ? 'en' : 'ro', onclick: () => { setLang(lang() === 'ro' ? 'en' : 'ro'); if ($('dlg').open) shut(); draw(); } }, lang() === 'ro' ? 'English' : 'Română');

// ---- admin ----
function gate() {
  if (!state.canLogin) return [empty(t('notOwner'), '', link(t('back'), '#shop', 'btn'))];
  const pw = h('input', { id: 'pw', type: 'password', autocomplete: 'current-password' }), err = h('p', { class: 'err', role: 'alert' });
  return [h('form', { class: 'in admin', onsubmit: async e => { e.preventDefault(); try { await store.login(pw.value); draw(); } catch (x) { err.textContent = x.code === 'password' ? t('badPass') : why(x); } } }, field(t('password'), pw), err, h('button', { class: 'btn' }, t('login')))];
}

function adminFrame(tab, ...kids) {
  const fresh = state.orders.filter(o => o.status === 'new').length;
  const to = (id, label) => h('a', { href: '#' + id, 'aria-current': tab === id ? 'page' : null }, label);
  return [h('div', { class: 'in admin' }, h('nav', { class: 'texttabs' }, to('admin', t('items')), to('orders', t('orders') + (fresh ? ` (${fresh})` : '')), to('shop-info', t('details'))), kids)];
}

function itemsView() {
  const demos = state.products.filter(p => p.demo), st = state.settings;
  return adminFrame('admin',
    h('a', { class: 'btn add', href: '#new' }, icon(PLUS), t('add')),
    !st.phone && !st.whatsapp && h('div', { class: 'note' }, h('span', {}, t('setNum')), link(t('setNumBtn'), '#shop-info')),
    state.products.length ? h('div', { class: 'list' }, state.products.map(row)) : empty(t('noItems'), t('noItems2'), btn(t('loadDemo'), e => { e.target.disabled = true; attempt(addDemos); }, 'alt')),
    demos.length > 0 && h('div', { class: 'note' }, h('span', {}, t('demoNote')), h('button', { type: 'button', class: 'text', onclick: () => ask(t('demoQ'), '', async () => { for (const p of demos) await store.remove(p); }) }, t('demoDel'))));
}
async function addDemos() {
  for (const p of (await (await fetch('samples/samples.json')).json()).reverse()) await store.save({ ...p, id: newId() });
}
function row(p) {
  const step = (s, by, label) => h('button', { type: 'button', id: `q-${p.id}-${s.s}-${by}`, disabled: by < 0 && !s.q, 'aria-label': `${label} ${s.s}`, onclick: () => attempt(() => store.stock(p, s.s, by)) }, by < 0 ? '−' : '+');
  const status = [p.hidden && t('hidden'), !total(p) && t('sold')].filter(Boolean).join(', ');
  return h('article', { class: 'item' }, h('img', { src: p.photos[0].thumb, alt: '' }),
    h('div', {}, h('div', { class: 'split' }, h('h3', {}, p.title), link(t('edit'), '#edit-' + p.id)), h('p', {}, h('b', {}, money(p)), status && h('span', { class: 'hint' }, '  ' + status)),
      h('div', { class: 'steps' }, p.sizes.map(s => h('div', { class: 'step' }, h('b', {}, s.s), h('div', { class: 'stepper' }, step(s, -1, t('less')), h('span', {}, s.q), step(s, 1, t('more'))))))));
}

function ordersView() {
  const when = new Intl.DateTimeFormat(lang() === 'ro' ? 'ro-RO' : 'en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  return adminFrame('orders', state.orders.length ? h('div', { class: 'list' }, state.orders.map(o => h('article', { class: 'order' + (o.status === 'new' ? '' : ' done1') },
    h('p', { class: 'hint' }, when.format(o.created)), h('h3', {}, `${o.title}, ${o.size}`), h('p', {}, `${o.name} · ${money(o)}`), h('a', { href: 'tel:+' + digits(o.phone) }, o.phone), o.note && h('p', {}, o.note),
    h('div', { class: 'acts' }, o.status === 'new' ? btn(t('confirm'), e => { e.currentTarget.disabled = true; attempt(async () => { try { await store.confirm(o); toast(t('confirmOk')); } finally { draw(); } }); }) : h('b', {}, t('confirmed')), btn(t('del'), () => ask(t('orderQ'), '', () => store.dropOrder(o)), 'alt'))))) : empty(t('noOrders'), t('noOrders2')));
}

function settingsView() {
  const st = state.settings, inp = (id, max, more = {}) => h('input', { id: 'set-' + id, value: st[id] || '', maxlength: max, ...more });
  const f = { name: inp('name', 40, { placeholder: t('shop') }), about: inp('about', 200, { placeholder: t('about0') }), whatsapp: inp('whatsapp', 30, { type: 'tel', placeholder: '07xx xxx xxx' }), phone: inp('phone', 30, { type: 'tel', placeholder: '07xx xxx xxx' }) }, err = h('p', { class: 'err', role: 'alert' });
  return adminFrame('shop-info', h('form', { class: 'panel', novalidate: true, onsubmit: async e => {
    e.preventDefault(); err.textContent = '';
    for (const k of ['whatsapp', 'phone']) if (f[k].value.trim() && digits(f[k].value).length < 10) { err.textContent = t('badNum'); return f[k].focus(); }
    await attempt(async () => { await store.settings(Object.fromEntries(Object.entries(f).map(([k, x]) => [k, x.value.trim()]))); toast(t('saved')); });
  } }, field(t('sName'), f.name), field(t('sAbout'), f.about), field(t('sWhats'), f.whatsapp, t('sHint')), field(t('sPhone'), f.phone, t('sHint')), err, h('button', { class: 'btn' }, t('save'))), h('div', { class: 'small' }, langButton()), state.canLogin && btn(t('logout'), () => attempt(async () => { await store.logout(); go('shop'); }), 'alt'));
}

// ---- add / edit ----
// Words typed so far are kept on the phone, so a call or a closed tab does not lose them.
const DRAFT = 'shopDraft';
const readDraft = () => { try { return JSON.parse(localStorage[DRAFT] || 'null'); } catch { return null; } };
const LETTERS = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'], NUMBERS = ['34', '36', '38', '40', '42', '44', '46', '48', '50', '52'], SHOES = ['35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '45'], KIDS = ['92', '98', '104', '110', '116', '122', '128', '134', '140', '152', '164'];

function editView(id) {
  const old = id && state.products.find(p => p.id === id);
  if (id && !old) return [empty(t('missing'), '', link(t('items'), '#admin', 'btn'))];
  const d = { title: '', price: '', category: '', condition: '', about: '', sizes: [], ...(old || readDraft()) };
  d.sizes = d.sizes.map(s => ({ ...s }));
  const pics = (old?.photos || []).map(p => ({ saved: p, url: p.src }));
  const keep = () => { if (!old) try { localStorage[DRAFT] = JSON.stringify({ title: d.title, price: d.price, category: d.category, condition: d.condition, about: d.about, sizes: d.sizes }); } catch {} };
  prepare().catch(() => {}); // fetch the photo tool while they frame the shot

  const shots = h('div', { class: 'shots' }), adders = h('div', { class: 'acts' }), how = h('div', { class: 'stack' }), sizeBox = h('div', { class: 'stack' }), err = h('p', { class: 'err', role: 'alert' });

  async function work(p) {
    p.busy = true; p.warn = ''; drawPics();
    try {
      p.result = await studio(p.file, p.turns);
      if (!p.result.sure) { p.mode = 'plain'; p.warn = t('unsure'); }
    } catch (e) {
      console.error(e);
      try { const { open, plain } = await import('./photo.js'); p.result = { studio: null, plain: plain(await open(p.file, p.turns)) }; p.mode = 'plain'; p.warn = t('cutFail'); }
      catch { pics.splice(pics.indexOf(p), 1); toast(t('photoFail')); }
    }
    p.busy = false; drawPics();
  }
  const shown = p => p.result[p.mode] || p.result.plain;
  function drawPics() {
    how.hidden = pics.length > 0;
    shots.replaceChildren(...pics.map((p, i) => {
      const pic = h('div', { class: 'pic' });
      if (p.result) pic.append(shown(p)); else if (p.url) pic.append(h('img', { src: p.url, alt: '' }));
      if (p.busy) {
        const label = h('span', {}, t('busy')), fill = h('i'), meter = h('div', { class: 'meter' }, fill);
        const stop = onLoading(v => { if (!label.isConnected && v > .02 && label.dataset.on) return stop?.(); fill.style.width = v * 100 + '%'; meter.hidden = v >= 1; label.textContent = v < 1 ? t('busyLoad') : t('busy'); });
        pic.append(h('div', { class: 'busy', role: 'status' }, label, meter));
      }
      const tog = (m, l) => h('button', { type: 'button', 'aria-pressed': String(p.mode === m), onclick: () => { p.mode = m; drawPics(); } }, l);
      return h('div', { class: 'shot' }, pic, p.warn && h('p', { class: 'warn' }, p.warn),
        p.result?.studio && !p.busy && h('div', { class: 'toggle' }, tog('studio', t('clean')), tog('plain', t('asIs'))),
        !p.busy && h('div', { class: 'small' }, p.file && h('button', { type: 'button', class: 'text', onclick: () => { p.turns++; work(p); } }, t('turn')), i > 0 && h('button', { type: 'button', class: 'text', onclick: () => { pics.splice(i, 1); pics.unshift(p); drawPics(); } }, t('main')), h('button', { type: 'button', class: 'text', onclick: () => { pics.splice(i, 1); drawPics(); } }, t('remove'))));
    }));
    const pickFile = (idn, label, cls, cam) => [h('input', { type: 'file', class: 'file', id: idn, accept: cam ? 'image/*' : 'image/jpeg,image/png,image/webp', capture: cam ? 'environment' : null, multiple: !cam, onchange: async e => {
      for (const file of [...e.target.files].slice(0, 4 - pics.length)) { const p = { file, turns: 0, url: URL.createObjectURL(file), mode: pics.length ? 'plain' : 'studio' }; pics.push(p); await work(p); }
    } }), h('label', { for: idn, class: 'btn ' + cls }, cam && icon(CAMERA), h('span', {}, label))];
    adders.replaceChildren(...(pics.length < 4 && !pics.some(p => p.busy) ? [...pickFile('cam', pics.length ? t('takeMore') : t('take'), pics.length ? 'alt' : 'add', true), ...pickFile('gal', t('choose'), 'alt', false)] : []));
  }

  function drawSizes() {
    const at = document.activeElement?.id;
    const base = d.category === 'shoes' ? [SHOES] : d.category === 'kids' ? [KIDS, LETTERS] : [LETTERS, NUMBERS], one = lang() === 'ro' ? 'Universală' : 'One size';
    const known = [...base.flat(), one], extra = d.sizes.map(s => s.s).filter(s => !known.includes(s));
    const chip = s => { const on = d.sizes.some(x => x.s === s); return h('button', { type: 'button', class: 'chip', id: 'c-' + s, 'aria-pressed': String(on), onclick: () => { d.sizes = on ? d.sizes.filter(x => x.s !== s) : [...d.sizes, { s, q: 1 }].sort((a, b) => bySize(a.s, b.s)); keep(); drawSizes(); } }, s); };
    const own = h('input', { id: 'own-size', maxlength: 20, placeholder: t('other'), 'aria-label': t('other') });
    const addOwn = () => { const s = own.value.trim().toUpperCase(); if (s && !d.sizes.some(x => x.s === s)) { d.sizes.push({ s, q: 1 }); keep(); drawSizes(); } };
    own.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addOwn(); } });
    const change = (s, by) => h('button', { type: 'button', id: `e-${s.s}${by}`, disabled: s.q + by < 0, 'aria-label': `${by < 0 ? t('less') : t('more')} ${s.s}`, onclick: () => { s.q += by; keep(); drawSizes(); } }, by < 0 ? '−' : '+');
    sizeBox.replaceChildren(...base.map(g => h('div', { class: 'wrap' }, g.map(chip))), h('div', { class: 'wrap' }, chip(one), extra.map(chip)),
      h('div', { class: 'price-in' }, own, btn(t('addSize'), addOwn, 'alt small')),
      ...d.sizes.map(s => h('div', { class: 'step' }, h('b', {}, s.s), h('div', { class: 'stepper' }, change(s, -1), h('span', {}, s.q), change(s, 1)))));
    if (at) $(at)?.focus();
  }

  const bind = (k, e) => { e.addEventListener('input', () => { d[k] = e.value; keep(); }); return e; };
  const chips = (k, map) => { const box = h('div', { class: 'wrap', role: 'group' }), paint = () => box.replaceChildren(...Object.entries(map).map(([v, l]) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(d[k] === v), onclick: () => { d[k] = d[k] === v ? '' : v; keep(); paint(); if (k === 'category') drawSizes(); } }, pick(l)))); paint(); return box; };
  const title = bind('title', h('input', { id: 'e-title', value: d.title, maxlength: 100, placeholder: t('titleEx') })), price = bind('price', h('input', { id: 'e-price', value: d.price, inputmode: 'decimal', maxlength: 9 })), about = bind('about', h('textarea', { id: 'e-about', value: d.about, maxlength: 1500, placeholder: t('descEx') }));

  const save = h('button', { type: 'button', class: 'btn', onclick: async () => {
    const cost = parseFloat(String(d.price).replace(/\s/g, '').replace(',', '.'));
    const bad = !pics.length ? ['needPhoto', shots.parentNode] : pics.some(p => p.busy) ? ['waitPhoto', shots] : !d.title.trim() ? ['needTitle', title] : !(cost > 0) ? ['needPrice', price] : !d.sizes.length ? ['needSize', sizeBox] : null;
    err.textContent = bad ? t(bad[0]) : '';
    if (bad) { bad[1].scrollIntoView({ block: 'center' }); if (bad[1].tagName === 'INPUT') bad[1].focus({ preventScroll: true }); return; }
    save.disabled = true; save.textContent = t('saving');
    try {
      for (const p of pics) if (!p.saved || p.result) { const { full, thumb } = await encode(shown(p)); const [src, th] = await Promise.all([store.upload(full), store.upload(thumb)]); p.saved = { src, thumb: th }; p.url = src; p.done = p.result; p.result = null; }
      // Stock may have moved while this form was open: carry over sales made meanwhile.
      const now = old && state.products.find(p => p.id === id), was = s => old.sizes.find(x => x.s === s)?.q, cur = s => now?.sizes.find(x => x.s === s)?.q;
      const sizes = d.sizes.map(s => ({ s: s.s, q: old && was(s.s) != null && cur(s.s) != null ? Math.max(0, s.q + cur(s.s) - was(s.s)) : s.q }));
      const p = { id: id || newId(), title: d.title.trim(), price: cost, category: d.category, condition: d.condition, about: d.about.trim(), sizes, photos: pics.map(p => p.saved), hidden: !!now?.hidden, demo: false };
      await store.save(p);
      if (!old) try { localStorage.removeItem(DRAFT); } catch {}
      if (old) { toast(t('saved')); go('admin'); } else published(p);
    } catch (e) { err.textContent = why(e); save.disabled = false; save.textContent = old ? t('save') : t('publish'); for (const p of pics) if (p.done && !p.saved) p.result = p.done; }
  } }, old ? t('save') : t('publish'));

  how.append(h('div', { class: 'how' }, h('figure', {}, h('img', { src: 'samples/before.jpg', alt: '' }), h('figcaption', {}, t('how1'))), h('figure', {}, h('img', { src: 'samples/after.jpg', alt: '' }), h('figcaption', {}, t('how2')))), h('ul', { class: 'tips' }, t('tips').map(x => h('li', {}, x))));
  drawPics(); drawSizes();
  return [h('div', { class: 'in admin' }, h('h1', {}, old ? t('editItem') : t('newItem')),
    h('section', { class: 'panel' }, h('h2', {}, t('photo')), how, shots, adders),
    h('section', { class: 'panel' }, h('h2', {}, t('what')), field(t('title'), title), h('div', { class: 'field' }, h('label', { for: 'e-price', class: 'label' }, t('price')), h('div', { class: 'price-in' }, price, t('lei'))), h('div', {}, h('p', { class: 'label' }, t('kind')), chips('category', CATS)), h('div', {}, h('p', { class: 'label' }, t('state')), chips('condition', CONDS)), field(t('desc'), about)),
    h('section', { class: 'panel' }, h('div', {}, h('h2', {}, t('stock')), h('p', { class: 'hint' }, t('stockHint'))), sizeBox),
    h('div', { class: 'save' }, err, save),
    old && h('div', { class: 'acts' }, btn(old.hidden ? t('show') : t('hide'), () => attempt(async () => { await store.hide(old, !old.hidden); go('admin'); }), 'alt'), btn(t('del'), () => ask(t('delQ')(old.title), t('delQ2'), async () => { await store.remove(old); go('admin'); }), 'alt')),
    link(t('cancel'), '#admin'))];
}

function published(p) {
  $('app').replaceChildren(h('div', { class: 'in admin done' }, h('h1', {}, t('live')), h('img', { src: p.photos[0].src, alt: '' }), h('h2', {}, p.title),
    h('div', { class: 'acts' }, h('a', { class: 'btn', href: '#p-' + p.id }, t('view')), store.link && btn(t('copy'), () => navigator.clipboard.writeText(store.link(p)).then(() => toast(t('copied')), () => toast(store.link(p))), 'alt'), btn(t('again'), () => go('new'), 'alt'))));
  scrollTo(0, 0);
}

// ---- pages ----
const page = () => location.hash.slice(1) || 'shop';
const editing = () => /^(new$|edit-|shop-info$)/.test(page());
let last = '';

function header(adminPage) {
  const name = state.settings.name || t('shop'), n = bagLines().length;
  const bar = adminPage ? h('div', { class: 'in bar plainbar' }, h('a', { class: 'where', href: '#admin' }, t('admin')), link(t('seeShop'), '#shop'))
    : h('div', { class: 'in bar' }, h('button', { type: 'button', class: 'ico', id: 'menu', 'aria-label': t('menu'), onclick: menu }, icon(MENU)), h('a', { class: 'name', href: '#shop' }, name),
      h('div', { class: 'icons' }, h('a', { class: 'ico', id: 'to-search', href: '#search', 'aria-label': t('search') }, icon(SEARCH)), h('a', { class: 'ico', id: 'to-bag', href: '#bag', 'aria-label': n ? `${t('bag')} (${n})` : t('bag') }, icon(BAG), n > 0 && h('span', { class: 'count' }, n))));
  $('top').replaceChildren(bar);
}
function footer(adminPage) {
  const st = state.settings;
  $('foot').hidden = adminPage;
  $('foot').replaceChildren(h('div', { class: 'in' }, h('b', { class: 'name' }, st.name || t('shop')),
    h('nav', {}, st.whatsapp && h('a', { class: 'text', target: '_blank', rel: 'noopener', href: `https://wa.me/${digits(st.whatsapp)}` }, 'WhatsApp'), st.phone && link(st.phone, 'tel:+' + digits(st.phone)), link(t('allClothes'), '#all'), link(t('admin'), '#admin'), langButton())));
}

function draw() {
  const at = page(), id = at.replace(/^(p|edit|cat)-/, ''), adminPage = /^(admin|orders|shop-info|new|edit-.*)$/.test(at);
  document.title = state.settings.name || t('shop');
  $('trial').hidden = !state.device; $('trial').textContent = t('trial');
  if (look) $('trial').replaceChildren(t('looks'), ...[['1', '?stil=1'], ['2', '?stil=2'], [t('current'), '?']].map(([n, to]) => h('a', { href: to + (location.hash || '#shop'), 'aria-current': n === look ? 'page' : null }, n)));
  const focus = document.activeElement?.id, rows = [...document.querySelectorAll('.row')].map(r => r.scrollLeft), slide = $('big')?.scrollLeft;
  header(adminPage); footer(adminPage);
  const view = !state.ready ? [h('p', { class: 'wait' }, t('loading'))] : adminPage && !state.admin ? gate() : at === 'admin' ? itemsView() : at === 'orders' ? ordersView() : at === 'shop-info' ? settingsView() : at === 'new' ? editView() : at.startsWith('edit-') ? editView(id)
    : at.startsWith('p-') ? productView(id) : at === 'all' ? listView('') : at.startsWith('cat-') && CATS[id] ? listView(id) : at === 'bag' ? bagView() : at === 'search' ? searchView() : homeView();
  $('app').replaceChildren(...view);
  if (last === at) { document.querySelectorAll('.row').forEach((r, i) => r.scrollLeft = rows[i] || 0); if (slide) $('big')?.scrollTo(slide, 0); if (focus) $(focus)?.focus({ preventScroll: true }); }
  else { const r = document.querySelector('.row.texttabs'), on = r?.querySelector('[aria-current]'); if (on) r.scrollLeft = on.offsetLeft - 60; if (at === 'search') $('find')?.focus(); }
  last = at;
}
// Going back returns to the same place on the page; a new page starts at the top.
history.scrollRestoration = 'manual';
const places = {};
let here = history.state?.n || Date.now();
history.replaceState({ n: here }, '');
function route() {
  places[here] = scrollY;
  const seen = history.state?.n;
  here = seen || Date.now();
  if (!seen) history.replaceState({ n: here }, '');
  if ($('dlg').open) shut();
  last = ''; draw(); scrollTo(0, seen && places[seen] || 0);
}

let shownEdit = false; // a half-filled form is never redrawn by news from the server
let drawn = ''; // redraw only when something really changed, so a tap is never lost to a needless repaint
subscribe(() => { const now = JSON.stringify(state); if (now === drawn) return; drawn = now; if (editing() && state.admin && shownEdit) return; if (!$('app').querySelector('.done')) draw(); shownEdit = editing() && state.admin && state.ready; });
addEventListener('hashchange', () => { if (page() === last) return; route(); shownEdit = editing() && state.admin && state.ready; });
draw();
store.start().catch(e => { console.error(e); if (!state.ready) $('app').replaceChildren(empty(e.code === 'signin' ? t('signin') : t('oops'))); });
