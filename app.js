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
const icon = d => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', d); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '2'); p.setAttribute('stroke-linejoin', 'round'); p.setAttribute('stroke-linecap', 'round'); s.append(p); return s; };
const CAMERA = 'M3 8h4l2-3h6l2 3h4v11H3zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8', CHAT = 'M4 20l1.5-4.5A8 8 0 1 1 8.5 18.5zM9 10h6M9 13h4', PHONE = 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A15 15 0 0 1 4 5a1 1 0 0 1 1-1';
const btn = (label, onclick, cls = '', more = {}) => h('button', { type: 'button', class: 'btn ' + cls, onclick, ...more }, label);
const go = hash => { if (location.hash === '#' + hash) route(); else location.hash = hash; };
let toastTimer;
function toast(msg) { $('toast').textContent = msg; $('toast').classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('on'), 3500); }
const why = e => (console.error(e), e.code === 'wait' ? t('waitTry') : e.code === 'sold' ? t('outNow') : t('oops'));
const attempt = async f => { try { return await f(); } catch (e) { toast(why(e)); } };
function dialog(...kids) { const d = $('dlg'); d.replaceChildren(...kids); if (!d.open) d.showModal(); }
const shut = () => $('dlg').close();
const ask = (title, body, action) => dialog(h('div', { class: 'box' }, h('h2', {}, title), body && h('p', {}, body), h('div', { class: 'acts' }, btn(t('cancel'), shut, 'alt'), btn(t('del'), () => { shut(); attempt(action); }))));
const field = (label, input, hint) => h('label', { class: 'field' }, h('span', {}, label), input, hint && h('small', { class: 'hint' }, hint));

const money = p => `${new Intl.NumberFormat(lang() === 'ro' ? 'ro-RO' : 'en-GB', { minimumFractionDigits: p.price % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(p.price)} ${t('lei')}`;
const total = p => p.sizes.reduce((n, s) => n + s.q, 0);
const digits = s => { let d = (s || '').replace(/\D/g, ''); if (d.startsWith('00')) d = d.slice(2); else if (d.startsWith('0')) d = '40' + d.slice(1); return d; };
const ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', '4XL', '5XL'];
const bySize = (a, b) => { const [x, y] = [a, b].map(s => ORDER.includes(s) ? ORDER.indexOf(s) : 100 + (parseFloat(s) || 900)); return x - y || a.localeCompare(b); };

// ---- shop ----
const filter = { cat: '', size: '' };
let chosen = {}; // size picked on each product page

function shopView() {
  const items = state.products.filter(p => !p.hidden);
  if (!items.length) return [h('div', { class: 'empty' }, h('h2', {}, t('emptyShop')), state.admin && h('a', { class: 'btn', href: '#admin' }, t('add')))];
  const inStock = items.filter(total);
  const cats = Object.keys(CATS).filter(c => items.some(p => p.category === c));
  const sizes = [...new Set(inStock.filter(p => !filter.cat || p.category === filter.cat).flatMap(p => p.sizes.filter(s => s.q).map(s => s.s)))].sort(bySize);
  if (!cats.includes(filter.cat)) filter.cat = '';
  if (!sizes.includes(filter.size)) filter.size = '';
  const chip = (key, val, label) => h('button', { type: 'button', class: 'chip', id: `f-${key}-${val}`, 'aria-pressed': String(filter[key] === val), onclick: () => { filter[key] = val; draw(); } }, label);
  const shown = items.filter(p => (!filter.cat || p.category === filter.cat) && (!filter.size || p.sizes.some(s => s.s === filter.size && s.q))).sort((a, b) => !total(a) - !total(b));
  return [
    h('div', { class: 'filters' }, h('div', { class: 'in' },
      cats.length > 1 && h('div', { class: 'row', role: 'group', 'aria-label': t('kind') }, chip('cat', '', t('all')), cats.map(c => chip('cat', c, pick(CATS[c])))),
      sizes.length > 1 && h('div', { class: 'row', role: 'group', 'aria-label': t('sizes') }, chip('size', '', t('anySize')), sizes.map(s => chip('size', s, s))))),
    shown.length ? h('div', { class: 'rail' }, shown.map(card)) : h('div', { class: 'empty' }, h('h2', {}, t('nothing')), h('p', {}, t('nothing2')), btn(t('clear'), () => { filter.cat = filter.size = ''; draw(); }))];
}

function card(p) {
  const n = total(p), have = p.sizes.filter(s => s.q).map(s => s.s);
  return h('a', { class: 'card' + (n ? '' : ' gone'), href: '#p-' + p.id },
    h('img', { src: p.photos[0].thumb, alt: '', loading: 'lazy', width: 480, height: 600 }),
    n === 0 ? h('span', { class: 'flag off' }, t('sold')) : n === 1 && h('span', { class: 'flag' }, t('last')),
    h('div', { class: 'cap' }, h('span', { class: 'price' }, money(p)), h('b', {}, p.title), n > 0 && h('small', {}, have.join(', '))));
}

function productView(id) {
  const p = state.products.find(x => x.id === id);
  if (!p) return [h('div', { class: 'empty' }, h('h2', {}, t('missing')), h('a', { class: 'btn', href: '#shop' }, t('back')))];
  const open = p.sizes.filter(s => s.q);
  if (!open.some(s => s.s === chosen[id])) chosen[id] = open.length === 1 ? open[0].s : '';
  const size = chosen[id], st = state.settings, wa = digits(st.whatsapp), tel = digits(st.phone);
  const need = f => e => { if (chosen[id]) return f?.(e); e.preventDefault(); toast(t('first')); $('sizes').scrollIntoView({ block: 'center' }); };
  const big = h('div', { class: 'big', id: 'big', tabindex: p.photos.length > 1 ? 0 : null }, p.photos.map((ph, i) => h('img', { src: ph.src, alt: i ? `${p.title}, ${i + 1}` : p.title, width: 1200, height: 1500 })));
  return [h('div', { class: 'in product' },
    h('div', {}, big, p.photos.length > 1 && h('div', { class: 'thumbs' }, p.photos.map((ph, i) => h('button', { type: 'button', id: 'th-' + i, 'aria-label': `${t('photo')} ${i + 1}`, onclick: () => $('big').scrollTo({ left: $('big').clientWidth * i, behavior: 'smooth' }) }, h('img', { src: ph.thumb, alt: '' }))))),
    h('div', { class: 'info' },
      h('h1', {}, p.title), h('p', { class: 'price' }, money(p)),
      h('p', { class: 'hint' }, [pick(CATS[p.category]), pick(CONDS[p.condition])].filter(Boolean).join(' · ')),
      h('div', { id: 'sizes' }, h('p', { class: 'label' }, open.length ? t('pick') : t('allSold')),
        h('div', { class: 'sizes' }, p.sizes.map(s => h('button', { type: 'button', class: 'size', id: 's-' + s.s, disabled: !s.q, 'aria-pressed': String(size === s.s), onclick: () => { chosen[id] = s.s; draw(); } }, s.s, h('small', {}, !s.q ? t('sold') : s.q === 1 ? t('last') : `${s.q} ${t('left')}`))))),
      open.length > 0 && h('div', { class: 'buy' },
        wa && h('a', { class: 'btn', target: '_blank', rel: 'noopener', href: `https://wa.me/${wa}?text=${encodeURIComponent(t('waText')({ title: p.title, price: money(p) }, size, store.link?.(p)))}`, onclick: need() }, icon(CHAT), t('whats')),
        tel && h('a', { class: 'btn alt', href: 'tel:+' + tel }, icon(PHONE), `${t('call')} ${st.phone}`),
        btn(t('form'), need(() => orderForm(p, chosen[id])), wa || tel ? 'alt' : ''),
        h('p', { class: 'hint' }, t('noPay'))),
      p.about && h('p', { class: 'about' }, p.about),
      h('div', { class: 'small' }, h('a', { class: 'plainbtn', href: '#shop' }, t('back')), state.admin && h('a', { class: 'plainbtn', href: '#edit-' + p.id }, t('edit')))))];
}

function orderForm(p, size) {
  const name = h('input', { id: 'o-name', autocomplete: 'name', maxlength: 80 }), phone = h('input', { id: 'o-phone', type: 'tel', autocomplete: 'tel', maxlength: 30 }), note = h('textarea', { id: 'o-note', maxlength: 500 }), err = h('p', { class: 'err', role: 'alert' });
  const send = h('button', { class: 'btn' }, t('send'));
  dialog(h('form', { onsubmit: async e => {
    e.preventDefault();
    if (!name.value.trim()) { err.textContent = t('needName'); return name.focus(); }
    if (phone.value.replace(/\D/g, '').length < 9) { err.textContent = t('needPhone'); return phone.focus(); }
    send.disabled = true; err.textContent = '';
    try {
      await store.order({ product: p.id, size, name: name.value.trim(), phone: phone.value.trim(), note: note.value.trim() });
      dialog(h('div', { class: 'box' }, h('h2', {}, t('sent')), h('p', {}, t(state.device ? 'trialSent' : 'sent2')), btn(t('close'), shut)));
    } catch (x) { err.textContent = why(x); send.disabled = false; }
  } }, h('div', {}, h('h2', {}, p.title), h('p', { class: 'hint' }, `${t('sizes')}: ${size} · ${money(p)}`)), field(t('yourName'), name), field(t('yourPhone'), phone), field(t('note'), note), err, h('div', { class: 'acts' }, btn(t('cancel'), shut, 'alt'), send)));
}

// ---- admin ----
function gate() {
  if (!state.canLogin) return [h('div', { class: 'empty' }, h('h2', {}, t('notOwner')), h('a', { class: 'btn', href: '#shop' }, t('back')))];
  const pw = h('input', { id: 'pw', type: 'password', autocomplete: 'current-password' }), err = h('p', { class: 'err', role: 'alert' });
  return [h('form', { class: 'in admin', onsubmit: async e => { e.preventDefault(); try { await store.login(pw.value); draw(); } catch (x) { err.textContent = x.code === 'password' ? t('badPass') : why(x); } } }, h('h1', {}, t('admin')), h('div', { class: 'panel' }, field(t('password'), pw), err, h('button', { class: 'btn' }, t('login'))))];
}

function adminFrame(tab, ...kids) {
  const fresh = state.orders.filter(o => o.status === 'new').length;
  const link = (id, label, n) => h('a', { href: '#' + id, 'aria-current': tab === id ? 'page' : null }, label, n > 0 && h('span', { class: 'count' }, n));
  return [h('div', { class: 'in admin' }, h('nav', { class: 'tabs' }, link('admin', t('items')), link('orders', t('orders'), fresh), link('shop-info', t('details'))), kids)];
}

function itemsView() {
  const demos = state.products.filter(p => p.demo), st = state.settings;
  return adminFrame('admin',
    h('a', { class: 'btn add', href: '#new' }, icon(CAMERA), t('add')),
    !st.phone && !st.whatsapp && h('div', { class: 'note' }, h('span', {}, t('setNum')), h('a', { class: 'btn small', href: '#shop-info' }, t('setNumBtn'))),
    demos.length > 0 && h('div', { class: 'note' }, h('span', {}, t('demoNote')), btn(t('demoDel'), () => ask(t('demoQ'), '', async () => { for (const p of demos) await store.remove(p); }), 'small')),
    state.products.length ? h('div', { class: 'list' }, state.products.map(row)) : h('div', { class: 'empty' }, h('h2', {}, t('noItems')), h('p', {}, t('noItems2')), btn(t('loadDemo'), e => { e.target.disabled = true; attempt(addDemos); }, 'alt')));
}
async function addDemos() {
  for (const p of (await (await fetch('samples/samples.json')).json()).reverse()) await store.save({ ...p, id: newId() });
}
function row(p) {
  const step = (s, by, label) => h('button', { type: 'button', id: `q-${p.id}-${s.s}-${by}`, disabled: by < 0 && !s.q, 'aria-label': `${label} ${s.s}`, onclick: () => attempt(() => store.stock(p, s.s, by)) }, by < 0 ? '−' : '+');
  return h('article', { class: 'item' }, h('img', { src: p.photos[0].thumb, alt: '' }),
    h('div', {}, h('h3', {}, p.title), h('p', { class: 'hint' }, [money(p), p.hidden && t('hidden'), !total(p) && t('sold'), p.demo && t('example')].filter(Boolean).join(' · ')),
      h('div', { class: 'steps' }, p.sizes.map(s => h('div', { class: 'step' }, h('b', {}, s.s), h('div', { class: 'stepper' }, step(s, -1, t('less')), h('span', {}, s.q), step(s, 1, t('more'))))))),
    h('div', { class: 'acts' }, h('a', { class: 'btn alt small', href: '#edit-' + p.id }, t('edit')), btn(p.hidden ? t('show') : t('hide'), () => attempt(() => store.hide(p, !p.hidden)), 'alt small', { id: 'h-' + p.id }), btn(t('del'), () => ask(t('delQ')(p.title), t('delQ2'), () => store.remove(p)), 'alt small')));
}

function ordersView() {
  const when = new Intl.DateTimeFormat(lang() === 'ro' ? 'ro-RO' : 'en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  return adminFrame('orders', state.orders.length ? h('div', { class: 'list' }, state.orders.map(o => h('article', { class: 'order' + (o.status === 'new' ? '' : ' done1') },
    h('p', { class: 'hint' }, when.format(o.created)), h('h3', {}, `${o.title}, ${o.size}`), h('p', {}, `${o.name} · ${money(o)}`), h('a', { href: 'tel:+' + digits(o.phone) }, o.phone), o.note && h('p', {}, o.note),
    h('div', { class: 'acts' }, o.status === 'new' ? btn(t('confirm'), e => { e.currentTarget.disabled = true; attempt(async () => { try { await store.confirm(o); toast(t('confirmOk')); } finally { draw(); } }); }) : h('b', {}, t('confirmed')), btn(t('del'), () => ask(t('orderQ'), '', () => store.dropOrder(o)), 'alt'))))) : h('div', { class: 'empty' }, h('h2', {}, t('noOrders')), h('p', {}, t('noOrders2'))));
}

function settingsView() {
  const st = state.settings, inp = (id, max, more = {}) => h('input', { id: 'set-' + id, value: st[id] || '', maxlength: max, ...more });
  const f = { name: inp('name', 40, { placeholder: t('shop') }), about: inp('about', 200, { placeholder: t('about0') }), whatsapp: inp('whatsapp', 30, { type: 'tel', placeholder: '07xx xxx xxx' }), phone: inp('phone', 30, { type: 'tel', placeholder: '07xx xxx xxx' }) }, err = h('p', { class: 'err', role: 'alert' });
  return adminFrame('shop-info', h('form', { class: 'panel', onsubmit: async e => {
    e.preventDefault(); err.textContent = '';
    for (const k of ['whatsapp', 'phone']) if (f[k].value.trim() && digits(f[k].value).length < 10) { err.textContent = t('badNum'); return f[k].focus(); }
    await attempt(async () => { await store.settings(Object.fromEntries(Object.entries(f).map(([k, x]) => [k, x.value.trim()]))); toast(t('saved')); });
  } }, field(t('sName'), f.name), field(t('sAbout'), f.about), field(t('sWhats'), f.whatsapp, t('sHint')), field(t('sPhone'), f.phone, t('sHint')), err, h('button', { class: 'btn' }, t('save'))), state.canLogin && btn(t('logout'), () => attempt(async () => { await store.logout(); go('shop'); }), 'alt'));
}

// ---- add / edit ----
// Words typed so far are kept on the phone, so a call or a closed tab does not lose them.
const DRAFT = 'shopDraft';
const readDraft = () => { try { return JSON.parse(localStorage[DRAFT] || 'null'); } catch { return null; } };
const LETTERS = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'], NUMBERS = ['34', '36', '38', '40', '42', '44', '46', '48', '50', '52'], SHOES = ['35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '45'], KIDS = ['92', '98', '104', '110', '116', '122', '128', '134', '140', '152', '164'];

function editView(id) {
  const old = id && state.products.find(p => p.id === id);
  if (id && !old) return [h('div', { class: 'empty' }, h('h2', {}, t('missing')), h('a', { class: 'btn', href: '#admin' }, t('items')))];
  const d = { title: '', price: '', category: '', condition: '', about: '', sizes: [], ...(old || readDraft()) };
  d.sizes = d.sizes.map(s => ({ ...s }));
  const pics = (old?.photos || []).map(p => ({ saved: p, url: p.src }));
  const keep = () => { if (!old) try { localStorage[DRAFT] = JSON.stringify({ title: d.title, price: d.price, category: d.category, condition: d.condition, about: d.about, sizes: d.sizes }); } catch {} };
  prepare().catch(() => {}); // fetch the photo tool while they frame the shot

  const shots = h('div', { class: 'shots' }), adders = h('div', { class: 'acts' }), how = h('div', { class: 'panel', style: 'padding:0' }), sizeBox = h('div', { class: 'panel', style: 'padding:0' }), err = h('p', { class: 'err', role: 'alert' });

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
        !p.busy && h('div', { class: 'small' }, p.file && h('button', { type: 'button', class: 'plainbtn', onclick: () => { p.turns++; work(p); } }, t('turn')), i > 0 && h('button', { type: 'button', class: 'plainbtn', onclick: () => { pics.splice(i, 1); pics.unshift(p); drawPics(); } }, t('main')), h('button', { type: 'button', class: 'plainbtn', onclick: () => { pics.splice(i, 1); drawPics(); } }, t('remove'))));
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
    h('div', { class: 'save' }, err, save), h('a', { class: 'plainbtn', href: '#admin' }, t('cancel')))];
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

function draw() {
  const at = page(), id = at.replace(/^(p|edit)-/, ''), adminPage = /^(admin|orders|shop-info|new|edit-.*)$/.test(at);
  const name = state.settings.name || t('shop'), isShop = !adminPage && !at.startsWith('p-');
  document.title = name;
  $('top').replaceChildren(state.device ? h('p', { class: 'trial' }, t('trial')) : '', h('div', { class: 'in' }, h('div', { class: 'bar' }, isShop ? h('h1', {}, name) : h('a', { class: 'name', href: '#shop' }, name),
    h('nav', {}, state.admin && (adminPage ? h('a', { href: '#shop' }, t('seeShop')) : h('a', { href: '#admin' }, t('admin'))), h('button', { type: 'button', id: 'lang', lang: lang() === 'ro' ? 'en' : 'ro', onclick: () => { setLang(lang() === 'ro' ? 'en' : 'ro'); draw(); } }, lang() === 'ro' ? 'English' : 'Română'))),
    isShop && h('div', { class: 'intro' }, h('p', {}, state.settings.about || t('about0')))));
  $('foot').replaceChildren(h('div', { class: 'in' }, h('b', {}, name), state.settings.phone && h('a', { href: 'tel:+' + digits(state.settings.phone) }, state.settings.phone), h('a', { href: '#admin' }, t('admin'))));
  const focus = document.activeElement?.id, rows = [...document.querySelectorAll('.row')].map(r => r.scrollLeft), slide = $('big')?.scrollLeft;
  const view = !state.ready ? [h('p', { class: 'wait' }, t('loading'))] : adminPage && !state.admin ? gate() : at === 'admin' ? itemsView() : at === 'orders' ? ordersView() : at === 'shop-info' ? settingsView() : at === 'new' ? editView() : at.startsWith('edit-') ? editView(id) : at.startsWith('p-') ? productView(id) : shopView();
  $('app').replaceChildren(...view);
  if (last === at) { document.querySelectorAll('.row').forEach((r, i) => r.scrollLeft = rows[i] || 0); if (slide) $('big')?.scrollTo(slide, 0); if (focus) $(focus)?.focus({ preventScroll: true }); }
  last = at;
}
function route() { if ($('dlg').open) shut(); last = ''; draw(); scrollTo(0, 0); }

let shownEdit = false; // a half-filled form is never redrawn by news from the server
let drawn = ''; // redraw only when something really changed, so a tap is never lost to a needless repaint
subscribe(() => { const now = JSON.stringify(state); if (now === drawn) return; drawn = now; if (editing() && state.admin && shownEdit) return; if (!$('app').querySelector('.done')) draw(); shownEdit = editing() && state.admin && state.ready; });
addEventListener('hashchange', () => { if (page() === last) return; route(); shownEdit = editing() && state.admin && state.ready; });
draw();
store.start().catch(e => { console.error(e); if (!state.ready) $('app').replaceChildren(h('div', { class: 'empty' }, h('h2', {}, e.code === 'signin' ? t('signin') : t('oops')))); });
