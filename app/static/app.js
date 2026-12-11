/* Handsgram 1.0 frontend — built from dev/src/*.js */
(function () {
'use strict';
/* ---------------- core.js */
/* ===== core: helpers, icons, state, api, theme, sound, modal/menu ===== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const S = {
  token: localStorage.getItem('handsgram_token'), me: null, chats: new Map(), active: null, ws: null, retries: 0, wasConnected: false,
  drafts: new Map(), config: { ice: null, sms_provider: 'console' }, lastTyping: 0, modalClose: null, modalSeq: 0, call: null,
  filter: 'all', names: new Map(),
};
const chatEls = new Map();
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer:coarse)').matches;
const isMobile = () => matchMedia('(max-width:760px)').matches;

/* ---------- DOM builder */
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v; // only ever used with our own static icon strings
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) { if (kid == null || kid === false) continue; el.append(kid.nodeType ? kid : document.createTextNode(kid)); }
  return el;
}

const nn = (...a) => a.flat().filter(x => x != null && x !== false); // drop null/false before DOM insertion (append(null) would print "null")
/* ---------- icons (own simple stroke set) */
const ICONS = {
  menu: 'M4 6h16M4 12h16M4 18h16', search: 'M10.5 3a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15zM21 21l-5.2-5.2', back: 'M15 5l-7 7 7 7',
  close: 'M6 6l12 12M18 6L6 18', more: 'M12 5.5v.01M12 12v.01M12 18.5v.01', plus: 'M12 5v14M5 12h14', chevron: 'M9 6l6 6-6 6',
  phone: 'M5 4h3.5l1.7 4.2-2.2 1.4a11 11 0 0 0 5.4 5.4l1.4-2.2 4.2 1.7V18a2 2 0 0 1-2 2C9.8 20 4 14.2 4 7a2 2 0 0 1 1-3z',
  video: 'M3 7.5A1.5 1.5 0 0 1 4.5 6h9A1.5 1.5 0 0 1 15 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 3 16.5zM15 10.5l6-3.5v10l-6-3.5',
  attach: 'M20.5 11.5l-8.2 8.2a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4L15 6.5',
  send: 'M21 3L10 14M21 3l-6 18-5-7-7-5z', mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21',
  micoff: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M4 4l16 16',
  videooff: 'M3 7.5A1.5 1.5 0 0 1 4.5 6h9A1.5 1.5 0 0 1 15 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 3 16.5zM15 10.5l6-3.5v10l-6-3.5M3 3l18 18',
  smile: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.5 14a4.5 4.5 0 0 0 7 0M9 9.5v.01M15 9.5v.01', check: 'M4 12.5l5 5L20 6.5',
  check2: 'M1.5 12.5l5 5L17 7M9.5 16l1.5 1.5L22 7', pin: 'M12 17v5M9 3h6l-1 6 3 3v2H7v-2l3-3z',
  bell: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21a2 2 0 0 0 4 0', belloff: 'M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21a2 2 0 0 0 4 0M3 3l18 18',
  lock: 'M6 10V8a6 6 0 0 1 12 0v2M5 10h14v11H5z', user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14a6 6 0 0 1 3.5 6',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 13a7.7 7.7 0 0 0 0-2l2-1.5-2-3.4-2.3.9a7.5 7.5 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7.5 7.5 0 0 0-1.7 1l-2.3-.9-2 3.4 2 1.5a7.7 7.7 0 0 0 0 2l-2 1.5 2 3.4 2.3-.9a7.5 7.5 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.5 7.5 0 0 0 1.7-1l2.3.9 2-3.4z',
  bookmark: 'M6 3h12v18l-6-4-6 4z', trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6', reply: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 6 6v3',
  forward: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0-6 6v3', copy: 'M9 9h11v11H9zM5 15V4h11', edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  file: 'M6 3h8l5 5v13H6zM14 3v5h5', download: 'M12 4v11M7 11l5 5 5-5M5 20h14', play: 'M7 4l13 8-13 8z', pause: 'M7 4h3.5v16H7zM13.5 4H17v16h-3.5z',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M9 9.5v.01', gift: 'M3 9h18v4H3zM5 13h14v8H5zM12 9v12M12 9C9 9 8 5.5 10 5s2 4 2 4zM12 9c3 0 4-3.5 2-4s-2 4-2 4z',
  moon: 'M20 14a8 8 0 1 1-10-10 6.5 6.5 0 0 0 10 10z', devices: 'M7 4h10a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM11 17h2',
  palette: 'M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.5-2s0-2 1.5-2h2a3 3 0 0 0 3-3 9 9 0 0 0-8-11zM7.5 11v.01M10 7.5v.01M14.5 7.5v.01',
  block: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM5.6 5.6l12.8 12.8', diamond: 'M12 3l8 9-8 9-8-9z',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z', speaker: 'M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11',
  speakeroff: 'M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6', link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5v.01', key: 'M14 10a4 4 0 1 0-3.5 4L11 15h2v2h2v2h3v-3l-4.5-4.5',
  logout: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9', hash: 'M5 9h14M5 15h14M10 4L8 20M16 4l-2 16', at: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM16 12v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1',
};
function ic(name, size = 22, cls = '') {
  const filled = name === 'play' || name === 'pause';
  return h('span', { class: 'ic ' + cls, html: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${name === 'more' ? 3.2 : 1.9}" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONS[name] || ''}"/></svg>` });
}
const iconBtn = (name, title, fn, cls = '') => h('button', { class: 'icon-btn ' + cls, title, type: 'button', onclick: fn }, ic(name));

/* ---------- api */
function errText(d) {
  const x = d?.detail ?? d?.message;
  if (typeof x === 'string') return x;
  if (Array.isArray(x)) return x.map(i => i.msg || '').join(', ');
  return 'Не удалось выполнить запрос';
}
async function api(path, { method = 'GET', body, form } = {}) {
  const headers = {}; if (S.token) headers.Authorization = 'Bearer ' + S.token;
  let payload;
  if (form) payload = form; else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(path, { method, headers, body: payload });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && S.token && !path.startsWith('/api/auth/')) { logout(); throw new Error('Сессия завершена, войдите снова'); }
  if (!res.ok) throw new Error(errText(data));
  return data;
}
function upload(path, form, onProgress) { // XHR so we can show progress
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest(); x.open('POST', path); x.setRequestHeader('Authorization', 'Bearer ' + S.token);
    x.upload.onprogress = e => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
    x.onload = () => { let d = {}; try { d = JSON.parse(x.responseText); } catch { /* ignore */ } x.status < 300 ? resolve(d) : reject(new Error(errText(d))); };
    x.onerror = () => reject(new Error('Нет соединения')); x.send(form);
  });
}

/* ---------- small utils */
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2800); }
const pad = n => String(n).padStart(2, '0');
const hm = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
const sameDay = (a, b) => a.toDateString() === b.toDateString();
function dayLabel(d) {
  const t = new Date(); if (sameDay(d, t)) return 'Сегодня';
  const y = new Date(t); y.setDate(t.getDate() - 1); if (sameDay(d, y)) return 'Вчера';
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', ...(d.getFullYear() !== t.getFullYear() ? { year: 'numeric' } : {}) });
}
function listTime(iso) {
  const d = new Date(iso), t = new Date(); if (sameDay(d, t)) return hm(d);
  if ((t - d) / 864e5 < 6) return d.toLocaleDateString('ru-RU', { weekday: 'short' });
  return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + String(d.getFullYear()).slice(2);
}
function presenceText(p) {
  if (!p) return ''; if (p.hidden) return 'был(а) недавно'; if (p.online) return 'в сети'; if (!p.last_seen) return 'был(а) давно';
  const d = new Date(p.last_seen), mins = Math.floor((Date.now() - d) / 60000);
  if (mins < 1) return 'был(а) только что'; if (mins < 60) return `был(а) ${mins} мин. назад`;
  const t = new Date(); if (sameDay(d, t)) return 'был(а) сегодня в ' + hm(d);
  const y = new Date(t); y.setDate(t.getDate() - 1); if (sameDay(d, y)) return 'был(а) вчера в ' + hm(d);
  return 'был(а) ' + pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear();
}
const fmtSize = n => n < 1024 ? n + ' Б' : n < 1048576 ? (n / 1024).toFixed(0) + ' КБ' : (n / 1048576).toFixed(1) + ' МБ';
const fmtDur = s => `${Math.floor(s / 60)}:${pad(Math.floor(s % 60))}`;
const oneLine = s => (s || '').replace(/\s+/g, ' ').trim();
const cleanName = v => String(v || '').trim().replace(/^@+/, '');
const isViewing = () => document.visibilityState === 'visible' && document.hasFocus();
const AV_COLORS = ['#e17076', '#e6944a', '#a695e7', '#6bb85a', '#4cb3b8', '#5b9fd8', '#d96b9b'];
function avatarEl(u, size = 42) {
  const el = h('div', { class: 'avatar', style: `width:${size}px;height:${size}px;font-size:${Math.round(size * .4)}px` });
  if (u.avatar) el.append(h('img', { src: u.avatar, alt: '', draggable: false }));
  else if (u.saved) { el.style.background = 'var(--acc)'; el.append(ic('bookmark', Math.round(size * .5))); }
  else { el.style.background = AV_COLORS[Math.abs(u.id | 0) % AV_COLORS.length]; el.textContent = ([...(u.display_name || '?').trim()][0] || '?').toUpperCase(); }
  return el;
}
function nameEl(u) {
  const w = h('span', { class: 'name' });
  w.append(h('span', { class: 'name-text' + (u.perks ? ' perk n' + u.perks.name_style : ''), text: u.display_name }));
  if (u.perks) { if (u.perks.status_emoji) w.append(h('span', { class: 'status-emoji', text: u.perks.status_emoji })); w.append(h('span', { class: 'badge', text: u.perks.badge })); }
  return w;
}
function linkify(text) {
  const out = []; const re = /https?:\/\/[^\s<>"']+/g; let last = 0, m;
  while ((m = re.exec(text))) {
    const url = m[0].replace(/[.,;:!?)\]]+$/, ''); out.push(text.slice(last, m.index));
    out.push(h('a', { href: url, target: '_blank', rel: 'noopener noreferrer nofollow', text: url })); last = m.index + url.length; re.lastIndex = last;
  }
  out.push(text.slice(last)); return out;
}
function rememberName(u) { if (u && u.id) S.names.set(u.id, u.display_name); }

/* ---------- theme */
function applyTheme() {
  const st = S.me?.settings || {};
  const pref = st.theme || localStorage.getItem('hg_theme') || 'dark';
  const theme = pref === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : pref;
  const hue = st.hue ?? Number(localStorage.getItem('hg_hue') || 209);
  const de = document.documentElement;
  de.dataset.theme = theme; de.style.setProperty('--h', hue); de.style.setProperty('--fs', (st.text_size || 15) + 'px');
  document.body.dataset.wp = st.wallpaper || 'default';
  localStorage.setItem('hg_theme', pref); localStorage.setItem('hg_hue', hue);
  $('meta[name=theme-color]')?.setAttribute('content', theme === 'dark' ? '#17212b' : '#ffffff');
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if ((S.me?.settings?.theme || localStorage.getItem('hg_theme')) === 'auto') applyTheme(); });

/* ---------- sound (generated, no files) */
const Sound = {
  ctx: null,
  unlock() { if (!this.ctx) { try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; } } if (this.ctx.state === 'suspended') this.ctx.resume(); },
  tone(freq, start, dur, vol, type = 'sine') {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, start); g.gain.exponentialRampToValueAtTime(Math.max(vol, 0.0002), start + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g).connect(c.destination); o.start(start); o.stop(start + dur + 0.03);
  },
  play(name, volume = 0.7, soft = false) {
    this.unlock(); if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime, v = 0.22 * volume * (soft ? 0.45 : 1);
    if (name === 'pop') { this.tone(660, t, .14, v); this.tone(990, t + .05, .2, v * .9); }
    else if (name === 'glass') [1760, 2349, 3520].forEach((f, i) => this.tone(f, t, .55 - i * .1, v * (1 - i * .3)));
    else { this.tone(1046.5, t, .3, v, 'triangle'); this.tone(1568, t + .09, .45, v); this.tone(2093, t + .09, .3, v * .3); }
  },
  send() { this.unlock(); if (!this.ctx || this.ctx.state !== 'running') return; const t = this.ctx.currentTime; this.tone(880, t, .09, .03); this.tone(1175, t + .05, .1, .025); },
};
['pointerdown', 'keydown', 'touchstart'].forEach(ev => document.addEventListener(ev, () => Sound.unlock(), { passive: true }));

/* ---------- modal / sheet / menu / confirm */
function showModal(content, onclose) { S.modalSeq++; const m = $('#modal'); m.classList.remove('closing'); S.modalClose = onclose || null; m.replaceChildren(content); m.classList.remove('hidden'); }
function closeModal() {
  const m = $('#modal'); if (m.classList.contains('hidden') || m.classList.contains('closing')) return;
  const fn = S.modalClose; S.modalClose = null;
  if (reduceMotion) { m.classList.add('hidden'); m.replaceChildren(); }
  else { m.classList.add('closing'); const seq = ++S.modalSeq; setTimeout(() => { if (S.modalSeq !== seq) return; m.classList.add('hidden'); m.classList.remove('closing'); m.replaceChildren(); }, 170); }
  if (fn) fn();
}
$('#modal').addEventListener('mousedown', e => { if (e.target.id === 'modal') closeModal(); });
function sheetWith(title, body, back, actions) {
  return h('div', { class: 'sheet' }, h('div', { class: 'sheet-head' },
    back ? iconBtn('back', 'Назад', back) : null, h('div', { class: 'sheet-title', text: title }), actions || null, iconBtn('close', 'Закрыть', closeModal)), body);
}
// show a sheet; if one is open already swap its content in place with a slide instead of re-opening it
function presentSheet(title, body, back, quiet, actions) {
  const built = sheetWith(title, body, back, actions); built.classList.add('live');
  const m = $('#modal'), cur = $('.sheet.live', m);
  if (cur && !m.classList.contains('hidden') && !m.classList.contains('closing')) { cur.replaceChildren(...built.childNodes); cur.scrollTop = 0; if (!quiet && !reduceMotion) body.classList.add('page-in'); }
  else showModal(built);
}
function confirmDialog(text, ok = 'Да', danger = true, extra) {
  return new Promise(res => {
    const done = v => { res(v); closeModal(); };
    showModal(h('div', { class: 'sheet small' }, h('div', { class: 'pad' }, h('p', { class: 'confirm-text', text }), extra || null),
      h('div', { class: 'pad row-btns' }, h('button', { class: 'btn', text: 'Отмена', onclick: () => done(false) }), h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), text: ok, onclick: () => done(true) }))), () => res(false));
  });
}
function hideCtx() { $('#ctx').classList.add('hidden'); }
function openMenu(x, y, items, top) {
  const ctx = $('#ctx');
  ctx.replaceChildren(...(top ? [top] : []), ...items.filter(Boolean).map(it => h('button', { class: it.cls || '', onclick: e => { e.stopPropagation(); hideCtx(); it.fn(); } }, it.icon ? ic(it.icon, 19) : null, h('span', { text: it.label }))));
  ctx.classList.remove('hidden');
  const w = ctx.offsetWidth, hh = ctx.offsetHeight, px = Math.max(8, Math.min(x, innerWidth - w - 8)), py = Math.max(8, Math.min(y, innerHeight - hh - 8));
  ctx.style.left = px + 'px'; ctx.style.top = py + 'px'; ctx.style.transformOrigin = `${x > innerWidth / 2 ? 'right' : 'left'} ${y > innerHeight / 2 ? 'bottom' : 'top'}`;
}
document.addEventListener('click', () => hideCtx());

/* ---------- ripple */
const RIPPLE = '.chat-item,.row,.btn,.result,.ctx button,.icon-btn,.act-btn,.tab,.tile,.shop-item,.seg button,.drawer-item,.fab,.folder';
document.addEventListener('pointerdown', e => {
  if (reduceMotion) return; const t = e.target.closest(RIPPLE); if (!t || t.disabled) return;
  const r = t.getBoundingClientRect(), sz = Math.max(r.width, r.height) * 2; t.classList.add('rp-host');
  const rp = h('span', { class: 'ripple', style: `width:${sz}px;height:${sz}px;left:${e.clientX - r.left - sz / 2}px;top:${e.clientY - r.top - sz / 2}px` });
  t.append(rp); setTimeout(() => rp.remove(), 650);
}, { passive: true });

/* ---------------- chats.js */
/* ===== chat list, folders, sidebar search, open/close chat, header ===== */
const chatSubject = c => c.kind === 'group' ? { id: c.id + 2, display_name: c.title, avatar: null }
  : c.kind === 'saved' ? { id: 0, saved: true, display_name: 'Избранное' } : (c.peer || { id: 0, display_name: c.title });
const chatTitle = c => c.kind === 'saved' ? 'Избранное' : c.title;

function upsertChat(chat) {
  let c = S.chats.get(chat.id);
  if (c) Object.assign(c, chat); else { c = chat; S.chats.set(chat.id, c); }
  if (c.peer) rememberName(c.peer);
  if (S.active && S.active.id === c.id) S.active.chat = c;
  refreshChat(c); updateTitleBadge(); return c;
}
function refreshChat(c) { renderChatList(); if (S.active && S.active.id === c.id) updateHeader(); }
async function loadChats() {
  const d = await api('/api/chats'); const seen = new Set(d.chats.map(c => c.id));
  for (const c of d.chats) { const old = S.chats.get(c.id); S.chats.set(c.id, old ? Object.assign(old, c) : c); if (c.peer) rememberName(c.peer); }
  for (const id of [...S.chats.keys()]) if (!seen.has(id) && !(S.active && S.active.id === id)) S.chats.delete(id);
  if (S.active) S.active.chat = S.chats.get(S.active.id) || S.active.chat;
  renderChatList(); updateTitleBadge();
}

/* ---------- typing text */
function typingUsers(c) { return c.typing ? Object.entries(c.typing).map(([id, t]) => ({ id: +id, action: t.action })) : []; }
function typingText(c) {
  const us = typingUsers(c); if (!us.length) return '';
  if (c.kind !== 'group') return us[0].action === 'voice' ? 'записывает голосовое…' : 'печатает…';
  const names = us.map(u => (S.names.get(u.id) || 'Кто-то').split(' ')[0]);
  return names.length === 1 ? `${names[0]} ${us[0].action === 'voice' ? 'записывает голосовое…' : 'печатает…'}` : `${names.slice(0, 2).join(', ')} печатают…`;
}

/* ---------- list rendering: nodes are updated in place, never recreated */
function buildChatItem(c) {
  const el = h('div', { class: 'chat-item enter', dataset: { id: c.id } });
  el._r = { avWrap: h('div', { class: 'av-wrap' }), name: h('div', { class: 'ci-name' }), time: h('span', { class: 'ci-time' }), tick: h('span', { class: 'ci-tick' }),
    preview: h('span', { class: 'ci-preview' }), unread: h('span', { class: 'ci-unread' }), pin: h('span', { class: 'ci-pin hidden' }, ic('pin', 15)), dot: h('i', { class: 'dot' }), sig: '' };
  const r = el._r;
  el.append(r.avWrap, h('div', { class: 'ci-main' }, h('div', { class: 'ci-top' }, r.name, h('span', { class: 'ci-meta' }, r.tick, r.time)), h('div', { class: 'ci-bottom' }, r.preview, r.pin, r.unread)));
  el.addEventListener('click', () => { if (el._lp) { el._lp = false; return; } openChat(c.id); });
  el.addEventListener('contextmenu', e => { e.preventDefault(); openChatMenu(e.clientX, e.clientY, S.chats.get(c.id)); });
  let lp; el.addEventListener('touchstart', e => { const t = e.touches[0]; lp = setTimeout(() => { el._lp = true; openChatMenu(t.clientX, t.clientY, S.chats.get(c.id)); }, 520); }, { passive: true });
  ['touchend', 'touchmove', 'touchcancel'].forEach(ev => el.addEventListener(ev, () => clearTimeout(lp), { passive: true }));
  el.addEventListener('animationend', e => { if (e.animationName === 'itemIn') el.classList.remove('enter'); });
  return el;
}
function updateChatItem(el, c) {
  const r = el._r, subj = chatSubject(c), perks = c.peer?.perks;
  const sig = [subj.avatar, chatTitle(c), JSON.stringify(perks), c.kind, c.muted].join('|');
  if (r.sig !== sig) {
    r.sig = sig; r.avWrap.replaceChildren(avatarEl(subj, 54), r.dot);
    r.name.replaceChildren(...nn(c.kind === 'group' ? ic('users', 15, 'ci-kind') : null, nameEl({ display_name: chatTitle(c), perks: c.kind === 'private' ? perks : null }), c.muted ? ic('belloff', 14, 'ci-muted') : null));
  }
  r.dot.classList.toggle('on', !!(c.kind === 'private' && c.presence?.online && !c.presence.hidden));
  el.classList.toggle('active', !!(S.active && S.active.id === c.id));
  r.time.textContent = c.last ? listTime(c.last.created_at) : '';
  const typing = typingText(c), draft = S.drafts.get(c.id), isActive = S.active && S.active.id === c.id;
  r.preview.className = 'ci-preview'; r.preview.replaceChildren();
  if (typing) { r.preview.classList.add('typing'); r.preview.textContent = typing; }
  else if (draft && !isActive) r.preview.append(h('span', { class: 'ci-draft', text: 'Черновик: ' }), oneLine(draft));
  else if (c.last) {
    const mine = c.last.sender_id === S.me.id;
    const who = mine ? 'Вы: ' : (c.kind === 'group' && c.last.kind !== 'system' ? (c.last.sender_name || '').split(' ')[0] + ': ' : '');
    r.preview.append(...nn(who ? h('span', { class: 'ci-who', text: who }) : null, oneLine(c.last.preview)));
  }
  const showTick = c.last && c.last.sender_id === S.me.id && c.kind !== 'saved' && c.last.kind !== 'system' && c.last.kind !== 'call';
  r.tick.replaceChildren(); r.tick.className = 'ci-tick';
  if (showTick) { const read = c.peer_read != null && c.peer_read >= c.last.id; r.tick.append(ic(read ? 'check2' : 'check', 17)); if (read) r.tick.classList.add('read'); }
  const un = c.unread > 0 ? c.unread : 0;
  r.unread.classList.toggle('hidden', !un); r.unread.textContent = un > 99 ? '99+' : un;
  if (un && r.lastUnread !== undefined && r.lastUnread !== un) { r.unread.classList.remove('bump'); void r.unread.offsetWidth; r.unread.classList.add('bump'); }
  r.lastUnread = un; r.unread.classList.toggle('muted', !!c.muted); r.pin.classList.toggle('hidden', !(c.pinned && !un));
}
function renderFolders(all) {
  const bar = $('#folders'); const defs = [['all', 'Все'], ['private', 'Личные'], ['group', 'Группы']];
  const count = f => all.filter(c => f === 'all' || (f === 'group' ? c.kind === 'group' : c.kind !== 'group')).reduce((n, c) => n + (c.muted ? 0 : (c.unread > 0 ? 1 : 0)), 0);
  if (!bar._built) { bar._built = true; bar.append(...defs.map(([k, t]) => h('button', { class: 'folder', dataset: { k }, onclick: () => { S.filter = k; renderChatList(); } }, h('span', { text: t }), h('b', { class: 'fcount hidden' })))); }
  $$('.folder', bar).forEach(b => { const k = b.dataset.k, n = count(k); b.classList.toggle('on', S.filter === k); const f = $('.fcount', b); f.textContent = n; f.classList.toggle('hidden', !n); });
}
function renderChatList() {
  const list = $('#chatList'); if (!S.me) return;
  const all = [...S.chats.values()].filter(c => c.last);
  const items = all.filter(c => S.filter === 'all' || (S.filter === 'group' ? c.kind === 'group' : c.kind !== 'group'))
    .sort((a, b) => (b.pinned | 0) - (a.pinned | 0) || b.last.id - a.last.id);
  renderFolders(all);
  const empty = $('#listEmpty'); empty.classList.toggle('hidden', items.length > 0);
  const before = new Map(); if (!reduceMotion) for (const [id, el] of chatEls) before.set(id, el.offsetTop);
  const keep = new Set();
  items.forEach((c, i) => {
    let el = chatEls.get(c.id); if (!el) { el = buildChatItem(c); chatEls.set(c.id, el); }
    updateChatItem(el, c); if (list.children[i] !== el) list.insertBefore(el, list.children[i] || null); keep.add(c.id);
  });
  for (const [id, el] of chatEls) if (!keep.has(id)) { el.remove(); chatEls.delete(id); }
  const moved = [];
  for (const [id, el] of chatEls) { const b = before.get(id); if (b == null) continue; const d = b - el.offsetTop; if (!d) continue; el.style.transition = 'none'; el.style.transform = `translateY(${d}px)`; moved.push(el); }
  if (moved.length) { void list.offsetWidth; requestAnimationFrame(() => moved.forEach(el => { el.style.transition = 'transform .3s cubic-bezier(.2,.8,.2,1)'; el.style.transform = ''; el.addEventListener('transitionend', () => { el.style.transition = ''; }, { once: true }); })); }
}
function updateTitleBadge() {
  let n = 0; for (const c of S.chats.values()) if (c.last && !c.muted) n += c.unread > 0 ? c.unread : 0;
  document.title = (n ? `(${n > 99 ? '99+' : n}) ` : '') + 'Handsgram';
}

/* ---------- chat menu (list item / header) */
function openChatMenu(x, y, c, full) {
  if (!c) return; const isPriv = c.kind === 'private';
  openMenu(x, y, [
    full && { icon: c.kind === 'group' ? 'users' : 'user', label: c.kind === 'group' ? 'Информация о группе' : 'Профиль', fn: () => openChatInfo(c) },
    full && isPriv && { icon: 'gift', label: 'Подарить подарок', fn: () => openGifts() },
    { icon: 'pin', label: c.pinned ? 'Открепить чат' : 'Закрепить чат', fn: () => patchChat(c, { pinned: !c.pinned }) },
    { icon: c.muted ? 'bell' : 'belloff', label: c.muted ? 'Включить уведомления' : 'Выключить уведомления', fn: () => patchChat(c, { muted: !c.muted }) },
    { icon: 'trash', label: 'Очистить историю', fn: () => clearChat(c), cls: 'danger' },
    isPriv && (c.blocked_by_me ? { icon: 'block', label: 'Разблокировать', fn: () => blockUser(c.peer, false) } : { icon: 'block', label: 'Заблокировать', fn: () => blockUser(c.peer, true), cls: 'danger' }),
    c.kind === 'group' && { icon: 'logout', label: 'Покинуть группу', fn: () => leaveGroup(c), cls: 'danger' },
  ]);
}
async function patchChat(c, patch) { try { const r = await api('/api/chats/' + c.id, { method: 'PATCH', body: patch }); upsertChat(r.chat); } catch (e) { toast(e.message); } }
async function clearChat(c) {
  if (!(await confirmDialog('Очистить историю у вас? У других участников она останется.', 'Очистить'))) return;
  try { const r = await api(`/api/chats/${c.id}/clear`, { method: 'POST' }); upsertChat(r.chat); if (S.active && S.active.id === c.id) reloadActive(); } catch (e) { toast(e.message); }
}
async function blockUser(u, on) {
  if (on && !(await confirmDialog(`Заблокировать ${u.display_name}? Он не сможет писать и звонить вам.`, 'Заблокировать'))) return;
  try { await api(`/api/users/${u.id}/block`, { method: on ? 'POST' : 'DELETE' }); toast(on ? 'Заблокирован' : 'Разблокирован'); } catch (e) { toast(e.message); }
}
async function leaveGroup(c) {
  if (!(await confirmDialog(`Покинуть группу «${c.title}»?`, 'Покинуть'))) return;
  try { await api(`/api/chats/${c.id}/members/${S.me.id}`, { method: 'DELETE' }); } catch (e) { toast(e.message); }
}

/* ---------- sidebar search */
const searchInput = $('#userSearch'); let searchTimer;
function hideSearch() { $('#searchResults').classList.add('hidden'); $('#searchClear').classList.add('hidden'); }
function clearSearch() { searchInput.value = ''; hideSearch(); }
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer); const q = searchInput.value.trim();
  $('#searchClear').classList.toggle('hidden', !q);
  if (!q) { $('#searchResults').classList.add('hidden'); return; }
  renderSearch(q, null); if (cleanName(q).length >= 2) searchTimer = setTimeout(() => runSearch(q), 220);
});
$('#searchClear').addEventListener('click', () => { clearSearch(); searchInput.focus(); });
function renderSearch(q, people) {
  const box = $('#searchResults'); box.classList.remove('hidden'); const ql = q.toLowerCase().replace(/^@/, '');
  const local = [...S.chats.values()].filter(c => c.last && chatTitle(c).toLowerCase().includes(ql) || (c.peer?.username || '').includes(ql) && c.last);
  const parts = [];
  if (local.length) parts.push(h('div', { class: 'sec-label', text: 'Чаты' }), ...local.slice(0, 8).map(c => h('button', { class: 'result', onclick: () => { clearSearch(); openChat(c.id); } }, avatarEl(chatSubject(c), 46), h('div', { class: 'grow' }, nameEl({ display_name: chatTitle(c), perks: c.peer?.perks }), h('small', { text: c.kind === 'group' ? `${c.members_count} участн.` : c.peer?.username ? '@' + c.peer.username : '' })))));
  if (people && people.length) parts.push(h('div', { class: 'sec-label', text: 'Люди' }), ...people.map(u => h('button', { class: 'result', onclick: () => { clearSearch(); startChatWith(u); } }, avatarEl(u, 46), h('div', { class: 'grow' }, nameEl(u), h('small', { text: (u.collectible ? '◆ ' : '') + '@' + u.username })))));
  if (!parts.length) parts.push(h('div', { class: 'search-note', text: people ? 'Ничего не найдено' : 'Поиск…' }));
  box.replaceChildren(...parts);
}
async function runSearch(q) {
  try { const d = await api('/api/users/search?q=' + encodeURIComponent(q)); if (searchInput.value.trim() !== q) return; renderSearch(q, d.users); } catch (e) { toast(e.message); }
}
async function startChatWith(u) {
  try { const { chat } = await api('/api/chats/private', { method: 'POST', body: { user_id: u.id } }); if (!S.chats.has(chat.id)) S.chats.set(chat.id, chat); else Object.assign(S.chats.get(chat.id), chat); openChat(chat.id); }
  catch (e) { toast(e.message); }
}
async function openSaved() { try { const { chat } = await api('/api/chats/saved', { method: 'POST' }); if (!S.chats.has(chat.id)) S.chats.set(chat.id, chat); openChat(chat.id); } catch (e) { toast(e.message); } }

/* ---------- open / close */
function closeChat() {
  if (S.active) saveDraft(); S.active = null; hideCtx(); closeEmoji(); closeChatSearch();
  const app = $('#appView');
  const finish = () => { if (S.active) { app.classList.remove('leaving'); return; } $('#chatView').classList.add('hidden'); $('#emptyState').classList.remove('hidden'); app.classList.remove('in-chat', 'leaving'); };
  if (isMobile() && app.classList.contains('in-chat') && !reduceMotion) { app.classList.add('leaving'); setTimeout(finish, 240); } else finish();
  renderChatList();
}
async function openChat(id) {
  if (S.active && S.active.id === id) { $('#messageInput').focus(); return; }
  if (S.active) saveDraft(); closeChatSearch();
  let chat = S.chats.get(id);
  if (!chat) { try { chat = (await api('/api/chats/' + id)).chat; S.chats.set(id, chat); } catch (e) { toast(e.message); return; } }
  const a = S.active = { id, chat, messages: [], ids: new Set(), hasMore: false, hasNewer: false, loading: false, newBelow: 0, reply: null, edit: null, hsig: '' };
  $('#emptyState').classList.add('hidden'); $('#chatView').classList.remove('hidden'); $('#appView').classList.remove('leaving'); $('#appView').classList.add('in-chat');
  $('#messages').replaceChildren(h('div', { class: 'spacer' })); hideToBottom(); closeEmoji(); setBar(null); stopVoiceUI();
  const input = $('#messageInput'); input.value = S.drafts.get(id) || ''; autosize(); updateHeader(); renderChatList();
  try {
    const [msgs, fresh] = await Promise.all([api(`/api/chats/${id}/messages?limit=50`), api('/api/chats/' + id)]);
    if (S.active !== a) return;
    a.messages = msgs.messages; a.ids = new Set(a.messages.map(m => m.id)); a.hasMore = msgs.has_more;
    upsertChat(fresh.chat); renderMessages(true); scrollBottom(); if (isViewing()) markRead();
  } catch (e) { toast(e.message); }
  if (!coarse) input.focus();
}
async function reloadActive() {
  const a = S.active; if (!a) return; const box = $('#messages'), stick = nearBottom(box);
  const [msgs, fresh] = await Promise.all([api(`/api/chats/${a.id}/messages?limit=50`), api('/api/chats/' + a.id)]);
  if (S.active !== a) return;
  a.messages = msgs.messages; a.ids = new Set(a.messages.map(m => m.id)); a.hasMore = msgs.has_more; a.hasNewer = false; a.newBelow = 0;
  upsertChat(fresh.chat); const top = box.scrollTop; renderMessages(); if (stick) scrollBottom(); else box.scrollTop = top; if (isViewing()) markRead();
}

/* ---------- header */
const hdr = $('#chatHeader');
const headBtns = {
  search: iconBtn('search', 'Поиск по чату', () => openChatSearch()),
  call: iconBtn('phone', 'Позвонить', () => startCall(false)),
  video: iconBtn('video', 'Видеозвонок', () => startCall(true)),
  more: iconBtn('more', 'Ещё', e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); openChatMenu(r.right - 240, r.bottom + 4, S.active?.chat, true); }),
};
hdr.append(iconBtn('back', 'Назад', () => closeChat(), 'back'),
  h('button', { class: 'peer', id: 'peerBtn', onclick: () => S.active && openChatInfo(S.active.chat) }, h('span', { id: 'peerAvatar' }), h('span', { class: 'peer-text' }, h('span', { id: 'peerName', class: 'peer-name' }), h('span', { id: 'peerStatus', class: 'status' }))),
  headBtns.search, headBtns.call, headBtns.video, headBtns.more);
function updateHeader() {
  const a = S.active; if (!a) return; const c = a.chat, subj = chatSubject(c);
  const sig = [subj.avatar, chatTitle(c), JSON.stringify(c.peer?.perks)].join('|');
  if (a.hsig !== sig) { a.hsig = sig; $('#peerAvatar').replaceChildren(avatarEl(subj, 42)); $('#peerName').replaceChildren(nameEl({ display_name: chatTitle(c), perks: c.kind === 'private' ? c.peer?.perks : null })); }
  const st = $('#peerStatus'), typing = typingText(c);
  let key, cls = 'status';
  if (typing) { key = 'T' + typing; cls += ' typing'; }
  else if (c.kind === 'group') key = `${c.members_count} участн.`;
  else if (c.kind === 'saved') key = 'сообщения для себя';
  else { key = presenceText(c.presence); if (c.presence?.online && !c.presence.hidden) cls += ' online'; }
  if (a.skey !== key) {
    st.className = cls; if (typing) st.replaceChildren(typing.replace('…', ''), h('span', { class: 'dots' }, h('i'), h('i'), h('i'))); else st.textContent = key;
    if (a.skey !== undefined && !reduceMotion) st.classList.add('fade'); a.skey = key;
  }
  const priv = c.kind === 'private'; headBtns.call.classList.toggle('hidden', !priv); headBtns.video.classList.toggle('hidden', !priv);
  headBtns.call.disabled = headBtns.video.disabled = !!(c.blocked_by_me || c.blocked_me);
  updatePinBar(); updateComposerState();
}
setInterval(() => { const a = S.active; if (a && !typingText(a.chat)) updateHeader(); }, 20000);

/* ---------------- messages.js */
/* ===== messages: rendering, live events, scrolling ===== */
const nearBottom = (b, t = 120) => b.scrollHeight - b.scrollTop - b.clientHeight < t;
const NO_JOIN = ['system', 'call', 'gift'];
function canJoin(a, b) { return a.sender_id === b.sender_id && !NO_JOIN.includes(a.kind) && !NO_JOIN.includes(b.kind) && sameDay(new Date(a.created_at), new Date(b.created_at)) && (new Date(b.created_at) - new Date(a.created_at)) < 300000; }

function metaEl(m, mine) {
  const c = S.active?.chat;
  return h('span', { class: 'meta' }, m.edited_at ? h('span', { class: 'edited', text: 'изм.' }) : null, h('span', { text: hm(new Date(m.created_at)) }), mine && c && c.kind !== 'saved' ? h('span', { class: 'tick' }) : null);
}
function setTick(row, id) {
  const t = $('.tick', row); if (!t) return; const pr = S.active?.chat.peer_read, read = pr != null && pr >= id;
  t.replaceChildren(ic(read ? 'check2' : 'check', 16)); t.classList.toggle('read', read);
}
function updateTicks() { $$('#messages .msg.out').forEach(row => setTick(row, +row.dataset.id)); }

function replyRef(r) {
  if (r.deleted) return h('div', { class: 'reply-ref' }, h('b', { text: 'Ответ' }), h('span', { text: 'Сообщение удалено' }));
  return h('div', { class: 'reply-ref', onclick: e => { e.stopPropagation(); jumpTo(r.id); } }, h('b', { text: r.sender_id === S.me.id ? 'Вы' : r.name }), h('span', { text: oneLine(r.text) }));
}
function fillReactions(rx, m) {
  const rs = m.reactions || {}, keys = Object.keys(rs), old = rx._keys || [];
  rx.replaceChildren(...keys.map(e => h('button', { class: 'rx-chip' + (rs[e].includes(S.me.id) ? ' mine' : '') + (old.includes(e) ? '' : ' new'), type: 'button', onclick: ev => { ev.stopPropagation(); reactTo(m, e); } }, h('span', { text: e }), rs[e].length > 1 ? h('b', { text: String(rs[e].length) }) : null)));
  rx._keys = keys; rx.classList.toggle('hidden', !keys.length);
}
function sysEl(m) { return h('div', { class: 'msg sys-row', dataset: { id: m.id } }, h('div', { class: 'sys-pill' }, h('span', { text: m.body }), m.kind === 'call' ? h('small', { text: hm(new Date(m.created_at)) }) : null)); }
function bindMsgMenu(row, m) {
  row.addEventListener('contextmenu', e => { e.preventDefault(); openMsgMenu(e.clientX, e.clientY, m); });
  let lp; row.addEventListener('touchstart', e => { const t = e.touches[0]; lp = setTimeout(() => openMsgMenu(t.clientX, t.clientY, m), 480); }, { passive: true });
  ['touchend', 'touchmove', 'touchcancel'].forEach(ev => row.addEventListener(ev, () => clearTimeout(lp), { passive: true }));
  row.addEventListener('dblclick', () => { if (m.kind !== 'call' && m.kind !== 'system') startReply(m); });
}
function giftEl(m) {
  const mine = m.sender_id === S.me.id, g = m.gift;
  const card = h('div', { class: 'gift-card', style: `--gh:${g.hue}` }, h('div', { class: 'gift-art' }, h('span', { class: 'gift-emoji', text: g.emoji })),
    h('div', { class: 'gift-from', text: mine ? 'Вы отправили подарок' : `${m.sender_name} дарит вам подарок` }), h('div', { class: 'gift-name', text: g.name }),
    g.note ? h('div', { class: 'gift-note', text: g.note }) : null, g.supply ? h('div', { class: 'gift-num', text: `Лимитированный · №${g.number} из ${g.supply}` }) : null,
    h('div', { class: 'gift-time', text: hm(new Date(m.created_at)) }));
  const row = h('div', { class: 'msg gift-row', dataset: { id: m.id } }, card); bindMsgMenu(row, m); return row;
}
function photoEl(m) {
  const w = m.media.w || 0, hh = m.media.h || 0; let dw = 300;
  if (w && hh) dw = Math.round(w * Math.min(1, 320 / w, 380 / hh));
  const img = h('img', { src: m.media.url, alt: '', loading: 'lazy', draggable: false, style: w && hh ? `aspect-ratio:${w}/${hh}` : 'aspect-ratio:4/3' });
  img.addEventListener('click', () => openLightbox(m)); return h('div', { class: 'photo', style: `width:${dw}px` }, img);
}
function fileEl(m) {
  const ext = ((m.media.name.split('.').pop() || '').slice(0, 4) || '').toUpperCase();
  return h('a', { class: 'file', href: m.media.url, target: '_blank', rel: 'noopener' }, h('span', { class: 'fico' }, ext && ext.length <= 4 && m.media.name.includes('.') ? ext : ic('file', 22)),
    h('span', { class: 'finfo' }, h('b', { text: m.media.name }), h('small', { text: fmtSize(m.media.size) })), h('span', { class: 'fdl' }, ic('download', 20)));
}
let curVoice = null;
function voiceEl(m) {
  const bars = Array.from({ length: 34 }, (_, i) => h('i', { style: `height:${18 + ((m.id * 37 + i * 53) % 74)}%` }));
  const btn = h('button', { class: 'vplay', type: 'button' }, ic('play', 20)), dur = h('span', { class: 'vdur', text: fmtDur(m.media.dur || 0) }), wave = h('div', { class: 'wave' }, bars);
  const box = h('div', { class: 'voice' }, btn, h('div', { class: 'vcol' }, wave, dur)); let audio;
  const paint = () => { const r = audio && audio.duration ? audio.currentTime / audio.duration : 0; bars.forEach((b, i) => b.classList.toggle('played', i / bars.length < r)); };
  const ensure = () => {
    if (audio) return audio; audio = new Audio(m.media.url); audio.preload = 'metadata';
    audio.onloadedmetadata = () => { if (!m.media.dur && isFinite(audio.duration)) dur.textContent = fmtDur(audio.duration); };
    audio.ontimeupdate = () => { paint(); dur.textContent = fmtDur(audio.currentTime); };
    audio.onplay = () => { btn.replaceChildren(ic('pause', 20)); curVoice = box; };
    audio.onpause = () => btn.replaceChildren(ic('play', 20));
    audio.onended = () => { audio.currentTime = 0; paint(); dur.textContent = fmtDur(m.media.dur || audio.duration || 0); }; return audio;
  };
  box._stop = () => audio && audio.pause();
  btn.addEventListener('click', () => { if (curVoice && curVoice !== box) curVoice._stop(); const a = ensure(); a.paused ? a.play().catch(() => toast('Этот браузер не может воспроизвести запись')) : a.pause(); });
  wave.addEventListener('click', e => { const a = ensure(); const r = wave.getBoundingClientRect(); const go = () => { a.currentTime = ((e.clientX - r.left) / r.width) * a.duration; }; isFinite(a.duration) ? go() : a.addEventListener('loadedmetadata', go, { once: true }); });
  return box;
}
function messageEl(m, prev, next) {
  if (m.kind === 'system' || m.kind === 'call') return sysEl(m);
  if (m.kind === 'gift' && m.gift) return giftEl(m);
  const c = S.active.chat, mine = m.sender_id === S.me.id, grp = c.kind === 'group' && !mine;
  const jp = prev && canJoin(prev, m), jn = next && canJoin(m, next);
  const row = h('div', { class: `msg ${mine ? 'out' : 'in'}${jp ? '' : ' first'}${jn ? '' : ' last'}${grp ? ' grp' : ''}`, dataset: { id: m.id } });
  if (grp) row.append(h('div', { class: 'av-slot' }, jn ? null : avatarEl({ id: m.sender_id, display_name: m.sender_name, avatar: m.sender_avatar }, 34)));
  const bubble = h('div', { class: 'bubble' + (m.kind === 'image' && !m.body ? ' media-only' : '') + (m.kind === 'voice' ? ' voice-b' : '') });
  if (grp && !jp) bubble.append(h('div', { class: 'sender', style: `color:${AV_COLORS[m.sender_id % 7]}`, text: m.sender_name }));
  if (m.fwd) bubble.append(h('div', { class: 'fwd' }, 'Переслано от ', h('b', { text: m.fwd.name })));
  if (m.reply) bubble.append(replyRef(m.reply));
  const meta = metaEl(m, mine);
  if (m.kind === 'image') { const p = photoEl(m); if (!m.body) p.append(meta); bubble.append(p); if (m.body) bubble.append(h('div', { class: 'text' }, h('span', {}, linkify(m.body)), meta)); }
  else if (m.kind === 'file') { bubble.append(fileEl(m)); if (m.body) bubble.append(h('div', { class: 'text' }, h('span', {}, linkify(m.body)), meta)); else bubble.append(h('div', { class: 'meta-line' }, meta)); }
  else if (m.kind === 'voice') { bubble.append(voiceEl(m), h('div', { class: 'meta-line' }, meta)); }
  else bubble.append(h('div', { class: 'text' }, h('span', {}, linkify(m.body)), meta));
  const rx = h('div', { class: 'rx' }); fillReactions(rx, m); bubble.append(rx);
  row.append(bubble); bindMsgMenu(row, m); if (mine) setTick(row, m.id); return row;
}
function renderMessages(anim) {
  const a = S.active, box = $('#messages'), frag = document.createDocumentFragment(); frag.append(h('div', { class: 'spacer' })); let prev = null;
  a.messages.forEach((m, i) => {
    if (!prev || !sameDay(new Date(prev.created_at), new Date(m.created_at))) frag.append(h('div', { class: 'day', text: dayLabel(new Date(m.created_at)) }));
    frag.append(messageEl(m, prev && sameDay(new Date(prev.created_at), new Date(m.created_at)) ? prev : null, a.messages[i + 1])); prev = m;
  });
  box.replaceChildren(frag);
  if (anim && !reduceMotion) { box.classList.remove('swap'); void box.offsetWidth; box.classList.add('swap'); }
}

/* ---------- scrolling */
function scrollBottom(smooth) {
  const b = $('#messages');
  if (smooth === true && !reduceMotion) b.scrollTo({ top: b.scrollHeight, behavior: 'smooth' });
  else { b.scrollTop = b.scrollHeight; requestAnimationFrame(() => { b.scrollTop = b.scrollHeight; }); }
  if (S.active) S.active.newBelow = 0; hideToBottom();
}
function hideToBottom() { $('#toBottom').classList.add('hidden'); $('#toBottomCount').classList.add('hidden'); }
function showToBottom() { $('#toBottom').classList.remove('hidden'); const n = S.active?.newBelow || 0, c = $('#toBottomCount'); c.classList.toggle('hidden', !n); c.textContent = n; }
$('#toBottom').addEventListener('click', async () => { const a = S.active; if (!a) return; if (a.hasNewer) { await reloadActive(); scrollBottom(); } else scrollBottom(true); });
$('#messages').addEventListener('scroll', () => {
  const b = $('#messages'), a = S.active; if (!a) return;
  if (a.hasNewer || !nearBottom(b, 300)) showToBottom(); else hideToBottom();
  if (!a.hasNewer && nearBottom(b, 60)) { a.newBelow = 0; hideToBottom(); if (isViewing()) markRead(); }
  if (b.scrollTop < 150) loadOlder(); if (a.hasNewer && nearBottom(b, 500)) loadNewer();
}, { passive: true });
async function loadOlder() {
  const a = S.active; if (!a || a.loading || !a.hasMore || !a.messages.length) return; a.loading = true; const box = $('#messages');
  try {
    const d = await api(`/api/chats/${a.id}/messages?before=${a.messages[0].id}&limit=50`); if (S.active !== a) return;
    const prevH = box.scrollHeight, prevTop = box.scrollTop; a.hasMore = d.has_more; d.messages.forEach(m => a.ids.add(m.id)); a.messages = [...d.messages, ...a.messages];
    renderMessages(); box.scrollTop = prevTop + (box.scrollHeight - prevH);
  } catch { /* ignore */ } finally { a.loading = false; }
}
async function loadNewer() {
  const a = S.active; if (!a || a.loading || !a.hasNewer || !a.messages.length) return; a.loading = true; const box = $('#messages');
  try {
    const d = await api(`/api/chats/${a.id}/messages?after=${a.messages[a.messages.length - 1].id}&limit=50`); if (S.active !== a) return;
    const top = box.scrollTop; d.messages.forEach(m => { if (!a.ids.has(m.id)) { a.ids.add(m.id); a.messages.push(m); } }); a.hasNewer = d.has_newer; renderMessages(); box.scrollTop = top;
    if (!a.hasNewer) { hideToBottom(); if (isViewing()) markRead(); }
  } catch { /* ignore */ } finally { a.loading = false; }
}
async function jumpTo(id) {
  const a = S.active; if (!a) return; let el = $(`#messages .msg[data-id="${id}"]`);
  if (!el) {
    try {
      const d = await api(`/api/chats/${a.id}/messages?around=${id}`); if (S.active !== a) return;
      a.messages = d.messages; a.ids = new Set(a.messages.map(m => m.id)); a.hasMore = d.has_more; a.hasNewer = d.has_newer; renderMessages(); showToBottom();
      el = $(`#messages .msg[data-id="${id}"]`);
    } catch (e) { toast(e.message); return; }
  }
  if (!el) { toast('Сообщение недоступно'); return; }
  el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400);
}
function appendMessage(m) {
  const a = S.active; if (!a || a.ids.has(m.id)) return;
  if (a.hasNewer) { a.newBelow++; showToBottom(); return; }
  const box = $('#messages'), stick = nearBottom(box), mine = m.sender_id === S.me.id, prev = a.messages[a.messages.length - 1];
  if (prev && m.id < prev.id) { a.messages.push(m); a.messages.sort((x, y) => x.id - y.id); a.ids.add(m.id); renderMessages(); return; }
  a.messages.push(m); a.ids.add(m.id);
  if (prev && canJoin(prev, m)) { const pe = $(`#messages .msg[data-id="${prev.id}"]`); if (pe) { pe.classList.remove('last'); const slot = $('.av-slot', pe); if (slot) slot.replaceChildren(); } }
  if (!prev || !sameDay(new Date(prev.created_at), new Date(m.created_at))) box.append(h('div', { class: 'day', text: dayLabel(new Date(m.created_at)) }));
  const el = messageEl(m, prev && canJoin(prev, m) ? prev : null, null); el.classList.add('enter');
  el.addEventListener('animationend', e => { if (e.animationName === 'bubbleIn' || e.animationName === 'giftIn') el.classList.remove('enter'); });
  box.append(el); if (m.kind === 'gift') setTimeout(() => burst(el), 160);
  if (mine || stick) scrollBottom(true); else { a.newBelow++; showToBottom(); }
}

/* ---------- live events */
function onMessage({ message: m, chat }) {
  const mine = m.sender_id === S.me.id, isActive = S.active && S.active.id === m.chat_id, viewing = isActive && isViewing() && !S.active.hasNewer;
  const old = S.chats.get(chat.id); if (old && old.typing) { delete old.typing[m.sender_id]; }
  if (viewing && !mine) chat.unread = 0; upsertChat(chat);
  if (isActive) appendMessage(m); if (viewing && !mine) markRead();
  if (!mine && m.kind !== 'system') notifyIncoming(m, chat, viewing);
}
function onEdited({ message: m, chat }) {
  upsertChat(chat); const a = S.active; if (!a || a.id !== m.chat_id) return; const i = a.messages.findIndex(x => x.id === m.id); if (i < 0) return;
  a.messages[i] = m; const old = $(`#messages .msg[data-id="${m.id}"]`); if (old) old.replaceWith(messageEl(m, a.messages[i - 1] && canJoin(a.messages[i - 1], m) ? a.messages[i - 1] : null, a.messages[i + 1]));
}
function onDeleted({ message: m, chat }) {
  upsertChat(chat); const a = S.active; if (!a || a.id !== m.chat_id || !a.ids.has(m.id)) return;
  a.ids.delete(m.id); a.messages = a.messages.filter(x => x.id !== m.id);
  const el = $(`#messages .msg[data-id="${m.id}"]`); if (!el) return;
  const done = () => { const prev = el.previousElementSibling, next = el.nextElementSibling; el.remove(); if (prev && prev.classList.contains('day') && (!next || next.classList.contains('day'))) prev.remove(); };
  if (reduceMotion) { done(); return; }
  el.style.height = el.offsetHeight + 'px'; void el.offsetHeight; el.classList.add('leaving'); setTimeout(done, 280);
}
function onRead({ chat_id, user_id, last_read_id }) {
  const c = S.chats.get(chat_id); if (!c) return;
  if (user_id === S.me.id) { c.my_read = Math.max(c.my_read || 0, last_read_id); if (c.last && c.my_read >= c.last.id) c.unread = 0; refreshChat(c); updateTitleBadge(); return; }
  c.peer_read = Math.max(c.peer_read || 0, last_read_id); renderChatList(); if (S.active && S.active.id === chat_id) updateTicks();
}
function onTyping({ chat_id, user_id, action }) {
  const c = S.chats.get(chat_id); if (!c || user_id === S.me.id) return; c.typing = c.typing || {};
  const prev = c.typing[user_id]; if (prev) clearTimeout(prev.t);
  c.typing[user_id] = { action, t: setTimeout(() => { delete c.typing[user_id]; refreshChat(c); }, 4500) }; refreshChat(c);
}
function onPresence({ user_id, presence }) { for (const c of S.chats.values()) if (c.peer && c.peer.id === user_id && c.kind === 'private') { c.presence = presence; refreshChat(c); } }
function onProfile({ user }) {
  rememberName(user);
  if (user.id === S.me.id) { Object.assign(S.me, user); renderMeBtn(); return; }
  for (const c of S.chats.values()) if (c.peer && c.peer.id === user.id && c.kind !== 'saved') { c.peer = user; if (c.kind === 'private') c.title = user.display_name; refreshChat(c); }
}
function onReaction({ chat_id, message_id, reactions }) { if (S.active && S.active.id === chat_id) applyReactions(message_id, reactions); }
function onChatEvent({ chat }) { const had = S.active && S.active.id === chat.id && S.active.messages.length; upsertChat(chat); if (had && !chat.last) reloadActive(); }
function onChatRemoved({ chat_id }) { S.chats.delete(chat_id); if (S.active && S.active.id === chat_id) closeChat(); renderChatList(); updateTitleBadge(); }
async function reactTo(m, emoji) { try { const r = await api(`/api/chats/${m.chat_id}/messages/${m.id}/react`, { method: 'POST', body: { emoji } }); applyReactions(m.id, r.reactions); } catch (e) { toast(e.message); } }
function applyReactions(id, rx) { const a = S.active; if (!a) return; const m = a.messages.find(x => x.id === id); if (!m) return; m.reactions = rx; const el = $(`#messages .msg[data-id="${id}"] .rx`); if (el) fillReactions(el, m); }

let readTimer;
function markRead() {
  const a = S.active; if (!a || !a.messages.length || a.hasNewer) return; const c = a.chat, last = a.messages[a.messages.length - 1].id;
  if ((c.my_read || 0) >= last && !c.unread) return; c.my_read = last; c.unread = 0; renderChatList(); updateTitleBadge();
  clearTimeout(readTimer); readTimer = setTimeout(() => api(`/api/chats/${c.id}/read`, { method: 'POST', body: { up_to: last } }).catch(() => {}), 150);
}
window.addEventListener('focus', () => { if (S.active && isViewing()) markRead(); });
document.addEventListener('visibilitychange', () => { if (S.active && isViewing()) markRead(); });
function notifyIncoming(m, chat, viewing) {
  const st = S.me.settings; if (chat.muted) return;
  if (st.sound) Sound.play(st.sound_tone, st.sound_volume / 100, viewing);
  if (!viewing && st.desktop_notifications && 'Notification' in window && Notification.permission === 'granted') {
    try {
      const body = st.preview ? oneLine((chat.kind === 'group' ? m.sender_name + ': ' : '') + preview(m)).slice(0, 120) : 'Новое сообщение';
      const n = new Notification(chatTitle(chat), { body, tag: 'chat-' + chat.id, icon: chat.peer?.avatar || undefined, silent: true });
      n.onclick = () => { window.focus(); openChat(chat.id); n.close(); };
    } catch { /* ignore */ }
  }
}
function preview(m) { return m.kind === 'image' ? 'Фото' + (m.body ? ', ' + m.body : '') : m.kind === 'voice' ? 'Голосовое сообщение' : m.kind === 'file' ? 'Файл: ' + (m.media?.name || '') : m.body; }

/* ---------- pinned bar, composer state */
function canPin(c) { return c.kind !== 'group' || c.role === 'owner' || c.role === 'admin'; }
function updatePinBar() {
  const a = S.active, bar = $('#pinBar'); if (!a) return; const p = a.chat.pinned_msg;
  bar.classList.toggle('hidden', !p); if (!p) { bar._id = null; return; }
  if (bar._id === p.id && bar._txt === p.preview) return; bar._id = p.id; bar._txt = p.preview;
  bar.replaceChildren(h('div', { class: 'pin-line' }), h('div', { class: 'pin-text', onclick: () => jumpTo(p.id) }, h('b', { text: 'Закреплённое сообщение' }), h('span', { text: oneLine(p.preview) })),
    canPin(a.chat) ? iconBtn('close', 'Открепить', () => api(`/api/chats/${a.id}/pin`, { method: 'POST', body: { message_id: null } }).catch(e => toast(e.message))) : null);
}
const blockBar = h('div', { class: 'block-bar hidden' }, h('span', { class: 'bb-text' }), h('button', { class: 'btn', text: 'Разблокировать', onclick: () => S.active && blockUser(S.active.chat.peer, false) }));
$('#composer').before(blockBar);
function updateComposerState() {
  const a = S.active; if (!a) return; const c = a.chat, blocked = !!(c.blocked_by_me || c.blocked_me);
  $('#composer').classList.toggle('hidden', blocked); blockBar.classList.toggle('hidden', !blocked);
  if (blocked) { $('.bb-text', blockBar).textContent = c.blocked_by_me ? 'Вы заблокировали этого пользователя' : 'Вы не можете писать этому пользователю'; $('.btn', blockBar).classList.toggle('hidden', !c.blocked_by_me); }
}

/* ---------------- composer.js */
/* ===== composer: text, emoji, attachments, voice, context menu, forward, search, lightbox ===== */
const composer = $('#composer');
composer.append(
  h('button', { class: 'icon-btn', id: 'attachBtn', type: 'button', title: 'Прикрепить', onclick: e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); openAttachMenu(r.left, r.top - 8); } }, ic('attach')),
  h('div', { class: 'field' }, h('button', { class: 'icon-btn', id: 'emojiBtn', type: 'button', title: 'Эмодзи', onclick: e => { e.stopPropagation(); $('#emojiPanel').classList.toggle('hidden'); } }, ic('smile')),
    h('textarea', { id: 'messageInput', rows: 1, maxLength: 4000, placeholder: 'Сообщение', autocomplete: 'off' })),
  h('div', { class: 'rec-ui' }, h('i', { class: 'rec-dot' }), h('span', { id: 'recTime', class: 'rec-time', text: '0:00' }), h('button', { class: 'btn rec-cancel', type: 'button', text: 'Отмена', onclick: () => cancelVoice() })),
  h('button', { class: 'act-btn', id: 'actBtn', type: 'button', title: 'Отправить' }, h('span', { class: 'i-mic' }, ic('mic', 24)), h('span', { class: 'i-send' }, ic('send', 22))));
const input = $('#messageInput'), actBtn = $('#actBtn');
const photoInput = h('input', { type: 'file', accept: 'image/*', multiple: true, class: 'hidden', onchange: e => { sendFiles([...e.target.files], 'photo'); e.target.value = ''; } });
const fileInput = h('input', { type: 'file', multiple: true, class: 'hidden', onchange: e => { sendFiles([...e.target.files], 'file'); e.target.value = ''; } });
composer.append(photoInput, fileInput);
function openAttachMenu(x, y) {
  openMenu(x, y - 90, [{ icon: 'image', label: 'Фото', fn: () => photoInput.click() }, { icon: 'file', label: 'Файл', fn: () => fileInput.click() },
    S.active?.chat.kind === 'private' && { icon: 'gift', label: 'Подарок', fn: () => openGifts() }]);
}
function autosize() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 160) + 'px'; actBtn.classList.toggle('send', !!input.value.trim() || composer.classList.contains('recording')); }
function saveDraft() { const a = S.active; if (!a) return; const v = input.value; if (v.trim() && !a.edit) S.drafts.set(a.id, v); else S.drafts.delete(a.id); }
input.addEventListener('input', () => { autosize(); const a = S.active; if (a && input.value.trim() && !a.edit && Date.now() - S.lastTyping > 2500) { S.lastTyping = Date.now(); wsSend({ type: 'typing', chat_id: a.id }); } });
input.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !coarse && S.me.settings.enter_send) { e.preventDefault(); composer.requestSubmit(); }
  else if (e.key === 'ArrowUp' && !input.value && S.active) { const mine = [...S.active.messages].reverse().find(m => m.sender_id === S.me.id && ['text', 'image', 'file'].includes(m.kind)); if (mine) { e.preventDefault(); startEdit(mine); } }
});
input.addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])].filter(x => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); sendFiles(f, 'photo'); } });
$('#chatView').addEventListener('dragover', e => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
$('#chatView').addEventListener('drop', e => { if (e.dataTransfer?.files?.length) { e.preventDefault(); const fs = [...e.dataTransfer.files]; sendFiles(fs, fs.every(f => f.type.startsWith('image/')) ? 'photo' : 'file'); } });

/* ---------- reply / edit bar */
function setBar(mode, m) {
  const a = S.active; if (a) { a.reply = mode === 'reply' ? m : null; a.edit = mode === 'edit' ? m : null; }
  const bar = $('#composerBar'); bar.classList.toggle('hidden', !mode); if (!mode) return;
  bar.replaceChildren(ic(mode === 'edit' ? 'edit' : 'reply', 22, 'bar-ic'), h('div', { class: 'bar-line' }),
    h('div', { class: 'bar-text' }, h('b', { text: mode === 'edit' ? 'Редактирование' : 'Ответ ' + (m.sender_id === S.me.id ? 'себе' : m.sender_name) }), h('span', { text: oneLine(preview(m)) })),
    iconBtn('close', 'Отмена', () => { const wasEdit = S.active?.edit; setBar(null); if (wasEdit) { input.value = ''; autosize(); } input.focus(); }));
}
function startReply(m) { setBar('reply', m); input.focus(); }
function startEdit(m) { setBar('edit', m); input.value = m.body; autosize(); input.focus(); }

/* ---------- send text / edit */
composer.addEventListener('submit', e => { e.preventDefault(); if (composer.classList.contains('recording')) finishVoice(); else sendText(); });
actBtn.addEventListener('click', () => { if (composer.classList.contains('recording')) finishVoice(); else if (input.value.trim()) sendText(); else startVoice(); });
async function sendText() {
  const a = S.active; if (!a) return; const body = input.value.trim();
  if (a.edit) {
    const m = a.edit; if (!body && m.kind === 'text') return;
    if (body !== m.body) { try { const nm = await api(`/api/chats/${a.id}/messages/${m.id}`, { method: 'PATCH', body: { body } }); if (!wsOpen()) onEdited({ message: nm, chat: a.chat }); } catch (err) { toast(err.message); return; } }
    setBar(null); input.value = ''; autosize(); return;
  }
  if (!body) return; const reply_to = a.reply ? a.reply.id : null;
  input.value = ''; autosize(); setBar(null); S.drafts.delete(a.id); renderChatList();
  try {
    if (a.hasNewer) await reloadActive();
    const m = await api(`/api/chats/${a.id}/messages`, { method: 'POST', body: { body, reply_to } }); Sound.send();
    if (S.active === a) appendMessage(m); if (!wsOpen()) loadChats().catch(() => {});
  } catch (err) { input.value = body; autosize(); toast(err.message); }
  if (!coarse) input.focus();
}

/* ---------- emoji */
const EMOJI = '😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 😉 😍 🥰 😘 😋 😛 😜 🤪 😎 🤩 🥳 😏 😒 😞 😔 😟 😕 🙁 😣 😖 😫 😩 🥺 😢 😭 😤 😠 😡 🤬 🤯 😳 🥵 🥶 😱 😨 😰 😥 🤗 🤔 🤭 🤫 😶 😐 😑 😬 🙄 😯 😴 🤤 😷 🤒 🤕 🤢 🤮 🥴 😵 🤠 🥸 😈 💀 👻 👽 🤖 💩 🙈 🙉 🙊 👍 👎 👌 ✌️ 🤞 🤟 🤘 👋 🙏 👏 🙌 💪 👀 ❤️ 🧡 💛 💚 💙 💜 🖤 💔 ✨ ⭐ 🔥 💯 🎉 🎁 🎂 ☕ 🍕 🍔 🍺 ⚽ 🎮 🎵 🚀 🌙 ☀️ 🌈 🐱 🐶 🦊 🐼'.split(' ');
$('#emojiPanel').append(...EMOJI.map(e => h('button', { type: 'button', text: e, onclick: () => insertAtCursor(e) })));
function insertAtCursor(t) { const s = input.selectionStart ?? input.value.length, en = input.selectionEnd ?? s; input.setRangeText(t, s, en, 'end'); autosize(); input.focus(); }
function closeEmoji() { $('#emojiPanel').classList.add('hidden'); }
document.addEventListener('click', e => { if (!e.target.closest('#emojiPanel')) closeEmoji(); });

/* ---------- uploads */
async function compressImage(file, max = 1600) {
  try {
    const bmp = await createImageBitmap(file), sc = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (sc === 1 && file.size < 400000) return { blob: file, w: bmp.width, h: bmp.height };
    const w = Math.round(bmp.width * sc), hh = Math.round(bmp.height * sc), cv = document.createElement('canvas'); cv.width = w; cv.height = hh; cv.getContext('2d').drawImage(bmp, 0, 0, w, hh);
    const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', .86)); return { blob: blob || file, w, h: hh };
  } catch { return { blob: file, w: 0, h: 0 }; }
}
function uploadPlaceholder(file, kind) {
  const prog = h('div', { class: 'upl-ring' }), bubble = h('div', { class: 'bubble upl' });
  if (kind === 'photo' && file.type.startsWith('image/')) bubble.append(h('div', { class: 'photo' }, h('img', { src: URL.createObjectURL(file), alt: '' }), prog));
  else bubble.append(h('div', { class: 'file' }, h('span', { class: 'fico' }, ic(kind === 'voice' ? 'mic' : 'file', 22)), h('span', { class: 'finfo' }, h('b', { text: file.name || 'Голосовое сообщение' }), h('small', { text: 'Отправка…' })), prog));
  const row = h('div', { class: 'msg out last first enter uploading' }, bubble); $('#messages').append(row); scrollBottom(true);
  return { set: p => prog.style.setProperty('--p', p), remove: () => { const im = $('img', row); if (im) URL.revokeObjectURL(im.src); row.remove(); } };
}
async function sendFiles(files, kind) {
  const a = S.active; if (!a || !files.length) return;
  if (a.hasNewer) await reloadActive();
  for (const f of files) {
    if (f.size > 25 * 1024 * 1024) { toast(`«${f.name}» больше 25 МБ`); continue; }
    await sendOne(a, f, kind === 'photo' && !f.type.startsWith('image/') ? 'file' : kind);
  }
}
async function sendOne(a, file, kind, extra = {}) {
  let blob = file, w = 0, hh = 0;
  if (kind === 'photo' && !/gif/.test(file.type)) { const r = await compressImage(file); blob = r.blob; w = r.w; hh = r.h; }
  const ph = uploadPlaceholder(file, kind), form = new FormData();
  form.append('file', blob, file.name || (kind === 'voice' ? 'voice' : 'file')); form.append('kind', kind); form.append('w', w); form.append('h', hh);
  if (extra.dur) form.append('dur', extra.dur);
  if (kind !== 'voice') { const cap = input.value.trim(); if (cap && !a.edit) { form.append('caption', cap); input.value = ''; autosize(); S.drafts.delete(a.id); } if (a.reply) { form.append('reply_to', a.reply.id); setBar(null); } }
  try { const m = await upload(`/api/chats/${a.id}/media`, form, p => ph.set(p)); ph.remove(); Sound.send(); if (S.active === a) appendMessage(m); }
  catch (e) { ph.remove(); toast(e.message); }
}

/* ---------- voice messages */
let rec = null;
function stopVoiceUI() { composer.classList.remove('recording'); if (rec) { rec.cancelled = true; try { rec.mr.stop(); } catch { /* ignore */ } rec.stream.getTracks().forEach(t => t.stop()); clearInterval(rec.timer); rec = null; } autosize(); }
async function startVoice() {
  const a = S.active; if (!a || rec) return;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { toast('Запись голоса не поддерживается в этом браузере или нужен HTTPS'); return; }
  let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { toast('Нет доступа к микрофону'); return; }
  const mime = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(t => MediaRecorder.isTypeSupported?.(t)) || '';
  const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined), chunks = [];
  rec = { mr, stream, chunks, t0: Date.now(), chat: a, cancelled: false, send: false }; const r0 = rec;
  mr.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  mr.onstop = () => {
    stream.getTracks().forEach(t => t.stop()); if (r0.cancelled || !r0.send) return; const dur = (Date.now() - r0.t0) / 1000; if (dur < 0.7) { toast('Слишком короткое сообщение'); return; }
    const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' }), ext = /mp4/.test(blob.type) ? 'm4a' : /ogg/.test(blob.type) ? 'ogg' : 'webm';
    sendOne(r0.chat, new File([blob], `voice.${ext}`, { type: blob.type }), 'voice', { dur });
  };
  mr.start(250); composer.classList.add('recording'); actBtn.classList.add('send');
  rec.timer = setInterval(() => { const s = Math.floor((Date.now() - rec.t0) / 1000); $('#recTime').textContent = fmtDur(s); if (s % 3 === 0) wsSend({ type: 'typing', chat_id: a.id, action: 'voice' }); if (s >= 600) finishVoice(); }, 500);
  $('#recTime').textContent = '0:00';
}
function finishVoice() { if (!rec) return; rec.send = true; const r0 = rec; clearInterval(r0.timer); composer.classList.remove('recording'); rec = null; try { r0.mr.stop(); } catch { /* ignore */ } autosize(); }
function cancelVoice() { stopVoiceUI(); }

/* ---------- message menu, delete, forward, pin */
function openMsgMenu(x, y, m) {
  const a = S.active, c = a.chat, mine = m.sender_id === S.me.id, blocked = c.blocked_by_me || c.blocked_me, text = m.kind === 'text' || m.body;
  const quick = ['text', 'image', 'file', 'voice'].includes(m.kind) && !blocked ? h('div', { class: 'quick-rx' }, ['👍', '❤️', '😂', '😮', '😢', '🔥', '👏', '🎉'].map(e => h('button', { text: e, onclick: ev => { ev.stopPropagation(); hideCtx(); reactTo(m, e); } }))) : null;
  const fwdOk = ['text', 'image', 'file', 'voice'].includes(m.kind), pinned = c.pinned_msg && c.pinned_msg.id === m.id;
  openMenu(x, y, [
    !blocked && { icon: 'reply', label: 'Ответить', fn: () => startReply(m) },
    text && { icon: 'copy', label: 'Копировать текст', fn: () => navigator.clipboard?.writeText(m.body).then(() => toast('Скопировано'), () => toast('Не удалось скопировать')) },
    m.kind === 'image' && { icon: 'download', label: 'Сохранить фото', fn: () => { const l = h('a', { href: m.media.url, download: m.media.name || 'photo.jpg' }); document.body.append(l); l.click(); l.remove(); } },
    fwdOk && { icon: 'forward', label: 'Переслать', fn: () => openForward(m) },
    canPin(c) && { icon: 'pin', label: pinned ? 'Открепить' : 'Закрепить', fn: () => api(`/api/chats/${a.id}/pin`, { method: 'POST', body: { message_id: pinned ? null : m.id } }).catch(e => toast(e.message)) },
    mine && ['text', 'image', 'file'].includes(m.kind) && { icon: 'edit', label: 'Изменить', fn: () => startEdit(m) },
    { icon: 'trash', label: 'Удалить', fn: () => deleteMessage(m), cls: 'danger' },
  ], quick);
}
async function deleteMessage(m) {
  const a = S.active, c = a.chat, mine = m.sender_id === S.me.id, canAll = mine || (c.kind === 'group' && (c.role === 'owner' || c.role === 'admin'));
  const run = async scope => { closeModal(); try { await api(`/api/chats/${a.id}/messages/${m.id}?scope=${scope}`, { method: 'DELETE' }); if (!wsOpen()) loadChats().catch(() => {}); } catch (e) { toast(e.message); } };
  if (!canAll) { if (await confirmDialog('Удалить сообщение у вас?', 'Удалить')) run('me'); return; }
  showModal(h('div', { class: 'sheet small' }, h('div', { class: 'pad' }, h('p', { class: 'confirm-text', text: 'Удалить сообщение?' })),
    h('div', { class: 'pad col' }, h('button', { class: 'btn danger', text: c.kind === 'private' ? 'Удалить у всех' : 'Удалить у всех участников', onclick: () => run('all') }),
      h('button', { class: 'btn', text: 'Удалить только у меня', onclick: () => run('me') }), h('button', { class: 'btn', text: 'Отмена', onclick: closeModal }))));
}
function openForward(m) {
  const list = h('div', { class: 'rows' }), q = h('input', { class: 'txt', placeholder: 'Кому переслать?' });
  const draw = () => {
    const f = q.value.trim().toLowerCase(), chats = [...S.chats.values()].filter(c => c.last && (!f || chatTitle(c).toLowerCase().includes(f)));
    if (!chats.length && !f) chats.push({ id: 'saved', kind: 'saved', title: 'Избранное' });
    list.replaceChildren(...chats.sort((x, y) => (y.last?.id || 0) - (x.last?.id || 0)).map(c => h('button', { class: 'row', onclick: async () => {
      try { let to = c.id; if (to === 'saved') to = (await api('/api/chats/saved', { method: 'POST' })).chat.id; await api('/api/forward', { method: 'POST', body: { from_chat: m.chat_id, message_ids: [m.id], to_chats: [to] } }); closeModal(); toast('Переслано'); } catch (e) { toast(e.message); }
    } }, avatarEl(chatSubject(c), 40), h('span', { class: 'grow' }, h('span', { text: chatTitle(c) })))));
  };
  q.addEventListener('input', draw); draw(); showModal(sheetWith('Переслать', h('div', {}, h('div', { class: 'pad' }, q), list)));
}

/* ---------- search inside a chat */
function closeChatSearch() { $('#chatSearch').classList.add('hidden'); $('#searchPop').classList.add('hidden'); const i = $('#chatSearchInput'); if (i) i.value = ''; }
function openChatSearch() {
  const bar = $('#chatSearch'); if (!bar._built) {
    bar._built = true; const inp = h('input', { id: 'chatSearchInput', class: 'txt', placeholder: 'Поиск по сообщениям', autocomplete: 'off' }); let t;
    inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(async () => {
      const q = inp.value.trim(), pop = $('#searchPop'); if (q.length < 2) { pop.classList.add('hidden'); return; }
      try {
        const d = await api(`/api/chats/${S.active.id}/search?q=${encodeURIComponent(q)}`); pop.classList.remove('hidden');
        pop.replaceChildren(...(d.messages.length ? d.messages.map(m => h('button', { class: 'result', onclick: () => { closeChatSearch(); jumpTo(m.id); } },
          h('div', { class: 'grow' }, h('div', { class: 'sr-top' }, h('b', { text: m.sender_name }), h('small', { text: listTime(m.created_at) })), h('span', { class: 'sr-text', text: oneLine(preview(m)) })))) : [h('div', { class: 'search-note', text: 'Ничего не найдено' })]));
      } catch (e) { toast(e.message); }
    }, 300); });
    bar.append(ic('search', 20), inp, iconBtn('close', 'Закрыть', closeChatSearch));
  }
  bar.classList.remove('hidden'); $('#chatSearchInput').focus();
}

/* ---------- lightbox + confetti */
function openLightbox(m) {
  const box = $('#lightbox'); box.replaceChildren(h('img', { src: m.media.url, alt: '' }), h('div', { class: 'lb-bar' }, h('span', { class: 'lb-cap', text: m.body || '' }),
    h('a', { class: 'icon-btn', href: m.media.url, download: m.media.name || 'photo', title: 'Скачать' }, ic('download')), iconBtn('close', 'Закрыть', closeLightbox)));
  box.classList.remove('hidden', 'closing');
}
function closeLightbox() { const b = $('#lightbox'); if (b.classList.contains('hidden')) return; if (reduceMotion) { b.classList.add('hidden'); return; } b.classList.add('closing'); setTimeout(() => { if (b.classList.contains('closing')) { b.classList.add('hidden'); b.classList.remove('closing'); } }, 180); }
$('#lightbox').addEventListener('click', e => { if (e.target.id === 'lightbox' || e.target.tagName === 'IMG') closeLightbox(); });
function burst(el) {
  if (reduceMotion || !el.isConnected) return; const r = el.getBoundingClientRect(), box = h('div', { class: 'burst', style: `left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px` });
  for (let i = 0; i < 18; i++) { const ang = (i / 18) * Math.PI * 2 + Math.random() * .3, d = 70 + Math.random() * 80; box.append(h('i', { style: `--dx:${Math.cos(ang) * d}px;--dy:${Math.sin(ang) * d}px;--hue:${Math.floor(Math.random() * 360)};animation-delay:${Math.floor(Math.random() * 90)}ms` })); }
  document.body.append(box); setTimeout(() => box.remove(), 1500);
}

/* ---------- keyboard */
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (!$('#lightbox').classList.contains('hidden')) closeLightbox();
  else if (!$('#modal').classList.contains('hidden')) closeModal();
  else if (!$('#ctx').classList.contains('hidden')) hideCtx();
  else if (!$('#emojiPanel').classList.contains('hidden')) closeEmoji();
  else if (!$('#chatSearch').classList.contains('hidden')) closeChatSearch();
  else if (searchInput.value) clearSearch();
  else if (S.active?.reply || S.active?.edit) { setBar(null); input.value = ''; autosize(); }
  else if (S.active) closeChat();
});

/* ---------------- calls.js */
/* ===== calls: WebRTC (peer-to-peer). The server only relays signaling. ===== */
const Ring = {
  timer: null,
  start(kind) {
    this.stop(); Sound.unlock();
    const beat = () => {
      if (!Sound.ctx || Sound.ctx.state !== 'running') return; const t = Sound.ctx.currentTime;
      if (kind === 'in') [659, 784, 988, 784].forEach((f, i) => Sound.tone(f, t + i * .16, .22, .15, 'triangle')); else Sound.tone(425, t, .9, .07);
    };
    beat(); this.timer = setInterval(beat, kind === 'in' ? 1800 : 3000); if (kind === 'in' && navigator.vibrate) navigator.vibrate([400, 200, 400]);
  },
  stop() { clearInterval(this.timer); this.timer = null; if (navigator.vibrate) navigator.vibrate(0); },
};
const newCallId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
function watchLevel(stream, onLevel) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)(), src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser(); an.fftSize = 256; src.connect(an);
    const buf = new Uint8Array(an.frequencyBinCount);
    const id = setInterval(() => { an.getByteTimeDomainData(buf); let mx = 0; for (const v of buf) mx = Math.max(mx, Math.abs(v - 128)); onLevel(mx / 128); }, 120);
    return () => { clearInterval(id); try { ctx.close(); } catch { /* ignore */ } };
  } catch { return () => {}; }
}
function callUI() {
  let el = $('#callLayer'); if (el && el.classList.contains('closing')) { el.remove(); el = null; } if (el) return el;
  el = h('div', { id: 'callLayer', class: 'call-layer' },
    h('video', { id: 'remoteVid', class: 'remote-vid', autoplay: true, playsInline: true, muted: true }),
    h('audio', { id: 'remoteAudio', autoplay: true, playsInline: true }),
    h('video', { id: 'localVid', class: 'local-vid hidden', autoplay: true, muted: true, playsInline: true }),
    h('div', { class: 'call-top' }, h('div', { id: 'callName', class: 'call-name' }), h('div', { id: 'callStatus', class: 'call-status' }), h('div', { id: 'callDiag', class: 'call-diag' })),
    h('div', { id: 'callAvatar', class: 'call-avatar' }), h('button', { id: 'callUnmute', class: 'btn call-unmute hidden', text: 'Нажмите, чтобы включить звук', onclick: () => playRemote() }),
    h('div', { id: 'callBtns', class: 'call-btns' }));
  document.body.append(el); return el;
}
const cbtn = (cls, icon, title, fn) => h('button', { class: 'cbtn ' + cls, title, type: 'button', onclick: fn }, ic(icon, 28));
function setDiag(t) { const d = $('#callDiag'); if (d) d.textContent = t || ''; }
function renderCall() {
  const c = S.call; if (!c) return; const el = callUI();
  $('#callName').replaceChildren(nameEl(c.peer)); $('#callStatus').textContent = c.statusText;
  const av = $('#callAvatar'); if (av._uid !== c.peer.id) { av.replaceChildren(avatarEl(c.peer, 132)); av._uid = c.peer.id; }
  el.classList.toggle('video', !!c.video); el.classList.toggle('connected', c.state === 'connected'); el.classList.toggle('ringing', c.state === 'ringing-in' || c.state === 'calling');
  const btns = $('#callBtns'); btns.replaceChildren();
  if (c.state === 'ringing-in') btns.append(cbtn('end', 'phone', 'Отклонить', () => rejectCall()), cbtn('ok', 'phone', 'Ответить', () => acceptCall()));
  else {
    btns.append(cbtn(c.muted ? 'off' : '', c.muted ? 'micoff' : 'mic', 'Микрофон', toggleMic));
    if (c.video) btns.append(cbtn(c.camOff ? 'off' : '', c.camOff ? 'videooff' : 'video', 'Камера', toggleCam));
    btns.append(cbtn(c.spkOff ? 'off' : '', c.spkOff ? 'speakeroff' : 'speaker', 'Звук', toggleSpeaker), cbtn('end', 'phone', 'Завершить', () => hangup()));
  }
}
async function setupMedia(c) {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no media'), { name: 'NoMedia' });
  c.local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: c.video ? { facingMode: 'user' } : false });
  if (c.video) { const lv = $('#localVid'); lv.srcObject = c.local; lv.classList.remove('hidden'); }
  c.stopMic = watchLevel(c.local, lv => { c.micLevel = lv; });
}
function playRemote() {
  const ra = $('#remoteAudio'); if (!ra) return; ra.muted = !!S.call?.spkOff;
  const p = ra.play(); if (p && p.then) p.then(() => $('#callUnmute')?.classList.add('hidden')).catch(() => $('#callUnmute')?.classList.remove('hidden'));
}
function makePC(c) {
  const pc = new RTCPeerConnection({ iceServers: S.config.ice || [{ urls: 'stun:stun.l.google.com:19302' }], iceCandidatePoolSize: 2 });
  pc.onicecandidate = e => { if (e.candidate) wsSend({ type: 'call', action: 'ice', call_id: c.id, candidate: e.candidate.toJSON() }); };
  pc.ontrack = e => {
    const stream = e.streams[0] || new MediaStream([e.track]); c.remote = stream;
    const ra = $('#remoteAudio'), rv = $('#remoteVid'); if (ra && ra.srcObject !== stream) { ra.srcObject = stream; playRemote(); }
    if (rv && rv.srcObject !== stream) { rv.srcObject = stream; rv.play?.().catch(() => {}); }
    if (!c.stopRemote) c.stopRemote = watchLevel(stream, lv => { c.remoteLevel = lv; $('#callAvatar')?.classList.toggle('speaking', lv > .06); });
  };
  pc.oniceconnectionstatechange = () => { if (S.call === c && ['checking', 'new'].includes(pc.iceConnectionState)) setDiag('Устанавливаем защищённое соединение…'); };
  pc.onconnectionstatechange = () => {
    if (S.call !== c) return;
    if (pc.connectionState === 'connected' && c.state !== 'connected') onCallConnected(c);
    else if (pc.connectionState === 'failed') hangup('Не удалось соединиться. Нужен TURN-сервер (см. README)');
    else if (pc.connectionState === 'disconnected') setDiag('Связь нестабильна…');
  };
  return pc;
}
const mediaError = e => e.name === 'NotAllowedError' ? 'Нет доступа к микрофону или камере' : e.name === 'NotFoundError' ? 'Микрофон не найден' : e.name === 'NoMedia' ? 'Для звонков нужен HTTPS' : 'Не удалось начать звонок';
async function startCall(video) {
  const a = S.active; if (!a || a.chat.kind !== 'private') return;
  if (S.call) { toast('Вы уже в звонке'); return; } if (!wsOpen()) { toast('Нет соединения'); return; }
  const c = S.call = { id: newCallId(), peer: a.chat.peer, video, role: 'caller', state: 'calling', statusText: 'Вызов…', muted: false, camOff: false, spkOff: false, pendingIce: [] };
  renderCall(); Ring.start('out');
  try {
    await setupMedia(c); c.pc = makePC(c); c.local.getTracks().forEach(t => c.pc.addTrack(t, c.local));
    const offer = await c.pc.createOffer(); await c.pc.setLocalDescription(offer);
    wsSend({ type: 'call', action: 'invite', to: c.peer.id, call_id: c.id, video, sdp: { type: offer.type, sdp: offer.sdp } });
    c.timeout = setTimeout(() => { if (S.call === c && c.state === 'calling') hangup('Нет ответа'); }, 45000);
  } catch (e) { endCall(mediaError(e)); }
}
async function acceptCall() {
  const c = S.call; if (!c || c.state !== 'ringing-in') return;
  clearTimeout(c.timeout); Ring.stop(); c.state = 'connecting'; c.statusText = 'Соединение…'; renderCall(); playRemote(); // user gesture: unlocks audio playback
  try {
    await setupMedia(c); c.pc = makePC(c); c.local.getTracks().forEach(t => c.pc.addTrack(t, c.local));
    await c.pc.setRemoteDescription(c.offer); await flushIce(c);
    const ans = await c.pc.createAnswer(); await c.pc.setLocalDescription(ans);
    wsSend({ type: 'call', action: 'accept', call_id: c.id, sdp: { type: ans.type, sdp: ans.sdp } });
  } catch (e) { wsSend({ type: 'call', action: 'reject', call_id: c.id }); endCall(mediaError(e)); }
}
async function flushIce(c) { for (const cand of c.pendingIce.splice(0)) await c.pc.addIceCandidate(cand).catch(() => {}); }
function rejectCall() { const c = S.call; if (!c) return; wsSend({ type: 'call', action: 'reject', call_id: c.id }); endCall(); }
function hangup(msg) { const c = S.call; if (!c) return; wsSend({ type: 'call', action: 'end', call_id: c.id }); endCall(msg); }
function onCallConnected(c) {
  c.state = 'connected'; c.t0 = Date.now(); c.statusText = '0:00'; Ring.stop(); renderCall(); playRemote(); setDiag('');
  c.timer = setInterval(() => { const sec = Math.floor((Date.now() - c.t0) / 1000), st = $('#callStatus'); if (st) st.textContent = fmtDur(sec); }, 500);
  let lastBytes = 0, quiet = 0;
  c.stats = setInterval(async () => { // tell the user honestly when no audio is arriving
    try {
      const rep = await c.pc.getStats(); let bytes = 0; rep.forEach(r => { if (r.type === 'inbound-rtp' && r.kind === 'audio') bytes = r.bytesReceived; });
      quiet = bytes > lastBytes ? 0 : quiet + 1; lastBytes = bytes;
      if (quiet >= 3) setDiag('Звук от собеседника не поступает — проверьте его микрофон'); else if ((c.micLevel || 0) < .01 && !c.muted && quiet === 0) setDiag(''); else setDiag('');
    } catch { /* ignore */ }
  }, 2500);
}
function endCall(msg) {
  const c = S.call; if (!c) return;
  clearTimeout(c.timeout); clearInterval(c.timer); clearInterval(c.stats); Ring.stop(); c.stopMic?.(); c.stopRemote?.();
  try { c.local?.getTracks().forEach(t => t.stop()); } catch { /* ignore */ } try { c.pc?.close(); } catch { /* ignore */ }
  S.call = null; const el = $('#callLayer');
  if (el) { el.classList.add('closing'); setTimeout(() => { if (el.classList.contains('closing')) el.remove(); }, 280); for (const id of ['#remoteVid', '#remoteAudio']) { const m = $(id); if (m) m.srcObject = null; } }
  if (msg) toast(msg);
}
function toggleMic() { const c = S.call; if (!c?.local) return; c.muted = !c.muted; c.local.getAudioTracks().forEach(t => { t.enabled = !c.muted; }); renderCall(); }
function toggleCam() { const c = S.call; if (!c?.local) return; c.camOff = !c.camOff; c.local.getVideoTracks().forEach(t => { t.enabled = !c.camOff; }); renderCall(); }
function toggleSpeaker() { const c = S.call; if (!c) return; c.spkOff = !c.spkOff; const ra = $('#remoteAudio'); if (ra) ra.muted = c.spkOff; renderCall(); }
async function onCall(ev) {
  const c = S.call;
  switch (ev.action) {
    case 'invite':
      if (c) return;
      S.call = { id: ev.call_id, peer: ev.from_user, video: ev.video, role: 'callee', state: 'ringing-in', statusText: ev.video ? 'Видеозвонок…' : 'Входящий звонок…', muted: false, camOff: false, spkOff: false, pendingIce: [], offer: ev.sdp };
      rememberName(ev.from_user); renderCall(); Ring.start('in'); S.call.timeout = setTimeout(() => { if (S.call && S.call.state === 'ringing-in') rejectCall(); }, 45000); break;
    case 'accept': if (c && c.id === ev.call_id && c.pc) { clearTimeout(c.timeout); Ring.stop(); await c.pc.setRemoteDescription(ev.sdp); await flushIce(c); c.state = 'connecting'; c.statusText = 'Соединение…'; renderCall(); } break;
    case 'ice': if (c && c.id === ev.call_id && ev.candidate) { if (c.pc && c.pc.remoteDescription) c.pc.addIceCandidate(ev.candidate).catch(() => {}); else c.pendingIce.push(ev.candidate); } break;
    case 'end': if (c && c.id === ev.call_id) endCall('Звонок завершён'); break;
    case 'reject': if (c && c.id === ev.call_id) endCall('Звонок отклонён'); break;
    case 'busy': if (c && c.id === ev.call_id) endCall('Абонент занят'); break;
    case 'unavailable': if (c && c.id === ev.call_id) endCall('Абонент недоступен для звонка'); break;
  }
}

/* ---------------- settings.js */
/* ===== drawer, profile views, settings, groups, gifts, collectibles ===== */
const row = (icon, title, sub, fn, tail) => h('button', { class: 'row', type: 'button', onclick: fn }, icon ? h('span', { class: 'ico' }, ic(icon, 21)) : null,
  h('span', { class: 'grow' }, h('span', { text: title }), sub ? h('small', { text: sub }) : null), tail === undefined ? ic('chevron', 18, 'chev') : tail);
const switchRow = (title, sub, checked, onchange, icon) => h('label', { class: 'row' }, icon ? h('span', { class: 'ico' }, ic(icon, 21)) : null,
  h('span', { class: 'grow' }, h('span', { text: title }), sub ? h('small', { text: sub }) : null), h('input', { type: 'checkbox', class: 'switch', checked, onchange: e => onchange(e.target.checked, e.target) }));
function seg(options, value, onchange) {
  const wrap = h('div', { class: 'seg' });
  options.forEach(([val, label]) => wrap.append(h('button', { type: 'button', class: val === value ? 'on' : '', text: label, onclick: () => { $$('button', wrap).forEach(b => b.classList.remove('on')); wrap.children[options.findIndex(o => o[0] === val)].classList.add('on'); onchange(val); } })));
  return wrap;
}
const secLabel = t => h('div', { class: 'sec-label', text: t });
const hint = t => h('p', { class: 'hint pad', text: t });

/* ---------- drawer */
function renderMeBtn() { if ($('.drawer.open')) fillDrawer(); }
function ensureDrawer() {
  if ($('#drawer')) return; const ov = h('div', { id: 'drawerOv', class: 'drawer-ov', onclick: closeDrawer }), dr = h('aside', { id: 'drawer', class: 'drawer' });
  document.body.append(ov, dr);
}
function fillDrawer() {
  const me = S.me, dr = $('#drawer');
  const dark = (document.documentElement.dataset.theme === 'dark');
  dr.replaceChildren(
    h('div', { class: 'drawer-head', onclick: () => { closeDrawer(); openSettings('profile'); } }, avatarEl(me, 64), h('div', { class: 'dh-name' }, nameEl(me)), h('div', { class: 'dh-sub', text: me.phone || (me.username ? '@' + me.username : '') })),
    h('div', { class: 'drawer-items' },
      drawerItem('user', 'Мой профиль', () => openUserProfile(me)), drawerItem('users', 'Новая группа', () => openNewGroup()), drawerItem('bookmark', 'Избранное', () => openSaved()),
      drawerItem('gear', 'Настройки', () => openSettings('main')), drawerItem('star', 'Искры и подарки', () => openSettings('sparks')),
      h('label', { class: 'drawer-item' }, ic('moon', 22), h('span', { class: 'grow', text: 'Ночной режим' }), h('input', { type: 'checkbox', class: 'switch', checked: dark, onchange: e => saveSettings({ theme: e.target.checked ? 'dark' : 'light' }) }))),
    h('div', { class: 'drawer-foot', text: 'Handsgram ' + (S.config.version || '') }));
}
const drawerItem = (icon, text, fn) => h('button', { class: 'drawer-item', type: 'button', onclick: () => { closeDrawer(); fn(); } }, ic(icon, 22), h('span', { class: 'grow', text }));
function openDrawer() { ensureDrawer(); fillDrawer(); requestAnimationFrame(() => { $('#drawer').classList.add('open'); $('#drawerOv').classList.add('open'); }); }
function closeDrawer() { $('#drawer')?.classList.remove('open'); $('#drawerOv')?.classList.remove('open'); }
$('#menuBtn').replaceChildren(ic('menu', 24)); $('#menuBtn').addEventListener('click', openDrawer);
$('#searchIco').replaceChildren(ic('search', 19)); $('#searchClear').replaceChildren(ic('close', 18));
$('#fab').replaceChildren(ic('edit', 26));
$('#fab').addEventListener('click', e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); openMenu(r.right - 220, r.top - 150, [
  { icon: 'users', label: 'Новая группа', fn: openNewGroup }, { icon: 'user', label: 'Найти человека', fn: () => searchInput.focus() }, { icon: 'bookmark', label: 'Избранное', fn: openSaved }]); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDrawer(); });

/* ---------- profile cards / views */
function patternEl(emoji) {
  return h('div', { class: 'pattern' }, Array.from({ length: 21 }, (_, i) => h('span', { style: `left:${(i % 7) * 15 + (Math.floor(i / 7) % 2) * 7}%;top:${Math.floor(i / 7) * 36 + 6}%;transform:rotate(${(i * 41) % 60 - 30}deg) scale(${.65 + ((i * 17) % 6) / 10})`, text: emoji })));
}
function profileCard(u, sub, subjOverride) {
  const perks = u.perks, subj = subjOverride || u, cover = h('div', { class: 'cover ' + (perks ? 'c' + perks.cover : 'c-none'), style: perks ? '' : `background:${AV_COLORS[Math.abs(subj.id | 0) % 7]}` });
  if (perks?.pattern) cover.append(patternEl(perks.pattern));
  return h('div', { class: 'pcard' }, cover, h('div', { class: 'pc-av' }, avatarEl(subj, 96)),
    h('div', { class: 'pc-name' }, subjOverride ? h('span', { class: 'name-text', text: u.display_name || u.title }) : nameEl(u)), sub ? h('div', { class: 'pc-sub', text: sub }) : null);
}
const infoRow = (icon, title, sub, fn) => h('button', { class: 'row info-row', type: 'button', onclick: fn || (() => navigator.clipboard?.writeText(title).then(() => toast('Скопировано'))) }, h('span', { class: 'ico' }, ic(icon, 21)), h('span', { class: 'grow' }, h('span', { text: title }), h('small', { text: sub })));
function mediaTabs(chatId, userId) {
  const body = h('div', { class: 'tabbody' }), tabs = [['image', 'Медиа'], ['file', 'Файлы'], ['gifts', 'Подарки']].filter(t => chatId || t[0] === 'gifts');
  if (!userId) tabs.splice(tabs.findIndex(t => t[0] === 'gifts'), 1);
  const bar = h('div', { class: 'seg tabs' }), show = async k => {
    $$('button', bar).forEach(b => b.classList.toggle('on', b.dataset.k === k)); body.replaceChildren(hint('Загрузка…'));
    try {
      if (k === 'gifts') body.replaceChildren(giftsSection(userId));
      else {
        const d = await api(`/api/chats/${chatId}/media?kind=${k}`);
        if (!d.messages.length) body.replaceChildren(hint('Пока ничего нет'));
        else if (k === 'image') body.replaceChildren(h('div', { class: 'media-grid' }, d.messages.map(m => h('button', { class: 'mg', type: 'button', onclick: () => openLightbox(m) }, h('img', { src: m.media.url, alt: '', loading: 'lazy' })))));
        else body.replaceChildren(h('div', { class: 'rows' }, d.messages.map(m => h('a', { class: 'row', href: m.media.url, target: '_blank', rel: 'noopener' }, h('span', { class: 'ico' }, ic('file', 21)), h('span', { class: 'grow' }, h('span', { text: m.media.name }), h('small', { text: fmtSize(m.media.size) + ' · ' + listTime(m.created_at) }))))));
      }
    } catch (e) { body.replaceChildren(hint(e.message)); }
  };
  tabs.forEach(([k, t]) => bar.append(h('button', { type: 'button', dataset: { k }, text: t, onclick: () => show(k) }))); if (tabs.length) show(tabs[0][0]);
  return h('div', {}, bar, body);
}
async function openUserProfile(u, chat) {
  let full = { user: u, presence: null };
  try { if (u.id !== S.me.id) full = await api('/api/users/' + u.id); } catch { /* use what we have */ }
  const user = u.id === S.me.id ? S.me : full.user, isMe = user.id === S.me.id;
  const priv = chat || [...S.chats.values()].find(c => c.kind === 'private' && c.peer?.id === user.id);
  const actions = h('div', { class: 'quick-actions' },
    !isMe && qa('send', 'Написать', () => { closeModal(); startChatWith(user); }), !isMe && qa('phone', 'Звонок', () => { closeModal(); startChatWith(user).then(() => startCall(false)); }),
    !isMe && qa('video', 'Видео', () => { closeModal(); startChatWith(user).then(() => startCall(true)); }), !isMe && qa('gift', 'Подарок', () => { closeModal(); startChatWith(user).then(() => openGifts()); }),
    isMe && qa('edit', 'Изменить', () => openSettings('profile')), isMe && qa('gear', 'Настройки', () => openSettings('main')));
  const body = h('div', {}, profileCard(user, isMe ? 'в сети' : presenceText(full.presence)), actions,
    h('div', { class: 'rows' }, user.username ? infoRow('at', '@' + user.username, user.collectible ? '◆ коллекционный юзернейм' : 'Имя пользователя', () => navigator.clipboard?.writeText('@' + user.username).then(() => toast('Скопировано'))) : null,
      user.phone ? infoRow('phone', user.phone, 'Телефон') : null, user.bio ? infoRow('info', user.bio, 'О себе', () => {}) : null),
    mediaTabs(priv?.id, user.id));
  presentSheet(isMe ? 'Мой профиль' : 'Профиль', body, null, false, isMe ? null : iconBtn('more', 'Ещё', e => { const r = e.currentTarget.getBoundingClientRect(); openMenu(r.right - 220, r.bottom + 4, [
    { icon: 'block', label: (full.blocked_by_me ? 'Разблокировать' : 'Заблокировать'), fn: () => blockUser(user, !full.blocked_by_me), cls: full.blocked_by_me ? '' : 'danger' }]); }));
}
function qa(icon, label, fn) { return h('button', { class: 'qa', type: 'button', onclick: fn }, ic(icon, 22), h('span', { text: label })); }
function openChatInfo(c) { if (c.kind === 'group') openGroupInfo(c); else if (c.kind === 'saved') openUserProfile(S.me); else openUserProfile(c.peer, c); }

/* ---------- users picker, groups */
function userPicker({ exclude = [], onPick, selected = new Map() }) {
  const q = h('input', { class: 'txt', placeholder: 'Поиск по @username или имени', autocomplete: 'off' }), list = h('div', { class: 'rows' }), chips = h('div', { class: 'chips' }); let t, shown = [];
  const drawChips = () => { chips.replaceChildren(...[...selected.values()].map(u => h('span', { class: 'chip-user' }, u.display_name, h('button', { type: 'button', text: '×', onclick: () => { selected.delete(u.id); drawChips(); draw(shown); } })))); chips.classList.toggle('hidden', !selected.size); };
  const draw = users => { shown = users; list.replaceChildren(...users.filter(u => !exclude.includes(u.id)).map(u => h('button', { class: 'row', type: 'button', onclick: () => { onPick(u); drawChips(); draw(shown); } },
    avatarEl(u, 40), h('span', { class: 'grow' }, nameEl(u), h('small', { text: u.username ? '@' + u.username : '' })), selected.has(u.id) ? ic('check', 20, 'chk') : null))); };
  q.addEventListener('input', () => { clearTimeout(t); const v = cleanName(q.value); if (v.length < 2) { draw(known); return; } t = setTimeout(async () => { try { draw((await api('/api/users/search?q=' + encodeURIComponent(v))).users); } catch (e) { toast(e.message); } }, 250); });
  const known = [...S.chats.values()].filter(c => c.kind === 'private' && c.peer).map(c => c.peer); draw(known); drawChips();
  return { el: h('div', {}, h('div', { class: 'pad' }, q), chips, list), drawChips };
}
function openNewGroup() {
  const sel = new Map(), title = h('input', { class: 'txt', placeholder: 'Название группы', maxLength: 60 });
  const pk = userPicker({ selected: sel, onPick: u => { sel.has(u.id) ? sel.delete(u.id) : sel.set(u.id, u); pk.drawChips(); } });
  const go = h('button', { class: 'btn primary wide', text: 'Создать группу', onclick: async () => {
    if (!title.value.trim()) { toast('Введите название'); return; }
    try { go.disabled = true; const r = await api('/api/groups', { method: 'POST', body: { title: title.value.trim(), members: [...sel.keys()] } }); closeModal(); upsertChat(r.chat); openChat(r.chat.id); } catch (e) { toast(e.message); go.disabled = false; }
  } });
  showModal(sheetWith('Новая группа', h('div', {}, h('div', { class: 'pad' }, title), secLabel('Участники'), pk.el, h('div', { class: 'pad' }, go))));
}
async function openGroupInfo(c) {
  let members = []; try { members = (await api(`/api/chats/${c.id}/members`)).members; } catch (e) { toast(e.message); return; }
  const admin = c.role === 'owner' || c.role === 'admin', isOwner = c.role === 'owner';
  const list = h('div', { class: 'rows' }, members.map(m => h('button', { class: 'row', type: 'button', onclick: e => {
    if (m.user.id === S.me.id) return openUserProfile(S.me); const r = e.currentTarget.getBoundingClientRect();
    openMenu(r.left + 40, r.bottom - 10, [{ icon: 'user', label: 'Профиль', fn: () => openUserProfile(m.user) }, { icon: 'send', label: 'Написать', fn: () => { closeModal(); startChatWith(m.user); } },
      isOwner && m.role !== 'owner' && { icon: 'star', label: m.role === 'admin' ? 'Снять права администратора' : 'Сделать администратором', fn: async () => { try { await api(`/api/chats/${c.id}/members/${m.user.id}`, { method: 'PATCH', body: { role: m.role === 'admin' ? 'member' : 'admin' } }); openGroupInfo(S.chats.get(c.id)); } catch (er) { toast(er.message); } } },
      admin && m.role !== 'owner' && !(m.role === 'admin' && !isOwner) && { icon: 'trash', label: 'Удалить из группы', cls: 'danger', fn: async () => { try { await api(`/api/chats/${c.id}/members/${m.user.id}`, { method: 'DELETE' }); openGroupInfo(S.chats.get(c.id)); } catch (er) { toast(er.message); } } }]);
  } }, avatarEl(m.user, 42), h('span', { class: 'grow' }, nameEl(m.user), h('small', { text: m.presence && m.presence.online && !m.presence.hidden ? 'в сети' : presenceText(m.presence) })),
    m.role !== 'member' ? h('span', { class: 'coll-tag', text: m.role === 'owner' ? 'владелец' : 'админ' }) : null)));
  const inviteBtn = admin ? row('link', 'Ссылка-приглашение', 'Скопировать ссылку', async () => {
    const code = S.chats.get(c.id)?.invite_code || c.invite_code; navigator.clipboard?.writeText(`${location.origin}/?join=${code}`).then(() => toast('Ссылка скопирована'), () => toast(`${location.origin}/?join=${code}`));
  }) : null;
  const body = h('div', {}, profileCard({ id: c.id + 2, display_name: c.title }, `${c.members_count} участников`, { id: c.id + 2, display_name: c.title, avatar: null }),
    h('div', { class: 'rows' }, admin ? row('edit', 'Изменить название', c.title, () => renameGroup(c)) : null, inviteBtn, row('users', 'Добавить участника', null, () => addMembers(c)),
      row(c.muted ? 'bell' : 'belloff', c.muted ? 'Включить уведомления' : 'Выключить уведомления', null, () => { patchChat(c, { muted: !c.muted }); closeModal(); }, null)),
    secLabel(`Участники · ${members.length}`), list, mediaTabs(c.id, null),
    h('div', { class: 'pad' }, h('button', { class: 'btn danger wide', text: 'Покинуть группу', onclick: () => { closeModal(); leaveGroup(c); } })));
  presentSheet('Информация о группе', body);
}
async function renameGroup(c) {
  const inp = h('input', { class: 'txt', value: c.title, maxLength: 60 });
  if (await confirmDialog('Название группы', 'Сохранить', false, inp)) { try { await api('/api/chats/' + c.id, { method: 'PATCH', body: { title: inp.value } }); } catch (e) { toast(e.message); } }
}
function addMembers(c) {
  api(`/api/chats/${c.id}/members`).then(({ members }) => {
    const pk = userPicker({ exclude: members.map(m => m.user.id), onPick: async u => { try { await api(`/api/chats/${c.id}/members`, { method: 'POST', body: { user_id: u.id } }); toast(u.display_name + ' добавлен(а)'); openGroupInfo(S.chats.get(c.id)); } catch (e) { toast(e.message); } } });
    presentSheet('Добавить участника', pk.el, () => openGroupInfo(S.chats.get(c.id)));
  }).catch(e => toast(e.message));
}
async function handleJoinLink() {
  const code = new URLSearchParams(location.search).get('join'); if (!code || !S.me) return; history.replaceState(null, '', '/');
  try {
    const p = await api('/api/join/' + encodeURIComponent(code));
    if (p.joined) { openChat(p.chat_id); return; }
    if (await confirmDialog(`Вступить в группу «${p.title}»? Участников: ${p.members_count}.`, 'Вступить', false)) { const r = await api('/api/join/' + encodeURIComponent(code), { method: 'POST' }); upsertChat(r.chat); openChat(r.chat.id); }
  } catch (e) { toast(e.message); }
}

/* ---------- gifts */
function giftsSection(userId) {
  const box = h('div', { class: 'gift-grid' }, hint('Загрузка…'));
  api(`/api/users/${userId}/gifts`).then(d => {
    if (!d.gifts.length) { box.replaceChildren(hint('Пока нет подарков')); return; }
    box.replaceChildren(...d.gifts.map(g => h('div', { class: 'gift-tile', style: `--gh:${g.hue}`, title: `${g.name} от ${g.sender_name}` + (g.note ? ': ' + g.note : '') }, h('span', { class: 'gt-emoji', text: g.emoji }), g.supply ? h('small', { text: '№' + g.number }) : null)));
  }).catch(() => box.replaceChildren(hint('Не удалось загрузить'))); return box;
}
async function openGifts() {
  const a = S.active; if (!a || a.chat.kind !== 'private') { toast('Подарки можно дарить в личных чатах'); return; }
  let d; try { d = await api('/api/gifts'); } catch (e) { toast(e.message); return; } S.me.balance = d.balance;
  const grid = h('div', { class: 'shop-grid' });
  d.catalog.forEach(g => { const out = g.supply && g.left <= 0;
    grid.append(h('button', { class: 'shop-item' + (out ? ' out' : ''), style: `--gh:${g.hue}`, disabled: out, onclick: () => giftPreview(g, d.balance) }, h('span', { class: 'si-emoji', text: g.emoji }), h('b', { text: g.name }), h('span', { class: 'si-price', text: '✦ ' + g.price }), g.supply ? h('small', { class: 'si-left', text: out ? 'Раскуплен' : `ост. ${g.left} из ${g.supply}` }) : null)); });
  presentSheet('Подарки', h('div', {}, h('div', { class: 'shop-head' }, h('span', { text: 'Для ' + a.chat.title }), h('span', { class: 'chip', text: '✦ ' + d.balance })), grid));
}
function giftPreview(g, balance) {
  const a = S.active; if (!a) return; const note = h('textarea', { class: 'txt', rows: 2, maxLength: 120, placeholder: 'Добавить подпись (необязательно)' }), enough = balance >= g.price;
  const send = h('button', { class: 'btn primary wide', text: enough ? `Отправить за ✦ ${g.price}` : `Не хватает ✦ ${g.price - balance}`, disabled: !enough, onclick: async () => {
    send.disabled = true; try { const r = await api(`/api/chats/${a.id}/gifts`, { method: 'POST', body: { code: g.code, note: note.value } }); S.me.balance = r.balance; closeModal(); if (S.active === a) appendMessage(r.message); } catch (e) { toast(e.message); send.disabled = false; } } });
  presentSheet(g.name, h('div', { class: 'pad col gift-preview', style: `--gh:${g.hue}` }, h('div', { class: 'gift-art big' }, h('span', { class: 'gift-emoji', text: g.emoji })), h('div', { class: 'gp-price', text: '✦ ' + g.price }),
    g.supply ? h('div', { class: 'gift-num', text: `Лимитированный · осталось ${g.left} из ${g.supply}` }) : null, note, send), () => openGifts());
}

/* ---------- settings */
async function saveSettings(patch) {
  const before = { ...S.me.settings }; Object.assign(S.me.settings, patch); applyTheme(); if ($('.drawer.open')) fillDrawer();
  try { const r = await api('/api/me', { method: 'PATCH', body: { settings: patch } }); S.me = r; } catch (err) { S.me.settings = before; applyTheme(); toast(err.message); }
}
async function saveStyle(patch) { try { S.me = await api('/api/me', { method: 'PATCH', body: { style: patch } }); openSettings('perks', true); } catch (err) { toast(err.message); } }
const TITLES = { main: 'Настройки', profile: 'Изменить профиль', notify: 'Уведомления и звуки', privacy: 'Конфиденциальность', look: 'Настройки чатов', perks: 'Оформление профиля', sparks: 'Искры и подарки', collect: 'Коллекционные юзернеймы', blocked: 'Заблокированные', devices: 'Устройства', password: 'Пароль' };
function openSettings(page = 'main', quiet = false) {
  const pages = { main: pgMain, profile: pgProfile, notify: pgNotify, privacy: pgPrivacy, look: pgLook, perks: pgPerks, sparks: pgSparks, collect: pgCollect, blocked: pgBlocked, devices: pgDevices, password: pgPassword };
  presentSheet(TITLES[page], pages[page](), page === 'main' ? null : () => openSettings('main'), quiet);
}
function pgMain() {
  const me = S.me;
  return h('div', {}, h('button', { class: 'me-card', type: 'button', onclick: () => openSettings('profile') }, avatarEl(me, 68), h('span', { class: 'grow' }, h('span', { class: 'mc-name' }, nameEl(me)), h('small', { text: [me.phone, me.username ? '@' + me.username : null].filter(Boolean).join(' · ') }), h('small', { text: me.bio || 'Добавьте информацию о себе' }))),
    h('div', { class: 'rows' }, row('bell', 'Уведомления и звуки', null, () => openSettings('notify')), row('lock', 'Конфиденциальность', null, () => openSettings('privacy')), row('palette', 'Настройки чатов', 'Тема, цвет, фон, размер текста', () => openSettings('look')),
      row('devices', 'Устройства', 'Активные сеансы', () => openSettings('devices'))),
    h('div', { class: 'rows' }, row('star', 'Искры и подарки', 'Баланс: ' + me.balance, () => openSettings('sparks')), row('diamond', 'Коллекционные юзернеймы', null, () => openSettings('collect')),
      me.perks ? row('palette', 'Оформление профиля', 'Обложка, узор, цвет имени, статус', () => openSettings('perks'), h('span', { class: 'badge', text: me.perks.badge })) : h('div', { class: 'row locked' }, h('span', { class: 'ico' }, ic('palette', 21)), h('span', { class: 'grow' }, h('span', { text: 'Оформление профиля' }), h('small', { text: 'Скоро в Premium' })))),
    h('div', { class: 'rows' }, row('block', 'Заблокированные', null, () => openSettings('blocked')), row('logout', 'Выйти', null, async () => { if (await confirmDialog('Выйти из аккаунта на этом устройстве?', 'Выйти')) { closeModal(); logout(true); } }, null)),
    h('div', { class: 'foot', text: 'Handsgram ' + (S.config.version || '') }));
}
async function squareJpeg(file, size = 512) {
  const bmp = await createImageBitmap(file), s = Math.min(bmp.width, bmp.height), cv = document.createElement('canvas'); cv.width = cv.height = size;
  cv.getContext('2d').drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, size, size); return new Promise(r => cv.toBlob(r, 'image/jpeg', .9));
}
function pgProfile() {
  const me = S.me, av = h('div', { class: 'edit-av' }, avatarEl(me, 104));
  const file = h('input', { type: 'file', accept: 'image/*', class: 'hidden', onchange: async e => { const f = e.target.files[0]; if (!f) return; try { const blob = await squareJpeg(f); const fd = new FormData(); fd.append('file', blob, 'avatar.jpg'); S.me = await api('/api/me/avatar', { method: 'POST', form: fd }); av.replaceChildren(avatarEl(S.me, 104)); toast('Фото обновлено'); } catch (err) { toast(err.message || 'Не удалось загрузить фото'); } } });
  const name = h('input', { class: 'txt', value: me.display_name, maxLength: 40, placeholder: 'Имя' }), uname = h('input', { class: 'txt', value: me.username ? '@' + me.username : '', placeholder: '@username' });
  const bio = h('textarea', { class: 'txt', rows: 3, maxLength: 160, placeholder: 'О себе', value: me.bio || '' }), counter = h('span', { class: 'counter', text: `${(me.bio || '').length}/160` }); bio.addEventListener('input', () => counter.textContent = `${bio.value.length}/160`);
  const err = h('div', { class: 'error' });
  return h('div', {}, h('div', { class: 'pad col center' }, av, h('div', { class: 'row-btns' }, h('button', { class: 'btn', type: 'button', text: 'Загрузить фото', onclick: () => file.click() }), h('button', { class: 'btn danger', type: 'button', text: 'Удалить', onclick: async () => { try { S.me = await api('/api/me/avatar', { method: 'DELETE' }); av.replaceChildren(avatarEl(S.me, 104)); } catch (e) { toast(e.message); } } })), file),
    h('div', { class: 'pad col' }, h('label', { class: 'field-label' }, 'Имя', name), h('label', { class: 'field-label' }, 'Имя пользователя', uname), h('label', { class: 'field-label' }, 'О себе', bio, counter), me.phone ? h('div', { class: 'field-label' }, 'Телефон', h('div', { class: 'ro', text: me.phone })) : null, err,
      h('button', { class: 'btn primary wide', text: 'Сохранить', onclick: async () => { err.textContent = ''; try { S.me = await api('/api/me', { method: 'PATCH', body: { display_name: name.value, username: cleanName(uname.value) || undefined, bio: bio.value } }); toast('Сохранено'); openSettings('main'); } catch (e) { err.textContent = e.message; } } })),
    h('div', { class: 'rows' }, row('key', me.has_password ? 'Изменить пароль' : 'Задать пароль', 'Для входа по логину', () => openSettings('password'))));
}
function pgPassword() {
  const me = S.me, old = h('input', { class: 'txt', type: 'password', placeholder: 'Текущий пароль', autocomplete: 'current-password' }), nw = h('input', { class: 'txt', type: 'password', placeholder: 'Новый пароль (от 8 символов)', autocomplete: 'new-password' }), err = h('div', { class: 'error' });
  return h('div', { class: 'pad col' }, hint(me.username ? 'Пароль нужен, чтобы входить по @username без SMS.' : 'Сначала задайте имя пользователя в профиле.'), me.has_password ? old : null, nw, err,
    h('button', { class: 'btn primary wide', text: 'Сохранить', onclick: async () => { err.textContent = ''; try { await api('/api/me/password', { method: 'POST', body: { old_password: old.value, new_password: nw.value } }); S.me.has_password = true; toast('Пароль сохранён'); openSettings('profile'); } catch (e) { err.textContent = e.message; } } }));
}
function pgNotify() {
  const st = S.me.settings, vol = h('input', { type: 'range', min: 0, max: 100, value: st.sound_volume, onchange: e => { saveSettings({ sound_volume: +e.target.value }); Sound.play(S.me.settings.sound_tone, +e.target.value / 100); } });
  return h('div', {}, secLabel('Звук'), switchRow('Звук сообщений', 'Короткий сигнал при новом сообщении', st.sound, v => saveSettings({ sound: v }), 'bell'),
    h('div', { class: 'pad col' }, h('div', { class: 'field-label', text: 'Мелодия' }), seg([['chime', 'Колокольчик'], ['pop', 'Пузырёк'], ['glass', 'Стекло']], st.sound_tone, v => { saveSettings({ sound_tone: v }); Sound.play(v, S.me.settings.sound_volume / 100); }), h('div', { class: 'field-label' }, 'Громкость', vol)),
    secLabel('Системные уведомления'), switchRow('Уведомления на рабочем столе', 'Когда вкладка не в фокусе', st.desktop_notifications, async (v, box) => {
      if (v && 'Notification' in window && Notification.permission !== 'granted') { const p = await Notification.requestPermission(); if (p !== 'granted') { box.checked = false; toast('Разрешите уведомления в настройках браузера'); return; } }
      else if (v && !('Notification' in window)) { box.checked = false; toast('Браузер не поддерживает уведомления'); return; } saveSettings({ desktop_notifications: v }); }, 'bell'),
    switchRow('Показывать текст', 'Если выключить, будет «Новое сообщение»', st.preview, v => saveSettings({ preview: v }), 'info'));
}
function pgPrivacy() {
  const st = S.me.settings;
  return h('div', {}, secLabel('Кто видит время посещения'), h('div', { class: 'pad' }, seg([['everyone', 'Все'], ['nobody', 'Никто']], st.last_seen, v => saveSettings({ last_seen: v })), h('p', { class: 'hint', text: 'Если выбрать «Никто», другие увидят «был(а) недавно» и не узнают, что вы в сети.' })),
    secLabel('Кто может звонить'), h('div', { class: 'pad' }, seg([['everyone', 'Все'], ['nobody', 'Никто']], st.calls, v => saveSettings({ calls: v }))),
    h('div', { class: 'rows' }, switchRow('Отметки о прочтении', 'Собеседники видят ✓✓, когда вы прочитали', st.read_receipts, v => saveSettings({ read_receipts: v }), 'check'), switchRow('Показывать номер телефона', 'В вашем профиле', st.show_phone, v => saveSettings({ show_phone: v }), 'phone'),
      row('block', 'Заблокированные', null, () => openSettings('blocked')), row('devices', 'Активные сеансы', null, () => openSettings('devices'))));
}
const HUES = [209, 262, 150, 335, 28, 185]; const WALLS = [['default', 'Стандарт'], ['plain', 'Чистый'], ['dots', 'Точки'], ['mint', 'Мята'], ['dusk', 'Сумерки']];
function pgLook() {
  const st = S.me.settings, sw = h('div', { class: 'swatches' }), tiles = h('div', { class: 'tiles' });
  HUES.forEach(hu => sw.append(h('button', { class: 'swatch' + (hu === st.hue ? ' on' : ''), type: 'button', style: `background:hsl(${hu} 70% 55%)`, onclick: e => { $$('.swatch', sw).forEach(x => x.classList.remove('on')); e.currentTarget.classList.add('on'); saveSettings({ hue: hu }); } })));
  WALLS.forEach(([id, label]) => tiles.append(h('button', { class: 'tile wp-' + id + (id === st.wallpaper ? ' on' : ''), type: 'button', text: label, onclick: e => { $$('.tile', tiles).forEach(x => x.classList.remove('on')); e.currentTarget.classList.add('on'); saveSettings({ wallpaper: id }); } })));
  const size = h('input', { type: 'range', min: 12, max: 20, value: st.text_size, onchange: e => saveSettings({ text_size: +e.target.value }) });
  return h('div', {}, h('div', { class: 'pad col' }, h('div', { class: 'field-label', text: 'Тема' }), seg([['dark', 'Тёмная'], ['light', 'Светлая'], ['auto', 'Как в системе']], st.theme, v => saveSettings({ theme: v })),
    h('div', { class: 'field-label', text: 'Цвет акцента' }), sw, h('div', { class: 'field-label', text: 'Фон чата' }), tiles, h('div', { class: 'field-label' }, 'Размер текста', size)),
    switchRow('Отправка по Enter', 'Shift+Enter — новая строка', st.enter_send, v => saveSettings({ enter_send: v }), 'send'));
}
function pgDevices() {
  const box = h('div', { class: 'rows' }, hint('Загрузка…'));
  const load = () => api('/api/sessions').then(d => {
    const cur = d.sessions.find(s => s.current), others = d.sessions.filter(s => !s.current);
    box.replaceChildren(...nn(secLabel('Это устройство'), cur ? sessRow(cur) : null, others.length ? secLabel('Другие сеансы') : null, ...others.map(sessRow),
      others.length ? h('div', { class: 'pad' }, h('button', { class: 'btn danger wide', text: 'Завершить все другие сеансы', onclick: async () => { try { await api('/api/sessions', { method: 'DELETE' }); load(); } catch (e) { toast(e.message); } } })) : null));
  }).catch(e => box.replaceChildren(hint(e.message)));
  const sessRow = s => h('div', { class: 'row' }, h('span', { class: 'ico' }, ic('devices', 21)), h('span', { class: 'grow' }, h('span', { text: s.device }), h('small', { text: (s.online ? 'в сети · ' : 'был(а) ' + listTime(s.last_active) + ' · ') + s.ip })),
    s.current ? null : h('button', { class: 'btn', type: 'button', text: 'Завершить', onclick: async () => { try { await api('/api/sessions/' + s.id, { method: 'DELETE' }); load(); } catch (e) { toast(e.message); } } }));
  load(); return box;
}
function pgBlocked() {
  const box = h('div', { class: 'rows' }, hint('Загрузка…'));
  api('/api/blocks').then(d => {
    if (!d.users.length) { box.replaceChildren(hint('Список пуст')); return; }
    box.replaceChildren(...d.users.map(u => h('div', { class: 'row' }, avatarEl(u, 40), h('span', { class: 'grow' }, nameEl(u), h('small', { text: u.username ? '@' + u.username : '' })),
      h('button', { class: 'btn', type: 'button', text: 'Разблокировать', onclick: async e => { const r = e.currentTarget.closest('.row'); try { await api(`/api/users/${u.id}/block`, { method: 'DELETE' }); r.classList.add('gone'); setTimeout(() => r.remove(), 240); } catch (er) { toast(er.message); } } }))));
  }).catch(e => box.replaceChildren(hint(e.message))); return box;
}
function pgSparks() {
  const me = S.me, bal = h('div', { class: 'spark-balance' }, h('span', { class: 'sp-ico', text: '✦' }), h('b', { text: String(me.balance) }), h('small', { text: 'искр' }));
  const btn = h('button', { class: 'btn primary wide', text: 'Получить ежедневный бонус', onclick: async () => { try { const r = await api('/api/gifts/bonus', { method: 'POST' }); me.balance = r.balance; $('b', bal).textContent = r.balance; toast(`+${r.bonus} искр`); } catch (e) { toast(e.message); } } });
  return h('div', {}, h('div', { class: 'pad col' }, bal, btn, h('p', { class: 'hint', text: 'Искры — внутренняя валюта Handsgram. За них покупаются подарки и коллекционные юзернеймы. Бонус можно забирать раз в сутки.' })), secLabel('Мои подарки'), giftsSection(me.id));
}
function pgCollect() {
  const box = h('div', { class: 'rows' }, hint('Загрузка…')), tiers = { legendary: 'Легендарный', epic: 'Эпический', rare: 'Редкий' };
  api('/api/collectibles').then(d => {
    S.me.balance = d.balance;
    const claimable = d.items.filter(i => i.claimable); const parts = [];
    d.items.forEach(i => {
      let action; if (i.mine) action = i.current ? h('span', { class: 'coll-tag', text: 'используется' }) : h('button', { class: 'btn', type: 'button', text: 'Использовать', onclick: () => useUsername(i.username) });
      else if (i.for_sale) action = h('button', { class: 'btn primary', type: 'button', text: '✦ ' + i.price, onclick: () => buyUsername(i) }); else action = h('span', { class: 'hint', text: i.owner_name ? 'Владелец: ' + i.owner_name : 'Не продаётся' });
      parts.push(h('div', { class: 'row coll-row tier-' + i.tier }, h('span', { class: 'ico' }, ic('diamond', 21)), h('span', { class: 'grow' }, h('span', { class: 'coll-name', text: '@' + i.username }), h('small', { text: tiers[i.tier] })), action));
    });
    if (claimable.length) { const code = h('input', { class: 'txt', placeholder: 'Код основателя' }); parts.push(secLabel('Я основатель'), h('div', { class: 'pad col' }, h('select', { class: 'txt', id: 'claimName' }, claimable.map(i => h('option', { value: i.username, text: '@' + i.username }))), code,
      h('button', { class: 'btn primary wide', type: 'button', text: 'Получить юзернейм', onclick: async () => { try { S.me = await api('/api/collectibles/claim', { method: 'POST', body: { username: $('#claimName').value, code: code.value } }); toast('Юзернейм ваш!'); openSettings('collect', true); } catch (e) { toast(e.message); } } }))); }
    box.replaceChildren(...parts);
  }).catch(e => box.replaceChildren(hint(e.message)));
  return h('div', {}, hint('Коллекционные юзернеймы — короткие редкие имена. @one и @dev легендарные: их получают основатели по коду. Остальные покупаются за искры и остаются у вас навсегда.'), box);
}
async function buyUsername(i) {
  if (!(await confirmDialog(`Купить @${i.username} за ✦ ${i.price}? Он станет вашим именем пользователя.`, 'Купить', false))) { openSettings('collect', true); return; }
  try { S.me = await api(`/api/collectibles/${i.username}/buy`, { method: 'POST' }); toast('Юзернейм теперь ваш!'); } catch (e) { toast(e.message); } openSettings('collect', true);
}
async function useUsername(u) { try { S.me = await api('/api/me', { method: 'PATCH', body: { username: u } }); toast('Готово'); } catch (e) { toast(e.message); } openSettings('collect', true); }
function pgPerks() {
  const me = S.me; if (!me.perks) return hint('Недоступно'); const st = me.style, nameT = h('div', { class: 'tiles' }), coverT = h('div', { class: 'tiles' });
  for (let i = 0; i < 6; i++) { nameT.append(h('button', { class: 'tile' + (st.name_style === i ? ' on' : ''), type: 'button', onclick: () => saveStyle({ name_style: i }) }, h('span', { class: 'name-text perk n' + i, text: 'Aa' })));
    coverT.append(h('button', { class: 'tile cv c' + i + (st.cover === i ? ' on' : ''), type: 'button', onclick: () => saveStyle({ cover: i }) })); }
  const pick = (list, key, cur) => h('div', { class: 'emoji-row' }, list.map(e => h('button', { type: 'button', class: (cur || '') === e ? 'on' : '', text: e || '—', onclick: () => saveStyle({ [key]: e }) })));
  return h('div', {}, profileCard(me), h('div', { class: 'pad col' }, h('div', { class: 'field-label', text: 'Цвет имени' }), nameT, h('div', { class: 'field-label', text: 'Обложка' }), coverT,
    h('div', { class: 'field-label', text: 'Узор на обложке' }), pick(['', '✨', '🔥', '💎', '🚀', '🌸', '⚡', '👑', '🎁'], 'pattern', st.pattern), h('div', { class: 'field-label', text: 'Эмодзи-статус' }), pick(['', '⚡', '🔥', '✨', '🚀', '👑', '🛠', '💎'], 'status_emoji', st.status_emoji),
    h('p', { class: 'hint', text: 'Эти функции пока доступны только @one и @dev. Позже их получат пользователи Premium.' })));
}

/* ---------------- auth.js */
/* ===== auth screens, boot, websocket ===== */
const authView = $('#authView');
function authShell(...kids) {
  return h('div', { class: 'auth-box' }, h('div', { class: 'logo' }, h('div', { class: 'logo-mark' }, ic('send', 40)), h('h1', { text: 'Handsgram' })), h('div', { class: 'auth-card' }, kids));
}
function showAuth() { $('#appView').classList.add('hidden'); authView.classList.remove('hidden'); renderAuth('phone'); }
function showApp() { authView.classList.add('hidden'); $('#appView').classList.remove('hidden'); }
function authError(msg) { const e = $('#authError'); if (e) e.textContent = msg || ''; }
async function authDone(r) {
  S.token = r.token; localStorage.setItem('handsgram_token', r.token); S.me = r.user;
  if (r.new_user) renderAuth('name'); else await boot();
}
function renderAuth(step, ctx = {}) {
  const err = h('div', { id: 'authError', class: 'error' });
  if (step === 'phone') {
    const phone = h('input', { class: 'txt big', type: 'tel', inputMode: 'tel', placeholder: '+49 151 2345678', autocomplete: 'tel', autofocus: true }), btn = h('button', { class: 'btn primary wide', text: 'Далее' });
    const form = h('form', { class: 'form', onsubmit: async e => {
      e.preventDefault(); authError(''); btn.disabled = true;
      try { const r = await api('/api/auth/sms/send', { method: 'POST', body: { phone: phone.value } }); renderAuth('code', { phone: r.phone, dev_code: r.dev_code, retry_in: r.retry_in }); }
      catch (er) { authError(er.message); btn.disabled = false; }
    } }, h('h2', { text: 'Ваш номер телефона' }), h('p', { class: 'sub', text: 'Мы отправим SMS с кодом подтверждения.' }), phone, btn, err,
      h('button', { class: 'link', type: 'button', text: 'Войти по имени пользователя и паролю', onclick: () => renderAuth('login') }));
    authView.replaceChildren(authShell(form)); setTimeout(() => phone.focus(), 50); return;
  }
  if (step === 'code') {
    const code = h('input', { class: 'txt big code', inputMode: 'numeric', maxLength: 5, placeholder: '•••••', autocomplete: 'one-time-code' });
    const submit = async () => {
      authError(''); try { await authDone(await api('/api/auth/sms/verify', { method: 'POST', body: { phone: ctx.phone, code: code.value } })); } catch (er) { authError(er.message); code.value = ''; code.focus(); }
    };
    code.addEventListener('input', () => { code.value = code.value.replace(/\D/g, ''); if (code.value.length === 5) submit(); });
    const resend = h('button', { class: 'link', type: 'button', disabled: true, text: '' }); let left = ctx.retry_in || 30;
    const tick = () => { if (!resend.isConnected) return; resend.disabled = left > 0; resend.textContent = left > 0 ? `Отправить код повторно через ${left} с` : 'Отправить код повторно'; if (left-- > 0) setTimeout(tick, 1000); }; tick();
    resend.onclick = async () => { try { const r = await api('/api/auth/sms/send', { method: 'POST', body: { phone: ctx.phone } }); toast('Код отправлен'); left = r.retry_in; ctx.dev_code = r.dev_code; renderAuth('code', { ...ctx, retry_in: r.retry_in }); } catch (er) { authError(er.message); } };
    const form = h('form', { class: 'form', onsubmit: e => { e.preventDefault(); submit(); } }, h('h2', { text: ctx.phone }), h('p', { class: 'sub', text: 'Введите 5-значный код из SMS.' }), code,
      ctx.dev_code ? h('div', { class: 'devcode' }, 'Тестовый режим: код ', h('b', { text: ctx.dev_code }), h('button', { class: 'link', type: 'button', text: 'подставить', onclick: () => { code.value = ctx.dev_code; submit(); } })) : null,
      h('button', { class: 'btn primary wide', text: 'Войти' }), err, resend, h('button', { class: 'link', type: 'button', text: 'Изменить номер', onclick: () => renderAuth('phone') }));
    authView.replaceChildren(authShell(form)); setTimeout(() => code.focus(), 50); return;
  }
  if (step === 'name') {
    const name = h('input', { class: 'txt big', placeholder: 'Ваше имя', maxLength: 40, autocomplete: 'name' });
    const form = h('form', { class: 'form', onsubmit: async e => { e.preventDefault(); if (!name.value.trim()) { authError('Введите имя'); return; } try { S.me = await api('/api/me', { method: 'PATCH', body: { display_name: name.value } }); await boot(); } catch (er) { authError(er.message); } } },
      h('h2', { text: 'Как вас зовут?' }), h('p', { class: 'sub', text: 'Имя увидят ваши собеседники. Фото и имя пользователя можно добавить позже в настройках.' }), name, h('button', { class: 'btn primary wide', text: 'Продолжить' }), err);
    authView.replaceChildren(authShell(form)); setTimeout(() => name.focus(), 50); return;
  }
  const user = h('input', { class: 'txt', placeholder: '@username', autocomplete: 'username' }), pass = h('input', { class: 'txt', type: 'password', placeholder: 'Пароль', autocomplete: 'current-password' });
  const form = h('form', { class: 'form', onsubmit: async e => { e.preventDefault(); authError(''); try { await authDone(await api('/api/auth/login', { method: 'POST', body: { username: cleanName(user.value), password: pass.value } })); } catch (er) { authError(er.message); } } },
    h('h2', { text: 'Вход по паролю' }), h('p', { class: 'sub', text: 'Пароль можно задать в настройках после входа по SMS.' }), user, pass, h('button', { class: 'btn primary wide', text: 'Войти' }), err,
    h('button', { class: 'link', type: 'button', text: 'Войти по номеру телефона', onclick: () => renderAuth('phone') }));
  authView.replaceChildren(authShell(form));
}

async function boot() {
  try { S.me = await api('/api/me'); } catch { if (S.token) logout(); else showAuth(); return; }
  applyTheme(); showApp(); try { await loadChats(); } catch (e) { toast(e.message); }
  renderChatList(); connectWS(); handleJoinLink();
}
function logout(remote) {
  if (remote && S.token) fetch('/api/auth/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + S.token } }).catch(() => {});
  clearTimeout(S.retryTimer); clearInterval(S.pingTimer); if (S.call) endCall();
  if (S.ws) { S.ws.onclose = null; S.ws.close(); S.ws = null; }
  localStorage.removeItem('handsgram_token');
  Object.assign(S, { token: null, me: null, active: null, wasConnected: false, retries: 0 }); S.chats.clear(); chatEls.clear(); S.drafts.clear();
  $('#chatList').replaceChildren(); closeModal(); closeDrawer(); closeChat(); document.title = 'Handsgram'; applyTheme(); showAuth();
}

/* ---------- websocket */
function connectWS() {
  if (!S.token || S.ws) return;
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`); S.ws = ws;
  ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token: S.token }));
  ws.onmessage = e => { let ev; try { ev = JSON.parse(e.data); } catch { return; } handleEvent(ev); };
  ws.onerror = () => ws.close();
  ws.onclose = ev => { if (S.ws !== ws) return; S.ws = null; clearInterval(S.pingTimer); if (S.call) endCall('Соединение потеряно'); if (ev.code === 4001) { logout(); return; } if (S.token) S.retryTimer = setTimeout(connectWS, Math.min(8000, 800 * ++S.retries)); };
}
const wsOpen = () => S.ws && S.ws.readyState === WebSocket.OPEN;
function wsSend(o) { if (wsOpen()) S.ws.send(JSON.stringify(o)); }
async function onReady() {
  S.retries = 0; clearInterval(S.pingTimer); S.pingTimer = setInterval(() => wsSend({ type: 'ping' }), 25000);
  if (S.wasConnected) { try { await loadChats(); if (S.active) await reloadActive(); } catch { /* ignore */ } } S.wasConnected = true;
}
function handleEvent(ev) {
  switch (ev.type) {
    case 'ready': onReady(); break; case 'message': onMessage(ev); break; case 'message_edited': onEdited(ev); break; case 'message_deleted': onDeleted(ev); break;
    case 'read': onRead(ev); break; case 'typing': onTyping(ev); break; case 'presence': onPresence(ev); break; case 'profile': onProfile(ev); break;
    case 'reaction': onReaction(ev); break; case 'chat': onChatEvent(ev); break; case 'chat_removed': onChatRemoved(ev); break; case 'call': onCall(ev); break;
  }
}

/* ---------- start */
(async function init() {
  applyTheme();
  try { Object.assign(S.config, await (await fetch('/api/config')).json()); } catch { /* ignore */ }
  if (S.token) boot(); else showAuth();
})();

})();
