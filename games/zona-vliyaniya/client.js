/* Зона влияния — клиент. Один интерфейс для игры с ИИ (движок в браузере) и онлайн-комнаты (движок на сервере). */
(() => {
'use strict';
const D = window.ZoneData, E = window.ZoneEngine, R = D.RULES;
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => (n < 0 ? '−' : '') + Math.abs(n).toLocaleString('ru-RU');
const fq = (n, q) => q && q.type === 'y' ? (n < 0 ? '−' : '') + Math.abs(n) : fmt(n);
const P = id => D.POINT[id];
const F = id => D.FAC[id];
const ico = (id, cls) => `<svg class="ico ${cls || ''}" aria-hidden="true"><use href="#${id}"/></svg>`;
const emb = (fac, cls) => `<svg class="${cls || 'em'}" style="--c:${F(fac).color}" aria-hidden="true"><use href="#f-${fac}"/></svg>`;
const RES_ICO = { ammo: 'i-ammo', med: 'i-med', food: 'i-food' };
const store = {
  get(k, d) { try { const v = localStorage.getItem('zv2_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('zv2_' + k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem('zv2_' + k); } catch (e) {} }
};
function plural(n, one, few, many) { const a = Math.abs(n) % 100, b = a % 10; return a > 10 && a < 20 ? many : b > 1 && b < 5 ? few : b === 1 ? one : many; }

/* ---------- состояние клиента ---------- */
const S = {
  screen: 'menu', mode: null, room: null, game: null, prev: null, offset: 0, net: null, local: null,
  name: store.get('name', ''), fac: store.get('fac', 'loners'),
  solo: store.get('solo', { opp: 2, level: 'mid', rounds: 6 }),
  sel: null, numIn: {}, qHidden: null, finalShown: false, online: false, exitArm: 0, lastSound: {}
};

/* ---------- звук (синтез, без файлов) ---------- */
const SND = {
  ctx: null, on: store.get('sound', true),
  init() { if (!this.ctx) { try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} } if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); },
  tone(f, d = .12, type = 'sine', vol = .07, when = 0, slide = 0) {
    if (!this.on || !this.ctx) return;
    const c = this.ctx, t = c.currentTime + when, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + d);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0001, t + d);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + d + .03);
  },
  noise(d = .02, vol = .12, when = 0) {
    if (!this.on || !this.ctx) return;
    const c = this.ctx, b = c.createBuffer(1, Math.max(1, Math.floor(c.sampleRate * d)), c.sampleRate), a = b.getChannelData(0);
    for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / a.length);
    const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; g.gain.value = vol; s.connect(g).connect(c.destination); s.start(c.currentTime + when);
  },
  click() { this.tone(1300, .03, 'square', .025); },
  ok() { this.tone(560, .1, 'triangle', .08); this.tone(840, .16, 'triangle', .08, .09); },
  bad() { this.tone(170, .3, 'sawtooth', .045, 0, 110); },
  tick() { this.tone(1700, .02, 'square', .018); },
  turn() { this.tone(420, .08, 'triangle', .06); this.tone(630, .12, 'triangle', .06, .08); },
  geiger(n = 12, span = .8) { for (let i = 0; i < n; i++) this.noise(.007, .18, Math.random() * span); },
  capture() { this.tone(200, .15, 'square', .04); this.tone(300, .15, 'square', .04, .12); this.tone(450, .26, 'square', .04, .24); },
  siren() { for (let i = 0; i < 3; i++) this.tone(340, .9, 'sawtooth', .04, i * .95, 820); }
};

/* ---------- связь: игра с ИИ в браузере ---------- */
function LocalGame(cfg, saved) {
  const self = this;
  const st = saved || E.create({ seats: cfg.seats, rounds: cfg.rounds, seed: (Math.random() * 2 ** 31) | 0, now: Date.now() });
  let lastSave = 0;
  function emit() {
    const t = Date.now();
    if (t - lastSave > 800 || st.phase === 'finished') { lastSave = t; if (st.phase === 'finished') store.del('soloSave'); else store.set('soloSave', { st, savedAt: t }); }
    onMessage({ t: 'room', room: { code: null, status: st.phase === 'finished' ? 'finished' : 'playing', you: 0, host: 0, opts: { rounds: st.rounds }, seats: st.players.map((p, i) => ({ i, name: p.name, fac: p.fac, bot: p.bot, online: true })) }, game: E.view(st, 0), now: t });
  }
  this.timer = setInterval(() => { if (E.tick(st, Date.now())) emit(); }, 200);
  this.act = a => { const r = E.act(st, 0, a, Date.now()); if (!r.ok) toast(r.err, true); else emit(); };
  this.stop = () => clearInterval(self.timer);
  this.st = st;
  setTimeout(emit, 0);
}
function resumeShift(st) {
  // партия, сохранённая в браузере: сдвигаем таймеры на время, пока вкладка была закрыта
  const saved = store.get('soloSave', null); if (!saved) return null;
  const s = saved.st, shift = Date.now() - saved.savedAt;
  if (s.q && !s.q.revealed) { s.q.deadline += shift; s.q.startedAt += shift; }
  if (s.deadline) s.deadline += shift;
  if (s.waitUntil) s.waitUntil += shift;
  s.botAt = {};
  return s;
}

/* ---------- связь: онлайн ---------- */
function Net() {
  const self = this; let ws = null, closed = false, backoff = 600, queue = [], ready = false;
  self.token = store.get('token', null);
  function open() {
    const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
    ws = new WebSocket(url); ready = false;
    ws.onopen = () => { backoff = 600; ws.send(JSON.stringify({ t: 'hello', token: self.token })); };
    ws.onmessage = e => {
      let m; try { m = JSON.parse(e.data); } catch (x) { return; }
      if (m.t === 'welcome') {
        self.token = m.token; store.set('token', m.token); ready = true;
        S.offset = m.now - Date.now();
        queue.splice(0).forEach(q => ws.send(JSON.stringify(q)));
        ping(); setConn(true); return;
      }
      if (m.t === 'pong') { const rtt = Date.now() - m.c; S.offset = m.s - (m.c + rtt / 2); return; }
      onMessage(m);
    };
    ws.onclose = () => { ready = false; setConn(false); if (!closed) setTimeout(open, backoff = Math.min(backoff * 1.7, 8000)); };
  }
  function ping() { if (ready) ws.send(JSON.stringify({ t: 'ping', c: Date.now() })); }
  self.pinger = setInterval(ping, 15000);
  self.send = m => { if (ready && ws.readyState === 1) ws.send(JSON.stringify(m)); else queue.push(m); };
  self.close = () => { closed = true; clearInterval(self.pinger); try { ws.close(); } catch (e) {} };
  open();
}
function setConn(ok) {
  S.connOk = ok;
  if (S.mode === 'online' && !ok) toast('Связь с сервером потеряна. Переподключаемся…', true, 4000);
}
function send(m) { if (S.net) S.net.send(m); }
function act(a) {
  SND.init();
  if (S.mode === 'solo' && S.local) S.local.act(a);
  else send({ t: 'act', a });
}

/* ---------- входящие ---------- */
function onMessage(m) {
  if (m.t === 'error') { toast(m.msg, !m.soft); return; }
  if (m.t === 'left') { if (m.msg) toast(m.msg, true); toMenu(); return; }
  if (m.t !== 'room') return;
  if (m.now && S.mode === 'solo') S.offset = m.now - Date.now();
  S.prev = S.game; S.room = m.room; S.game = m.game;
  if (S.mode === 'online' && S.room.you < 0) { toMenu(); return; }
  if (S.room.status === 'lobby') show('lobby');
  else if (S.game) show('gameScreen');
  render();
}

/* ---------- экраны ---------- */
function show(id) {
  if (S.screen === id) return;
  S.screen = id;
  for (const s of ['menu', 'setup', 'lobby', 'gameScreen']) $('#' + s).classList.toggle('hide', s !== id);
  window.scrollTo(0, 0);
  if (id === 'gameScreen') buildMap();
  if (id === 'menu') renderMenu();
}
function toMenu() {
  if (S.local) { S.local.stop(); S.local = null; }
  S.mode = null; S.room = null; S.game = null; S.prev = null; S.finalShown = false; S.sel = null;
  ['#qdlg', '#final', '#rules'].forEach(s => $(s).classList.add('hide'));
  history.replaceState(null, '', location.pathname);
  show('menu'); renderMenu();
}

/* ---------- карта ---------- */
const W = 1000, H = 760;
function plateW(id) { return Math.max(150, P(id).name.length * 8.6 + 30); }
const PH = 56;
const MAP_IMG = 'img/zone-map.webp';
function staticMap(full) {
  let s = '';
  // подложка: местность Зоны (аэроснимок), туман за краем листа
  if (full) s += `<rect x="-1200" y="-900" width="3400" height="2560" fill="#a2a18e"/>`;
  s += `<image href="${MAP_IMG}" x="0" y="0" width="${W}" height="${H}" preserveAspectRatio="none"/>`;
  // координатная сетка КПК
  let g = ''; for (let x = 100; x < W; x += 100) g += `M${x} 0V${H}`; for (let y = 100; y < H; y += 100) g += `M0 ${y}H${W}`;
  s += `<path d="${g}" stroke="#ece4c8" stroke-opacity=".13" stroke-width="1" fill="none"/>`;
  if (full) {
    const cols = 'АБВГДЕЖЗИК';
    for (let i = 0; i < 10; i++) s += `<text class="gridlbl" x="${50 + i * 100}" y="15" text-anchor="middle">${cols[i]}</text>`;
    for (let j = 0; j < 8; j++) s += `<text class="gridlbl" x="8" y="${54 + j * 100}">${j + 1}</text>`;
  }
  // 10-километровая зона вокруг ЧАЭС
  const c = P('chnpp');
  s += `<circle cx="${c.x}" cy="${c.y}" r="300" fill="none" stroke="#e07a45" stroke-opacity=".55" stroke-width="1.5" stroke-dasharray="7 7"/>`;
  if (full) {
    s += `<text class="mapnote" x="${c.x - 214}" y="${c.y + 222}" transform="rotate(-36 ${c.x - 214} ${c.y + 222})">10-километровая зона</text>`;
    s += `<text class="mapnote" x="250" y="40">р. Припять</text>`;
  }
  // маршруты: тёмная подложка и линия
  const rp = ([a, b]) => `M${P(a).x} ${P(a).y}L${P(b).x} ${P(b).y}`;
  s += '<g id="routecase">' + D.ROUTES.map(r => `<path class="route-case${r[2] ? ' long' : ''}" d="${rp(r)}"/>`).join('') + '</g>';
  s += '<g id="routes">' + D.ROUTES.map(([a, b, k]) => `<path id="r-${a}-${b}" class="route${k ? ' long' : ''}" d="${rp([a, b])}"/>`).join('') + '</g>';
  s += '<g id="fx"></g><g id="plates"></g><g id="squads"></g>';
  return s;
}
function buildMap() {
  const svg = $('#map');
  if (!svg.dataset.built) { svg.innerHTML = staticMap(true); svg.dataset.built = 1; }
}
function routeEl(a, b) { return document.getElementById('r-' + a + '-' + b) || document.getElementById('r-' + b + '-' + a); }
function pointOwnerTag(v, o) {
  if (o.owner != null) { const p = v.players[o.owner]; return { text: p.name + (E.homeOf(p) === o.id ? ' · база' : ''), color: F(p.fac).color, home: E.homeOf(p) === o.id }; }
  if (o.npc) return { text: F(o.npc).short + (o.contested ? ' · спорная' : ''), color: F(o.npc).color, npc: true };
  return { text: 'Мутанты', color: '#988f78', wild: true };
}
function renderMap(v, svg, opts) {
  opts = opts || {};
  const me = v.you, myTurn = isMyChoice(v);
  const moves = myTurn ? E.moves(v, me) : [];
  const reach = Object.fromEntries(moves.map(m => [m.to, m]));
  // маршруты
  for (const [a, b] of D.ROUTES) {
    const el = svg.querySelector('#r-' + a + '-' + b); if (!el) continue;
    const meTo = myTurn && ((v.players[me].pos === a && reach[b]) || (v.players[me].pos === b && reach[a]));
    el.classList.toggle('reach', !!meTo);
    el.classList.toggle('closed', !!v.closed[E.routeKey(a, b)]);
  }
  // идущая вылазка
  let fx = '';
  if (v.sortie && ['event', 'assault'].includes(v.phase)) {
    const a = P(v.sortie.from), b = P(v.sortie.to), mover = v.players[v.sortie.seat];
    fx += `<path class="route moving" style="stroke:${F(mover.fac).color}" d="M${a.x} ${a.y}L${b.x} ${b.y}"/>`;
  }
  for (const k in v.closed) {
    const [a, b] = k.split('|'); const x = (P(a).x + P(b).x) / 2, y = (P(a).y + P(b).y) / 2;
    fx += `<g transform="translate(${x} ${y})"><rect x="-13" y="-13" width="26" height="26" rx="5" fill="#3b2418" stroke="#c65a28"/><path d="M-6 -6 6 6M6 -6-6 6" stroke="#f2a275" stroke-width="2.4" stroke-linecap="round"/></g>`;
  }
  svg.querySelector('#fx').innerHTML = fx;
  // таблички
  let plates = '';
  const busy = v.as && v.as.point;
  const widths = {};
  for (const o of v.points) {
    const b = P(o.id);
    const def0 = E.defense(v, o.id, me, null).total;
    const stk0 = (o.stock.ammo || 0) + (o.stock.med || 0) + (o.stock.food || 0);
    const items = [def0, o.garrison || null, b.danger, stk0 || null, b.shelter ? '' : null, (o.stock.art || o.fresh) ? '' : null].filter(x => x !== null);
    const sw = items.reduce((a, t) => a + 17 + (t !== '' ? String(t).length * 7.4 + 8 : 3), 12);
    widths[o.id] = Math.max(plateW(o.id), sw + 8);
  }
  for (const o of v.points) {
    const b = P(o.id), w = widths[o.id], x0 = b.x - w / 2, y0 = b.y - PH / 2;
    const tag = pointOwnerTag(v, o);
    const def = E.defense(v, o.id, me, null).total;
    const cls = ['plate', reach[o.id] && !reach[o.id].block ? 'target' : '', S.sel === o.id && !opts.mini ? 'sel' : '', busy === o.id ? 'hit' : ''].join(' ');
    const fillOp = o.owner != null ? .2 : tag.npc ? .07 : 0;
    const stroke = o.owner != null ? tag.color : tag.npc ? tag.color + 'aa' : '#7c735d';
    plates += `<g class="${cls}" data-id="${o.id}" tabindex="${opts.mini ? -1 : 0}" role="button" aria-label="${esc(b.name)}: ${esc(tag.text)}, оборона ${def}">`;
    // ярлык владельца
    const tw = Math.min(w, tag.text.length * 7.2 + (tag.home ? 34 : 20));
    plates += `<path d="M${x0 + 2} ${y0 - 18}h${tw}v18h${w - tw}v${PH + 3}h${-w}Z" fill="#0a0a07" fill-opacity=".4" pointer-events="none"/>`;
    plates += `<rect x="${x0}" y="${y0 - 21}" width="${tw}" height="20" rx="3" fill="${tag.color}"/>`;
    if (tag.home) plates += `<use href="#i-flag" x="${x0 + 4}" y="${y0 - 19}" width="15" height="15" fill="none" stroke="#12110c" stroke-width="2.2"/>`;
    plates += `<text x="${x0 + (tag.home ? 22 : 8)}" y="${y0 - 6}" font-size="13" font-weight="600" fill="#12110c" font-family="Golos Text,system-ui">${esc(tag.text)}</text>`;
    plates += `<rect class="bg" x="${x0}" y="${y0}" width="${w}" height="${PH}" rx="5" style="stroke:${stroke};${tag.wild ? 'stroke-dasharray:4 4' : ''}"/>`;
    if (fillOp) plates += `<rect x="${x0}" y="${y0}" width="${w}" height="${PH}" rx="5" fill="${tag.color}" fill-opacity="${fillOp}" pointer-events="none"/>`;
    plates += `<text class="nm" x="${x0 + 12}" y="${y0 + 24}">${esc(b.name)}</text>`;
    // строка статуса: оборона, гарнизон, опасность, укрытие, артефакт, очки
    let sx = x0 + 12; const sy = y0 + 33; let st = '';
    const item = (icon, text, color) => { st += `<use href="#${icon}" x="${sx}" y="${sy}" width="14" height="14" fill="none" stroke="${color || '#c4b998'}" stroke-width="2"/>`; sx += 17; if (text !== '') { st += `<text class="st" x="${sx}" y="${sy + 11.5}"${color ? ` style="fill:${color}"` : ''}>${text}</text>`; sx += String(text).length * 7.4 + 8; } else sx += 3; };
    item('i-shield', def);
    if (o.garrison) item('i-ammo', o.garrison);
    item('i-danger', b.danger, b.danger >= 3 ? '#f2a275' : b.danger === 2 ? '#d9a840' : null);
    const stk = (o.stock.ammo || 0) + (o.stock.med || 0) + (o.stock.food || 0);
    if (stk) item('i-box', stk);
    if (b.shelter) item('i-roof', '');
    if (o.stock.art || o.fresh) item('i-art', '', '#73b0bb');
    plates += st + '</g>';
  }
  svg.querySelector('#plates').innerHTML = plates;
  // отряды
  let sq = '';
  const at = {};
  for (const p of v.players) (at[p.pos] = at[p.pos] || []).push(p);
  for (const id in at) {
    const b = P(id), w = widths[id];
    at[id].forEach((p, i) => {
      const x = b.x + w / 2 + 16 + i * 27, y = b.y - PH / 2 + 12;
      const mine = p.id === me && !opts.mini;
      sq += `<g class="squad" transform="translate(${x} ${y})"><title>${esc(p.name)}</title>${mine ? '<circle r="15.5" fill="none" stroke="#ebe1c5" stroke-width="2.5"/>' : ''}<circle r="12" fill="${F(p.fac).color}" stroke="#12110c" stroke-width="2"/><text y="5.5" text-anchor="middle" fill="#12110c">${esc(p.name[0] || '?')}</text></g>`;
    });
  }
  svg.querySelector('#squads').innerHTML = sq;
}

/* ---------- верхняя полоса ---------- */
function phaseText(v) {
  const turnP = v.turn != null ? v.players[v.turn] : null;
  const me = v.you;
  if (v.phase === 'finished') return ['Партия окончена', 'итоги ниже'];
  if (v.phase === 'start') return ['Отряды выходят', 'партия начинается'];
  const r = `раунд ${v.round} из ${v.rounds}`;
  if (v.phase === 'initiative') return ['Сводка', r + ' · замер для всех'];
  if (v.phase === 'emission') return ['Выброс', r];
  const who = turnP ? (turnP.id === me ? 'ваш ход' : 'ходит ' + turnP.name) : '';
  if (v.phase === 'event') return ['Событие на маршруте', r + ' · ' + who];
  if (v.phase === 'assault') return ['Штурм: ' + P(v.as.point).name, r + ' · ' + who];
  return [turnP && turnP.id === me ? 'Ваш ход' : 'Ход отрядов', r + (turnP && turnP.id !== me ? ' · ' + who : '')];
}
function renderTop(v) {
  const [a, b] = phaseText(v);
  $('#phase').innerHTML = `<b>${esc(a)}</b><span>${esc(b)}</span>`;
  const rc = $('#roomChip');
  if (S.mode === 'online' && S.room.code) { rc.textContent = S.room.code; rc.classList.remove('hide'); } else rc.classList.add('hide');
}

/* ---------- таймер (общий для всех: срок задаёт сервер) ---------- */
function activeDeadline(v) {
  if (!v || v.phase === 'finished') return null;
  if (v.q && !v.q.revealed) return { at: v.q.deadline, total: v.q.timer, who: 'на ответ', mine: v.q.parts.includes(v.you) && !v.q.answers[v.you] };
  if (v.deadline && v.turn != null) { const p = v.players[v.turn]; return { at: v.deadline, total: v.stage === 'support' ? R.timers.support : R.timers.decision, who: p.id === v.you ? 'на решение' : 'решает ' + p.name, mine: p.id === v.you }; }
  return null;
}
let lastTickSec = -1;
function timerLoop() {
  const v = S.game;
  const d = S.screen === 'gameScreen' ? activeDeadline(v) : null;
  const box = $('#timer');
  if (!d) box.classList.add('hide');
  else {
    const left = Math.max(0, (d.at - (Date.now() + S.offset)) / 1000), sec = Math.ceil(left);
    box.classList.remove('hide'); box.classList.toggle('low', sec <= 10);
    $('#timerNum').textContent = sec; $('#timerWho').textContent = d.who;
    if (d.mine && sec <= 5 && sec > 0 && sec !== lastTickSec) { lastTickSec = sec; SND.tick(); }
  }
  // таймер в окне вопроса
  if (v && v.q && !$('#qdlg').classList.contains('hide')) {
    const q = v.q, left = q.revealed ? 0 : Math.max(0, (q.deadline - (Date.now() + S.offset)) / 1000);
    const n = $('#qNum'), bar = $('#qBar');
    if (n) { n.textContent = q.revealed ? '0' : Math.ceil(left); n.parentElement.classList.toggle('low', left <= 10 && !q.revealed); }
    if (bar) { bar.firstElementChild.style.transform = `scaleX(${q.revealed ? 0 : left / q.timer})`; bar.classList.toggle('low', left <= 10); }
  }
  requestAnimationFrame(timerLoop);
}

/* ---------- помощники ---------- */
function isMyChoice(v) { return v && v.phase === 'turn' && v.stage === 'choose' && v.turn === v.you; }
function me(v) { return v.players[v.you]; }
function costChips(cost, p) {
  if (!cost) return '';
  return Object.keys(cost).filter(k => cost[k]).map(k => `<span class="cost ${p && p.res[k] < cost[k] ? 'short' : ''}">${ico(RES_ICO[k])}−${cost[k]} ${D.RES[k].short}</span>`).join(' ');
}
function pct(x) { return Math.round(x * 100) + '%'; }
function nextEmission(v) { const e = R.emissionEvery; const r = Math.ceil(Math.max(1, v.round) / e) * e; return r <= v.rounds ? r : null; }

/* ---------- панель «Сейчас» ---------- */
function renderNow(v) {
  const el = $('#nowPanel'), my = me(v);
  const tp = v.turn != null ? v.players[v.turn] : null;
  let h = '';
  const whoRow = p => `<div class="who">${emb(p.fac)}<div><b>${esc(p.name)}</b> <span class="note">${esc(F(p.fac).name)}${p.bot ? ' · ИИ' : ''}${p.auto ? ' · автопилот' : ''}</span></div></div>`;
  if (v.phase === 'start') h = `<h2>Сейчас</h2><p>Группировки занимают базы. Через пару секунд — сводка первого раунда.</p>`;
  else if (v.phase === 'initiative') {
    h = `<h2>Сводка раунда ${v.round} <small>замер для всех</small></h2>`;
    if (v.stage === 'q') h += `<p>Все отвечают на один вопрос числом. Ближе всех к правде — ходит первым и получает +${R.initiativeAmmo} патр., второй — +${R.initiativeFood} паёк.</p>${partsLine(v)}`;
    else h += `<p>Порядок ходов в этом раунде:</p><ol class="rank">${v.order.map((s, i) => `<li><span class="n">${i + 1}</span>${emb(v.players[s].fac)}<span>${esc(v.players[s].name)}${s === v.you ? ' (вы)' : ''}</span></li>`).join('')}</ol>`;
  } else if (v.phase === 'turn') {
    if (v.stage === 'choose' && tp.id === v.you) h = myTurnPanel(v);
    else if (v.stage === 'choose') h = `<h2>Ходит ${esc(tp.name)}</h2>${whoRow(tp)}<p>Отряд на точке «${esc(P(tp.pos).name)}». Выбирает вылазку, привал или работу с гарнизоном.</p>`;
    else h = `<h2>Ход завершён</h2>${lastLogLine(v)}`;
  } else if (v.phase === 'event') h = eventPanel(v);
  else if (v.phase === 'assault') h = assaultPanel(v);
  else if (v.phase === 'emission') {
    h = `<h2>Выброс</h2><p class="evtext">Небо наливается багровым. Отряды вне укрытия должны ответить на вопрос: ошибка — ранение, верно — +${R.emissionBonus} очков.</p>`;
    if (v.emi) h += `<p>Вне укрытия: ${v.emi.exposed.map(s => esc(v.players[s].name)).join(', ') || 'никого'}.<br>В укрытии: ${v.emi.safe.map(s => esc(v.players[s].name)).join(', ') || 'никого'}.</p>`;
    if (v.stage === 'res') h += lastLogLine(v);
  } else if (v.phase === 'finished') {
    h = `<h2>Партия окончена</h2><p>Зону держит ${esc(v.players[v.result.rank[0]].name)}.</p><button class="btn" data-act="final">Итоги партии</button>`;
  }
  if (el.dataset.h !== h) { el.innerHTML = h; el.dataset.h = h; }
}
function lastLogLine(v) { const l = v.log[v.log.length - 1]; return l ? `<p class="evtext">${esc(l.text)}</p>` : ''; }
function partsLine(v) {
  const q = v.q; if (!q) return '';
  return `<div class="parts">${q.parts.map(s => { const p = v.players[s], ok = q.answers[s]; return `<span class="chip ${ok ? 'good' : ''}">${ok ? ico('i-check') : ico('i-clock')}${esc(p.name)}</span>`; }).join('')}</div>`;
}
function myTurnPanel(v) {
  const p = me(v), here = v.points.find(o => o.id === p.pos), mv = E.moves(v, p.id);
  let h = `<h2>Ваш ход <small>отряд: ${esc(P(p.pos).name)}</small></h2>`;
  h += `<p>Выберите точку на карте или маршрут ниже. Перевязка, артефакт и гарнизон не тратят ход.</p><div class="actions">`;
  for (const m of mv) {
    const o = v.points.find(x => x.id === m.to), tag = pointOwnerTag(v, o);
    const def = E.defense(v, m.to, p.id, null);
    const kind = m.own ? 'переход на свою точку' : m.isHome ? 'налёт на базу' : 'штурм';
    h += `<button class="mv" data-move="${m.to}" ${m.block ? 'disabled' : ''}><b>${esc(P(m.to).name)}</b><span class="side-tag">${kind}</span>
      <span class="meta"><span style="color:${tag.color}">${esc(tag.text)}</span>${m.own ? '' : `<span>${ico('i-shield')} оборона ${def.total}</span>`}<span>${ico('i-food')} ${m.cost ? '−' + m.cost + ' пров.' : 'бесплатно'}</span><span>${ico('i-danger')} событие ${pct(m.chance)}</span>${m.long ? '<span>долгий путь</span>' : ''}${m.block ? `<span style="color:var(--signal-ink)">${esc(m.block)}</span>` : ''}</span></button>`;
  }
  h += `<button class="mv" data-act="rest"><b>Привал</b><span class="side-tag">ход закончится</span><span class="meta"><span>+${R.restFood} пров.</span><span>починка снаряжения</span><span>${here.owner === p.id && (P(p.pos).shelter || p.fac === 'scientists') ? 'лечит 1 ранение' : 'лечит только в укрытии на своей точке'}</span></span></button></div>`;
  const sub = [];
  if (p.wounds) sub.push(`<button class="btn sm ghost" data-act="heal" ${p.res.med ? '' : 'disabled'}>${ico('i-med')}Перевязать (−1 апт.)</button>`);
  if (p.arts.bracelet && (p.wounds || p.gear === 'broken')) sub.push(`<button class="btn sm ghost" data-art="bracelet">${ico('i-art')}Браслет</button>`);
  if (here.owner === p.id && !v.flags.logi) {
    const cap = R.garrisonCap;
    sub.push(`<button class="btn sm ghost" data-logi="put" data-n="5" ${p.res.ammo >= 5 && here.garrison + 5 <= cap ? '' : 'disabled'}>${ico('i-ammo')}В гарнизон 5</button>`);
    sub.push(`<button class="btn sm ghost" data-logi="put" data-n="10" ${p.res.ammo >= 10 && here.garrison + 10 <= cap ? '' : 'disabled'}>В гарнизон 10</button>`);
    if (here.garrison >= 5) sub.push(`<button class="btn sm ghost" data-logi="take" data-n="5" ${p.res.ammo + 5 <= E.capOf(p, 'ammo') ? '' : 'disabled'}>Забрать 5</button>`);
  }
  if (sub.length) h += `<div class="subacts">${sub.join('')}</div>`;
  if (here.owner === p.id) h += `<p class="note" style="margin-top:10px">Гарнизон «${esc(P(here.id).name)}»: ${here.garrison} патр. Каждые ${p.fac === 'military' ? 4 : R.garrisonStep} дают +1 к обороне (до +${R.garrisonBonusMax}). Патроны можно класть или забирать раз за ход.</p>`;
  return h;
}
function eventPanel(v) {
  const ev = v.ev, tp = v.players[v.turn], mine = tp.id === v.you, p = me(v);
  let h = `<h2>${esc(ev.title)} <small>${esc(P(ev.loc).name)}</small></h2><p class="evtext">${esc(ev.text)}</p>`;
  if (v.stage === 'choose') {
    h += mine ? '<p>Что делаете?</p>' : `<p>Решает ${esc(tp.name)}.</p>`;
    h += '<div class="actions">' + ev.opts.map(o => {
      const can = mine && (!o.cost || Object.keys(o.cost).every(k => p.res[k] >= o.cost[k]));
      return `<button class="optbtn" data-ev="${o.id}" ${can ? '' : 'disabled'}><b><span>${esc(o.label)}</span><span>${costChips(o.cost, mine ? p : null)}${o.q ? `<span class="chip ${o.q >= 3 ? 'warn' : ''}">${o.q >= 3 ? 'сложный вопрос · 90 с' : 'вопрос · 60 с'}</span>` : ''}</span></b><small>${esc(o.hint)}</small></button>`;
    }).join('') + '</div>';
  } else if (v.stage === 'q') {
    const o = ev.opts.find(x => x.id === ev.choice);
    h += `<p>${esc(tp.name)} выбирает «${esc(o.label)}» и отвечает на вопрос.</p>`;
  } else if (ev.outcome) h += `<div class="verdict ${ev.ok ? 'good' : 'bad'}">${esc(ev.outcome)}</div>`;
  return h;
}
function assaultPanel(v) {
  const as = v.as, att = v.players[as.seat], mine = att.id === v.you;
  const nat = E.natisk(v, as), def = E.defense(v, as.point, as.seat, as);
  const defName = as.def != null ? v.players[as.def].name : as.npc ? F(as.npc).name : 'Мутанты';
  let h = `<h2>Штурм <small>${esc(P(as.point).name)}${as.home ? ' · база' : ''}</small></h2>`;
  const li = parts => parts.map(x => `<li><span>${esc(x.label)}</span><b>${x.v > 0 ? '+' : ''}${x.v}</b></li>`).join('');
  h += `<div class="balance"><div class="col"><h4>Натиск · ${esc(att.name)}</h4><div class="big">${nat.total}</div><ul>${li(nat.parts) || '<li><span>ждёт ответа</span></li>'}</ul></div><div class="vs">против</div><div class="col r"><h4>Оборона · ${esc(defName)}</h4><div class="big">${def.total}</div><ul>${li(def.parts)}</ul></div></div>`;
  const tot = Math.max(1, nat.total + def.total);
  h += `<div class="meter" aria-hidden="true"><i style="width:${nat.total / tot * 100}%"></i></div>`;
  h += `<p class="note">Точка взята, если натиск больше обороны.${as.def != null ? ' При равенстве — замер.' : ' При равенстве точка устоит.'}</p>`;
  if (v.stage === 'main') h += `<p>Вопрос штурма: верный ответ даёт +${R.mainHit} натиска.${as.def != null ? ` ${esc(defName)} отвечает тоже: верно — +1 к обороне.` : ''}</p>`;
  else if (v.stage === 'support') {
    const p = att, cost = E.supportCost(p), left = R.supportMax - as.supUsed;
    const need = def.total - nat.total + (as.def != null ? 0 : 1);
    if (mine) {
      h += `<p><b>Не хватает ${need} натиска.</b> Огневая поддержка: −${cost} патр. → сложный вопрос (90 с). Верно — +1 натиск, ошибка — патроны сгорели. Осталось попыток: ${left} из ${R.supportMax}. У вас ${p.res.ammo} патр.</p>`;
      h += `<div class="subacts"><button class="btn hot" data-sup="1" ${p.res.ammo >= cost ? '' : 'disabled'}>${ico('i-ammo')}Огонь (−${cost} патр.)</button><button class="btn ghost" data-sup="0">${need > 0 ? 'Отступить' : 'Закончить штурм'}</button>${p.arts.spray && !as.spray ? `<button class="btn ghost" data-art="spray">${ico('i-art')}Чёрные брызги (+1)</button>` : ''}</div>`;
      if (p.gear === 'broken') h += '<p class="note" style="margin-top:8px">Снаряжение сломано: поддержка стоит вдвое дороже до привала.</p>';
    } else h += `<p>${esc(att.name)} решает, тратить ли патроны на огневую поддержку (не хватает ${need}).</p>`;
  } else if (v.stage === 'support_q') h += `<p>Огневая поддержка: ${esc(att.name)} отвечает на сложный вопрос.</p>`;
  else if (v.stage === 'tb') h += `<p>Силы равны — решает замер между ${esc(att.name)} и ${esc(defName)}.</p>`;
  else if (v.stage === 'result') { const won = as.outcome === 'capture'; const good = mine ? won : as.def === v.you ? !won : true; h += `<div class="verdict ${good ? 'good' : 'bad'}">${esc(as.text)}</div>`; }
  return h;
}

/* ---------- панель отряда ---------- */
function renderSquad(v) {
  const p = me(v), f = F(p.fac), here = v.points.find(o => o.id === p.pos);
  let h = `<h2><span style="display:flex;align-items:center;gap:8px">${emb(p.fac)}${esc(p.name)}</span><small>${fmt(E.scoreOf(v, p.id))} очк.</small></h2>`;
  h += `<div class="pos">${ico('i-route')}<span>Отряд на точке <b>${esc(P(p.pos).name)}</b> · ${here.owner === p.id ? 'своя' : 'чужая'}${P(p.pos).shelter ? ', укрытие есть' : ', без укрытия'}</span></div>`;
  h += '<div class="res">' + ['ammo', 'med', 'food'].map(k => {
    const cap = E.capOf(p, k), val = p.res[k], low = val <= (k === 'ammo' ? 4 : k === 'food' ? 1 : 0);
    return `<div class="r ${low ? 'low' : ''}"><div class="h">${ico(RES_ICO[k])}${D.RES[k].name}</div><div class="v">${val}<small> / ${cap}</small></div><div class="bar"><i style="width:${val / cap * 100}%"></i></div></div>`;
  }).join('') + '</div>';
  const chips = [];
  if (p.wounds >= 2) chips.push(`<span class="chip bad">${ico('i-wound')}Тяжело ранен: штурм невозможен</span>`);
  else if (p.wounds === 1) chips.push(`<span class="chip bad">${ico('i-wound')}Ранен: −1 натиск</span>`);
  if (p.gear === 'broken') chips.push(`<span class="chip bad">${ico('i-gear')}Снаряжение сломано: поддержка ×2</span>`);
  for (const b of p.boosts) chips.push(`<span class="chip good">${ico('i-up')}${esc(D.BOOSTS[b].name)}: ${esc(D.BOOSTS[b].text)}</span>`);
  const ne = nextEmission(v);
  if (ne && v.phase !== 'finished') chips.push(`<span class="chip ${P(p.pos).shelter ? '' : 'warn'}">${ico('i-danger')}Выброс после раунда ${ne}${P(p.pos).shelter ? ' — вы в укрытии' : ' — вы вне укрытия'}</span>`);
  if (p.res.food < 1) chips.push(`<span class="chip bad">${ico('i-food')}Нет провизии: вылазки только с проводником</span>`);
  if (!p.wounds && p.gear === 'ok' && !p.boosts.length) chips.unshift(`<span class="chip good">${ico('i-check')}Отряд в строю</span>`);
  h += `<div class="status">${chips.join('')}</div>`;
  h += `<div class="arts" aria-label="Артефакты">` + Object.keys(D.ARTS).map(k => {
    const a = D.ARTS[k], n = p.arts[k];
    const usable = n && ((k === 'bracelet' && isMyChoice(v) && (p.wounds || p.gear === 'broken')) || (k === 'spray' && v.phase === 'assault' && v.as.seat === p.id && v.stage === 'support' && !v.as.spray));
    return `<button class="art ${n ? '' : 'zero'}" ${usable ? `data-art="${k}"` : 'disabled'} title="${esc(a.name)} (${esc(a.when)}): ${esc(a.text)}">${ico('i-art')}${esc(a.name)} ×${n}</button>`;
  }).join('') + '</div>';
  h += `<p class="note" style="margin:10px 0 0">Перк «${esc(f.perk)}»: ${esc(f.perkText)}</p>`;
  const el = $('#squadPanel'); if (el.dataset.h !== h) { el.innerHTML = h; el.dataset.h = h; }
  // нижняя полоса на телефоне
  const dock = `${['ammo', 'med', 'food'].map(k => `<span class="${p.res[k] <= (k === 'ammo' ? 4 : k === 'food' ? 1 : 0) ? 'low' : ''}">${ico(RES_ICO[k])}<b>${p.res[k]}</b></span>`).join('')}<span>${ico('i-wound')}<b>${p.wounds}</b></span><span>${ico('i-star')}<b>${fmt(E.scoreOf(v, p.id))}</b></span>`;
  if ($('#dock').dataset.h !== dock) { $('#dock').innerHTML = dock; $('#dock').dataset.h = dock; }
}

/* ---------- участники и эфир ---------- */
function renderPlayers(v) {
  const order = v.order && v.order.length ? v.order : v.players.map(p => p.id);
  const seatsOnline = S.room ? S.room.seats : [];
  const h = order.map((s, i) => {
    const p = v.players[s], on = p.bot || (seatsOnline[s] ? seatsOnline[s].online : true);
    return `<li class="prow ${v.turn === s ? 'turn' : ''}"><span class="o">${i + 1}</span>${emb(p.fac)}<div><div class="nm">${esc(p.name)}${s === v.you ? ' <span class="chip">вы</span>' : ''}${p.bot ? ` ${ico('i-bot')}` : ''}${!on ? ' <span class="chip bad">нет связи</span>' : ''}${p.auto && !p.bot ? ' <span class="chip warn">автопилот</span>' : ''}</div>
      <div class="mini"><span>${ico('i-ammo')} ${p.res.ammo}</span><span>${ico('i-med')} ${p.res.med}</span><span>${ico('i-food')} ${p.res.food}</span>${p.wounds ? `<span style="color:var(--signal-ink)">${ico('i-wound')} ${p.wounds}</span>` : ''}<span>${ico('i-route')} ${esc(P(p.pos).name)}</span></div></div><span class="sc">${fmt(E.scoreOf(v, s))}</span></li>`;
  }).join('');
  if ($('#plist').dataset.h !== h) { $('#plist').innerHTML = h; $('#plist').dataset.h = h; }
  $('#orderNote').textContent = v.order && v.order.length ? 'порядок ходов' : '';
}
function renderLog(v) {
  const items = v.log.slice(-60).reverse();
  const key = items.length ? items[0].id + ':' + items.length : '0';
  if ($('#log').dataset.k === key) return;
  $('#log').dataset.k = key;
  $('#log').innerHTML = items.map(l => {
    const c = l.seat != null ? F(v.players[l.seat].fac).color : '#7f7663';
    return `<li class="${l.kind === 'bad' ? 'bad' : l.kind === 'good' ? 'good' : ''}"><span class="r">Р${l.r}</span><span><span class="c" style="--c:${c}"></span>${esc(l.text)}</span></li>`;
  }).join('');
}

/* ---------- окно вопроса ---------- */
function renderQuestion(v) {
  const dlg = $('#qdlg'), q = v.q;
  if (!q || (S.qHidden === q.id)) { dlg.classList.add('hide'); dlg.dataset.k = ''; return; }
  const meIn = q.parts.includes(v.you), my = me(v), ans = q.answers[v.you];
  const key = [q.id, q.revealed, Object.keys(q.answers).length, JSON.stringify(q.removed), JSON.stringify(q.band), my.arts.empty, my.arts.itch, S.numIn[q.id] || ''].join('|');
  dlg.classList.remove('hide');
  if (dlg.dataset.k === key) return;
  dlg.dataset.k = key;
  const diffTxt = q.kind === 'num' ? `Замер · ${q.timer} с` : q.diff >= 3 ? `Сложный · ${q.timer} с` : `Обычный · ${q.timer} с`;
  let h = `<div class="qhead"><span class="chip">${esc(q.label || 'Вопрос')}</span><span class="chip ${q.diff >= 3 ? 'warn' : ''}">${diffTxt}</span><span class="chip">${esc(q.cat)}</span><span class="t"><span class="num" id="qNum">${q.timer}</span><small>с</small></span></div>`;
  h += `<div class="qbar" id="qBar"><i></i></div><p class="qtext" id="qtext">${esc(q.text)}</p>`;
  if (q.kind === 'mc') {
    const removed = (q.removed[v.you] || []);
    h += '<div class="qopts">' + q.opts.map((o, i) => {
      const cls = ['qopt'];
      if (removed.includes(i)) cls.push('gone');
      if (q.revealed && i === q.correct) cls.push('right');
      if (q.revealed && ans && ans.choice === i && i !== q.correct) cls.push('wrong');
      if (!q.revealed && ans && ans.choice === i) cls.push('sel');
      const can = meIn && !ans && !q.revealed && !removed.includes(i);
      let tags = '';
      if (q.revealed && q.res) tags = q.parts.filter(s => q.res[s].choice === i).map(s => `<b style="--c:${F(v.players[s].fac).color}">${esc(v.players[s].name.slice(0, 10))}</b>`).join('');
      return `<button class="${cls.join(' ')}" data-k="${i + 1}" data-ans="${i}" ${can ? '' : 'disabled'}><span>${esc(o)}</span><span class="tags">${tags}</span></button>`;
    }).join('') + '</div>';
  } else {
    if (q.revealed) {
      h += `<div class="numdisp"><span class="num">${fq(q.ans, q)}</span><small>${esc(q.unit)} — верный ответ</small></div><div class="nres">` + q.rank.map((s, i) => {
        const r = q.res[s], p = v.players[s];
        const off = r.value == null ? 'нет ответа' : r.value === q.ans ? 'в точку' : 'мимо на ' + fmt(Math.abs(r.value - q.ans));
        return `<div class="${i === 0 ? 'win' : ''}"><span>${i + 1}. ${esc(p.name)}</span><span>${r.value == null ? '—' : fq(r.value, q)} <em>${off}${p.fac === 'scientists' && r.value != null && r.value !== q.ans ? ' · методика −20%' : ''}</em></span></div>`;
      }).join('') + '</div>';
    } else if (meIn && !ans) {
      const s = S.numIn[q.id] || '';
      h += `<div class="numdisp"><span class="num">${s === '' ? '—' : s === '-' ? '−' : fq(+s, q)}</span><small>${esc(q.unit)}</small></div>`;
      h += '<div class="pad">' + ['7', '8', '9', '⌫', '4', '5', '6', 'OK', '1', '2', '3', '±', '0'].map(k => `<button data-pad="${k}" class="${k === 'OK' ? 'ok' : ''}" ${k === '0' ? 'style="grid-column:span 2"' : ''} aria-label="${k === '⌫' ? 'Стереть' : k === '±' ? 'Сменить знак' : k}">${k}</button>`).join('') + '</div>';
    } else h += `<div class="numdisp"><small>${ans ? 'Ваш ответ: ' + fq(ans.value, q) + ' · ждём остальных' : 'Отвечают участники замера'}</small></div>`;
    if (q.band[v.you]) h += `<div class="band">Зуда: ответ между ${fq(q.band[v.you][0], q)} и ${fq(q.band[v.you][1], q)}</div>`;
  }
  // подвал: участники, артефакты, вердикт
  let foot = '';
  if (!q.revealed) {
    foot += partsLine(v);
    const arts = [];
    if (meIn && !ans && q.kind === 'mc' && my.arts.empty && !q.removed[v.you]) arts.push(`<button class="art" data-art="empty">${ico('i-art')}Пустышка ×${my.arts.empty}: убрать 2 варианта</button>`);
    if (meIn && !ans && q.kind === 'num' && my.arts.itch && !q.band[v.you]) arts.push(`<button class="art" data-art="itch">${ico('i-art')}Зуда ×${my.arts.itch}: показать диапазон</button>`);
    if (v.phase === 'assault' && v.stage === 'main' && v.as.seat === v.you && my.arts.spray && !v.as.spray) arts.push(`<button class="art" data-art="spray">${ico('i-art')}Чёрные брызги: +1 натиск</button>`);
    foot += `<span style="display:flex;gap:6px;flex-wrap:wrap">${arts.join('')}${!meIn ? '<button class="btn sm ghost" data-act="qhide">Скрыть</button>' : ''}</span>`;
  } else foot += verdictFor(v, q);
  h += `<div class="qfoot">${foot}</div>`;
  $('#qcard').innerHTML = h;
  if (!q.revealed && meIn && !ans) { const b = $('#qcard .qopt:not([disabled])') || $('#qcard .pad button'); if (b && !dlg.dataset.focused) { dlg.dataset.focused = q.id; } }
}
function verdictFor(v, q) {
  const me_ = v.you;
  if (q.kind === 'mc') {
    if (!q.parts.includes(me_)) { const right = q.parts.filter(s => q.res[s].correct).map(s => v.players[s].name); return `<span class="verdict ${right.length ? 'good' : 'bad'}">${right.length ? 'Верно: ' + esc(right.join(', ')) : 'Никто не ответил верно'}</span>`; }
    const ok = q.res[me_].correct;
    return `<span class="verdict ${ok ? 'good' : 'bad'}">${ok ? 'Верно' : q.res[me_].choice < 0 ? 'Время вышло' : 'Мимо'}</span>`;
  }
  const first = q.rank[0];
  return `<span class="verdict ${first === me_ ? 'good' : q.parts.includes(me_) ? 'bad' : 'good'}">${first === me_ ? 'Вы точнее всех' : esc(v.players[first].name) + ' точнее всех'}</span>`;
}
function padPress(k) {
  const v = S.game, q = v && v.q; if (!q || q.kind !== 'num' || q.revealed || !q.parts.includes(v.you) || q.answers[v.you]) return;
  let s = S.numIn[q.id] || '';
  if (k === 'OK') { if (s !== '' && s !== '-') { SND.click(); act({ type: 'answer', qid: q.id, value: +s }); } return; }
  if (k === '⌫') s = s.slice(0, -1);
  else if (k === '±') s = s.startsWith('-') ? s.slice(1) : '-' + s;
  else if (s.replace('-', '').length < 9) s = (s === '0' ? '' : s === '-0' ? '-' : s) + k;
  S.numIn[q.id] = s; SND.click(); renderQuestion(v);
}

/* ---------- всплывающая карточка точки ---------- */
function renderPop(v) {
  const pop = $('#pop');
  if (!S.sel || S.screen !== 'gameScreen') { pop.classList.add('hide'); return; }
  const id = S.sel, b = P(id), o = v.points.find(x => x.id === id), tag = pointOwnerTag(v, o), p = me(v);
  const def = E.defense(v, id, v.you, null);
  const mv = isMyChoice(v) ? E.moves(v, v.you).find(m => m.to === id) : null;
  const ownerLine = o.owner != null ? `${emb(v.players[o.owner].fac)}<span>${esc(v.players[o.owner].name)} · ${esc(F(v.players[o.owner].fac).name)}${E.homeOf(v.players[o.owner]) === id ? ' · база группировки' : ''}</span>` : o.npc ? `${emb(o.npc)}<span>${esc(F(o.npc).name)} — гарнизон ИИ${o.contested ? ` · спорная с «${esc(F(o.contested).short)}»` : ''}</span>` : `<span>Ничья — мутанты и аномалии</span>`;
  const stock = ['ammo', 'med', 'food'].filter(k => o.stock[k]).map(k => `${o.stock[k]} ${D.RES[k].short}`).concat(o.stock.art ? ['артефакт'] : []).concat(o.fresh ? ['находка лаборатории'] : []);
  const prod = Object.keys(b.prod).map(k => `+${b.prod[k]} ${D.RES[k].short}`);
  let h = `<h3>${esc(b.name)}<small>${esc(b.sub)}</small></h3><div class="owner" style="--c:${tag.color}">${ownerLine}</div><dl class="kv">`;
  h += `<dt>Оборона</dt><dd><b>${def.total}</b> · ${def.parts.map(x => esc(x.label.toLowerCase()) + ' ' + (x.v > 0 ? '+' : '') + x.v).join(', ')}</dd>`;
  h += `<dt>Гарнизон</dt><dd>${o.garrison} патр.</dd>`;
  h += `<dt>Запасы</dt><dd>${stock.length ? esc(stock.join(', ')) : 'пусто'}</dd>`;
  h += `<dt>Доход владельцу</dt><dd>${prod.length ? esc(prod.join(', ')) + ' за раунд' : 'нет'}</dd>`;
  h += `<dt>Опасность</dt><dd>${b.danger} из 3${mv ? ` · событие ${pct(mv.chance)}` : ''}</dd>`;
  h += `<dt>Укрытие</dt><dd>${b.shelter ? 'есть' : 'нет'}</dd>`;
  h += `<dt>Стоимость</dt><dd>${o.owner != null && E.homeOf(v.players[o.owner]) === id ? R.homeValue : b.value} очк.</dd></dl>`;
  h += '<div class="acts">';
  if (mv) h += `<button class="btn sm ${mv.own ? '' : 'hot'}" data-move="${id}" ${mv.block ? 'disabled' : ''}>${mv.own ? 'Перейти' : mv.isHome ? 'Налёт на базу' : 'Штурмовать'} (${mv.cost ? '−' + mv.cost + ' пров.' : 'бесплатно'})</button>`;
  else if (isMyChoice(v) && id !== p.pos) h += '<span class="note">Сюда нет прямого маршрута от вашего отряда.</span>';
  h += '<button class="btn sm ghost" data-act="popclose">Закрыть</button></div>';
  if (mv && mv.block) h += `<p class="note" style="color:var(--signal-ink);margin:8px 0 0">${esc(mv.block)}</p>`;
  if (pop.dataset.h !== h) { pop.innerHTML = h; pop.dataset.h = h; }
  pop.classList.remove('hide');
  // позиция рядом с табличкой
  const svg = $('#map'), box = $('#mapbox').getBoundingClientRect(), m = svg.getScreenCTM();
  if (m && window.innerWidth > 980) {
    const pt = svg.createSVGPoint(); pt.x = b.x; pt.y = b.y; const s = pt.matrixTransform(m);
    let x = s.x - box.left + 90, y = s.y - box.top - 40;
    if (x + 310 > box.width) x = s.x - box.left - 400;
    y = Math.max(8, Math.min(y, box.height - pop.offsetHeight - 8));
    pop.style.left = Math.max(8, x) + 'px'; pop.style.top = y + 'px';
  }
}

/* ---------- итоги ---------- */
function renderFinal(v) {
  const rank = v.result.rank, my = me(v), place = rank.indexOf(v.you);
  const titles = ['Зона ваша', 'Второе место', 'Третье место', 'Четвёртое место'];
  let h = `<h2 id="finH">${titles[place]}</h2><p>${place === 0 ? `${esc(F(my.fac).name)} держит больше всех. Позывной «${esc(my.name)}» запомнят на Периметре.` : `Зону удержал ${esc(v.players[rank[0]].name)}.`}</p><div class="finrank">`;
  h += rank.map((s, i) => {
    const p = v.players[s], pts = E.scoreOf(v, s), land = pts - p.bonus;
    return `<div style="--c:${F(p.fac).color}"><span class="pl">${i + 1}</span>${emb(p.fac, '')}<span><b>${esc(p.name)}${s === v.you ? ' (вы)' : ''}</b><small>${esc(F(p.fac).name)} · земли ${fmt(land)}, бонусы ${fmt(p.bonus)} · захватов ${p.stats.caps}, оборон ${p.stats.defs}</small></span><span class="pts">${fmt(pts)}</span></div>`;
  }).join('') + '</div>';
  const acc = my.stats.q ? Math.round(my.stats.ok / my.stats.q * 100) : 0;
  h += `<div class="stats"><div><b>${acc}%</b><small>верных ответов</small></div><div><b>${my.stats.caps}</b><small>захватов</small></div><div><b>${my.stats.supportsOk}/${my.stats.supports}</b><small>поддержек огнём</small></div><div><b>${my.stats.events}</b><small>событий в пути</small></div></div>`;
  h += '<div class="close">';
  if (S.mode === 'solo') h += '<button class="btn ghost" data-act="menu">В меню</button><button class="btn" data-act="again">Ещё партия</button>';
  else if (S.room.host === S.room.you) h += '<button class="btn ghost" data-act="leave">Выйти</button><button class="btn" data-act="lobbyAgain">Новая партия в комнате</button>';
  else h += '<button class="btn ghost" data-act="leave">Выйти</button><button class="btn ghost" data-act="finalclose">Посмотреть карту</button>';
  h += '</div>';
  $('#finalBody').innerHTML = h;
  $('#final').classList.remove('hide');
  if (!S.recSaved) {
    S.recSaved = true;
    const rec = store.get('rec', { best: 0, wins: 0, games: 0 });
    rec.games++; if (place === 0) rec.wins++; rec.best = Math.max(rec.best, E.scoreOf(v, v.you)); store.set('rec', rec);
    place === 0 ? SND.capture() : SND.bad();
  }
}

/* ---------- лобби ---------- */
function renderLobby() {
  const r = S.room; if (!r) return;
  $('#roomCode').textContent = r.code;
  const isHost = r.host === r.you;
  const used = new Set(r.seats.map(s => s.fac));
  let h = r.seats.map((s, i) => {
    const mine = i === r.you, canEdit = mine || (isHost && s.bot);
    const opts = D.FACTIONS.map(f => `<option value="${f.id}" ${f.id === s.fac ? 'selected' : ''} ${used.has(f.id) && f.id !== s.fac ? 'disabled' : ''}>${esc(f.name)} — ${esc(P(f.home).name)}</option>`).join('');
    return `<div class="seat" style="--c:${F(s.fac).color}">${emb(s.fac)}<div><b>${esc(s.name)}</b><div class="sub">${s.bot ? `${ico('i-bot')} ИИ · ${esc(D.BOT_LEVELS[s.level || 'mid'].name)}` : `<span class="dot ${s.online ? '' : 'off'}"></span>${s.online ? 'в сети' : 'нет связи'}`}${i === r.host ? ` · ${ico('i-star')} создатель` : ''}${mine ? ' · вы' : ''}</div>
      <div class="sub" style="margin-top:6px">${canEdit ? `<select data-fac-seat="${i}" aria-label="Группировка">${opts}</select>` : `${esc(F(s.fac).name)} · перк «${esc(F(s.fac).perk)}»`}</div></div>
      <div>${isHost && s.bot ? `<button class="btn sm ghost" data-rmbot="${i}">Убрать</button>` : isHost && !mine ? `<button class="btn sm ghost" data-kick="${i}">Освободить</button>` : ''}</div></div>`;
  }).join('');
  for (let i = r.seats.length; i < R.maxSeats; i++) h += `<div class="seat empty"><span></span><div>Свободное место — пришлите друзьям код ${esc(r.code)}${isHost ? ' или добавьте бота' : ''}</div><span></span></div>`;
  if ($('#seats').dataset.h !== h) { $('#seats').innerHTML = h; $('#seats').dataset.h = h; }
  $('#lobbyNote').textContent = isHost ? `Вы создатель комнаты. Начать можно, когда участников хотя бы ${R.minSeats} (люди или боты). Сейчас: ${r.seats.length} из ${R.maxSeats}.` : `Ждём, пока ${r.seats[r.host] ? r.seats[r.host].name : 'создатель'} начнёт партию. Выберите группировку.`;
  $('#hostOpts').classList.toggle('hide', !isHost);
  $('#addBot').classList.toggle('hide', !isHost || r.seats.length >= R.maxSeats);
  $('#lobbyStart').classList.toggle('hide', !isHost);
  $('#lobbyStart').disabled = r.seats.length < R.minSeats;
  seg('#lobbyRounds', R.roundsOptions.map(n => [n, String(n)]), r.opts.rounds, val => send({ t: 'lobby', op: 'options', rounds: +val }));
  seg('#lobbyLevel', Object.entries(D.BOT_LEVELS).map(([k, b]) => [k, b.name]), r.opts.botLevel, val => send({ t: 'lobby', op: 'options', botLevel: val }));
}
function seg(sel, items, cur, on) {
  const el = $(sel);
  const h = items.map(([v, t]) => `<button data-v="${v}" aria-pressed="${String(v) === String(cur)}">${esc(t)}</button>`).join('');
  if (el.dataset.h !== h) { el.innerHTML = h; el.dataset.h = h; }
  el.onclick = e => { const b = e.target.closest('button'); if (b) { SND.click(); on(b.dataset.v); } };
}

/* ---------- главный рендер ---------- */
function render() {
  if (S.screen === 'lobby') return renderLobby();
  const v = S.game; if (!v || S.screen !== 'gameScreen') return;
  renderTop(v); renderMap(v, $('#map'));
  const led = v.phase === 'finished' ? 'off' : ['assault', 'emission'].includes(v.phase) ? 'alert' : (isMyChoice(v) || (v.q && !v.q.revealed && v.q.parts.includes(v.you) && !v.q.answers[v.you])) ? 'turn' : 'wait';
  $('#pdaLed').dataset.s = led;
  if (!S.mapScrolled && window.innerWidth <= 980) { const box = $('#mapbox'), my = P(me(v).pos); if (box.scrollWidth > box.clientWidth) { box.scrollLeft = my.x / 1000 * box.scrollWidth - box.clientWidth / 2; S.mapScrolled = true; } } renderNow(v); renderSquad(v); renderPlayers(v); renderLog(v); renderQuestion(v); renderPop(v);
  sounds(v, S.prev);
  if (v.phase === 'finished' && !S.finalShown) { S.finalShown = true; setTimeout(() => renderFinal(S.game), 900); }
}
function sounds(v, pv) {
  if (!pv) return;
  if (v.q && (!pv.q || pv.q.id !== v.q.id) && v.q.parts.includes(v.you)) SND.turn();
  if (v.q && v.q.revealed && pv.q && pv.q.id === v.q.id && !pv.q.revealed && v.q.parts.includes(v.you)) {
    const r = v.q.res[v.you]; if (v.q.kind === 'mc') (r.correct ? SND.ok() : SND.bad()); else (v.q.rank[0] === v.you ? SND.ok() : SND.bad());
  }
  if (isMyChoice(v) && !isMyChoice(pv)) SND.turn();
  if (v.phase === 'emission' && pv.phase !== 'emission') { SND.siren(); SND.geiger(30, 2.5); }
  if (v.phase === 'event' && pv.phase !== 'event') SND.geiger(10, .6);
  if (v.as && v.stage === 'result' && pv.stage !== 'result' && v.as.outcome === 'capture') SND.capture();
}

/* ---------- меню и настройка ---------- */
function renderMenu() {
  const board = $('#menuBoard');
  if (!board.dataset.built) {
    board.innerHTML = staticMap(false); board.dataset.built = 1;
    const demo = E.create({ seats: [{ name: 'Лис', fac: 'freedom' }, { name: 'Сыч', fac: 'duty' }, { name: 'Кедр', fac: 'bandits' }], rounds: 4, seed: 42, now: 0 });
    const own = { dump: 2, bar: 1, wild: 0, x18: 2, agro: 0 };
    for (const o of demo.points) if (own[o.id] != null) { o.owner = own[o.id]; o.npc = null; }
    demo.players[0].pos = 'wild'; demo.players[2].pos = 'dump';
    const v = E.view(demo, 0); v.you = -1;
    renderMap(v, board, { mini: true });
  }
  $('#nameIn').value = S.name;
  const saved = store.get('soloSave', null);
  $('#resumeBox').classList.toggle('hide', !saved);
  if (saved) { const p = saved.st.players[0]; $('#resumeText').textContent = `Незаконченная партия с ИИ: ${F(p.fac).name}, раунд ${saved.st.round} из ${saved.st.rounds}`; }
  $('#btnCreate').disabled = !S.online; $('#joinForm button').disabled = !S.online; $('#codeIn').disabled = !S.online;
  $('#netNote').innerHTML = S.online ? 'Онлайн-сервер на связи: комнаты до 4 человек, общий таймер и проверка ходов на сервере.' : '<b>В этой версии — игра с ИИ.</b> Комнаты для игры с друзьями открываются на игровом сервере.';
  const rec = store.get('rec', null);
  if (rec && rec.games) $('#netNote').insertAdjacentHTML('beforeend', `<br>Ваш рекорд: ${fmt(rec.best)} очков · побед ${rec.wins} из ${rec.games}.`);
}
function renderSetup() {
  const used = new Set();
  $('#facs').innerHTML = D.FACTIONS.map(f => `<button class="fac" style="--c:${f.color}" data-fac="${f.id}" aria-pressed="${S.fac === f.id}">${emb(f.id, '')}<b>${esc(f.name)}</b><em>${esc(f.perk)}</em><small>${esc(f.perkText)}</small><span class="home">База: ${esc(P(f.home).name)} · ${esc(f.lore)}</span></button>`).join('');
  seg('#segOpp', [[1, '1'], [2, '2'], [3, '3']], S.solo.opp, v => { S.solo.opp = +v; store.set('solo', S.solo); renderSetup(); });
  seg('#segLevel', Object.entries(D.BOT_LEVELS).map(([k, b]) => [k, b.name]), S.solo.level, v => { S.solo.level = v; store.set('solo', S.solo); renderSetup(); });
  seg('#segRounds', R.roundsOptions.map(n => [n, String(n)]), S.solo.rounds, v => { S.solo.rounds = +v; store.set('solo', S.solo); renderSetup(); });
}
function startSolo(saved) {
  SND.init();
  if (S.local) S.local.stop();
  S.mode = 'solo'; S.finalShown = false; S.recSaved = false; S.mapScrolled = false; S.sel = null; S.numIn = {}; S.prev = null; S.offset = 0;
  if (saved) { S.local = new LocalGame(null, saved); return; }
  const others = shuffle(D.FACTIONS.filter(f => f.id !== S.fac)).slice(0, S.solo.opp);
  const names = shuffle(D.BOT_NAMES);
  const seats = [{ name: S.name || 'Лис', fac: S.fac, bot: false }].concat(others.map((f, i) => ({ name: names[i], fac: f.id, bot: true, level: S.solo.level })));
  store.del('soloSave');
  S.local = new LocalGame({ seats, rounds: S.solo.rounds });
}
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function ensureNet() { if (!S.net) S.net = new Net(); return S.net; }
function saveName() { S.name = ($('#nameIn').value || '').trim().slice(0, 16); store.set('name', S.name); }

/* ---------- правила ---------- */
function rulesHTML() {
  const facRows = D.FACTIONS.map(f => `<tr><td>${esc(f.name)}</td><td>${esc(P(f.home).name)}</td><td><b>${esc(f.perk)}.</b> ${esc(f.perkText)}</td></tr>`).join('');
  const pts = D.POINTS.map(p => `<tr><td>${esc(p.name)}</td><td>${p.npc ? esc(F(p.npc).short) : 'мутанты'}${p.contested ? ' / ' + esc(F(p.contested).short) : ''}</td><td class="n">${p.def}</td><td class="n">${p.danger}</td><td class="n">${p.value}</td><td>${Object.keys(p.prod).map(k => '+' + p.prod[k] + ' ' + D.RES[k].short).join(', ') || '—'}</td></tr>`).join('');
  return `<h2 id="rulesH">Правила</h2>
  <p>Играют от двух до четырёх группировок: люди и ИИ. Побеждает тот, у кого в конце больше очков. Очки — стоимость ваших точек (база ${R.homeValue}) плюс бонусы.</p>
  <h3>Раунд</h3><ul><li><b>Сводка.</b> Все отвечают на замер (ответ числом, ${R.timers.numeric} с). Точнее всех ходит первым и получает +${R.initiativeAmmo} патр., второй — +${R.initiativeFood} паёк.</li><li><b>Ходы.</b> По очереди каждый отряд делает одно основное действие: вылазку по маршруту или привал. Перевязка, артефакт и работа с гарнизоном не тратят ход.</li><li><b>Конец раунда.</b> Доход: база даёт +2 патр. и +1 паёк, остальные точки — свой доход. Гарнизоны ИИ пополняются, на спорных точках бывают стычки.</li><li><b>Выброс</b> после каждого ${R.emissionEvery}-го раунда: отряды вне укрытия отвечают на вопрос. Ошибка — ранение, верно — +${R.emissionBonus}. После выброса в Зоне появляются новые артефакты.</li></ul>
  <h3>Вылазка</h3><p>Отряд идёт по маршруту к соседней точке. Цена — ${R.sortieFood} паёк, по долгому маршруту (пунктир) — ${R.longRouteFood}. В пути может случиться событие: шанс зависит от опасности цели (${R.eventChance.slice(1).map(pct).join(' / ')} для опасности 1/2/3, долгий путь +${pct(R.longRouteEventBonus)}). Своя точка — просто переход, чужая — штурм.</p>
  <h3>Штурм: натиск против обороны</h3><ul><li>Верный ответ на вопрос штурма — +${R.mainHit} натиска. Ранение — −${R.woundPenalty}.</li><li>Оборона = укрепления точки (1–4, база ${R.homeDefense}) + гарнизон (каждые ${R.garrisonStep} патр. дают +1, максимум +${R.garrisonBonusMax}) + защитник ответил верно (+1) + его отряд на месте (+1).</li><li><b>Огневая поддержка.</b> Если натиска не хватает, можно потратить ${R.supportCost} патр. на сложный вопрос (${R.timers.hard} с). Верно — +${R.supportHit} натиск, ошибка — патроны сгорели. Не больше ${R.supportMax} раз за штурм. Сломанное снаряжение удваивает цену.</li><li>Натиск больше обороны — точка ваша, а с ней половина гарнизона и все запасы. Равенство против игрока — замер, против ИИ — точка устояла. После штурма с верным ответом гарнизон теряет ${R.attrition} патр.</li><li>Базу группировки нельзя отнять, но можно разграбить: треть припасов владельца и +${R.sackBonus} очков.</li></ul>
  <h3>Ресурсы и лимиты</h3><table><tr><th>Ресурс</th><th>Старт</th><th>Лимит</th><th>Зачем</th></tr><tr><td>Патроны</td><td class="n">${R.start.ammo}</td><td class="n">${R.caps.ammo}</td><td>огневая поддержка, гарнизоны, отстрел мутантов</td></tr><tr><td>Аптечки</td><td class="n">${R.start.med}</td><td class="n">${R.caps.med}</td><td>перевязка (−1 ранение), защита в событиях</td></tr><tr><td>Провизия</td><td class="n">${R.start.food}</td><td class="n">${R.caps.food}</td><td>вылазки, обходы опасных мест</td></tr></table>
  <p>В гарнизоне точки — до ${R.garrisonCap} патронов. Класть и забирать можно раз за ход, только там, где стоит отряд. Ранений не больше ${R.maxWounds}: с тяжёлым ранением штурмовать нельзя.</p>
  <h3>События</h3><p>Мутанты, аномалии, тайники, артефакты, проводники, поломки, растяжки, патрули, пси-излучение. У каждого события есть варианты: заплатить припасами, ответить на вопрос (обычный ${R.timers.normal} с или сложный ${R.timers.hard} с) или отступить. Цена и последствия видны до выбора.</p>
  <h3>Артефакты</h3><ul>${Object.values(D.ARTS).map(a => `<li><b>${esc(a.name)}</b> (${esc(a.when)}): ${esc(a.text)}</li>`).join('')}</ul><p>Каждый начинает с Пустышкой и Зудой. Остальные — из лабораторий, аномальных полей и событий.</p>
  <h3>Бонусы</h3><ul><li>Удачная оборона: +${R.defendBonus}.</li><li>Три верных ответа с вариантами подряд: +${R.streakBonus}.</li><li>Первый захват ЧАЭС: +${R.heartBonus}.</li></ul>
  <h3>Группировки</h3><table><tr><th>Группировка</th><th>База</th><th>Перк</th></tr>${facRows}</table>
  <h3>Точки</h3><table><tr><th>Точка</th><th>Держит</th><th>Обор.</th><th>Опасн.</th><th>Очки</th><th>Доход</th></tr>${pts}</table>
  <h3>Онлайн</h3><p>Комната до четырёх мест по коду. Таймер общий: срок задаёт сервер. Если игрок пропал из эфира, его место ждёт, а после двух пропущенных решений отрядом командует автопилот, пока игрок не вернётся. Вернуться можно с того же устройства или под тем же позывным.</p>
  <p>Клавиши: 1–4 — варианты ответа, цифры, «−» и Enter — замер, Esc — закрыть окно.</p>
  <div class="close"><button class="btn" data-act="rulesclose">Понятно</button></div>`;
}

/* ---------- всплывающие подсказки ---------- */
let toastT = 0;
function toast(msg, bad, ms) {
  const t = $('#toast'); t.textContent = msg; t.classList.toggle('bad', !!bad); t.classList.remove('hide');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hide'), ms || 3200);
}

/* ---------- события интерфейса ---------- */
document.addEventListener('click', e => {
  const t = e.target.closest('button, .plate, [data-act]');
  if (!t) { if (S.sel && !e.target.closest('#pop')) { S.sel = null; render(); } return; }
  const d = t.dataset;
  if (t.classList.contains('plate')) {
    if (t.closest('#menuBoard')) return;
    SND.init(); S.sel = S.sel === d.id ? null : d.id; render(); return;
  }
  if (d.move) { SND.click(); S.sel = null; act({ type: 'move', to: d.move }); return; }
  if (d.ev) { SND.click(); act({ type: 'event', opt: d.ev }); return; }
  if (d.sup != null && d.sup !== '') { SND.click(); act({ type: 'support', go: d.sup === '1' }); return; }
  if (d.art) { SND.geiger(6, .3); act({ type: 'art', art: d.art, qid: S.game && S.game.q ? S.game.q.id : undefined }); return; }
  if (d.logi) { SND.click(); act({ type: 'logistics', op: d.logi, n: +d.n }); return; }
  if (d.ans != null && d.ans !== '') { SND.click(); act({ type: 'answer', qid: S.game.q.id, choice: +d.ans }); return; }
  if (d.pad) { padPress(d.pad); return; }
  if (d.fac && t.closest('#facs')) { S.fac = d.fac; store.set('fac', S.fac); SND.init(); SND.click(); renderSetup(); return; }
  if (d.rmbot) { send({ t: 'lobby', op: 'removeBot', seat: +d.rmbot }); return; }
  if (d.kick) { send({ t: 'lobby', op: 'kick', seat: +d.kick }); return; }
  switch (d.act) {
    case 'rest': SND.click(); act({ type: 'rest' }); break;
    case 'heal': SND.click(); act({ type: 'heal' }); break;
    case 'popclose': S.sel = null; render(); break;
    case 'qhide': S.qHidden = S.game.q.id; render(); break;
    case 'final': renderFinal(S.game); break;
    case 'finalclose': $('#final').classList.add('hide'); break;
    case 'rulesclose': $('#rules').classList.add('hide'); break;
    case 'menu': toMenu(); break;
    case 'again': $('#final').classList.add('hide'); startSolo(); break;
    case 'leave': send({ t: 'leave' }); toMenu(); break;
    case 'lobbyAgain': $('#final').classList.add('hide'); S.finalShown = false; S.recSaved = false; send({ t: 'lobby', op: 'again' }); break;
  }
});
document.addEventListener('change', e => {
  const s = e.target.closest('[data-fac-seat]');
  if (s) send({ t: 'lobby', op: 'faction', seat: +s.dataset.facSeat, fac: s.value });
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { $('#rules').classList.add('hide'); if (S.sel) { S.sel = null; render(); } return; }
  const v = S.game; if (!v || S.screen !== 'gameScreen') return;
  if (e.target.matches('input, select, textarea')) return;
  const q = v.q;
  if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('plate')) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); return; }
  if (!q || q.revealed || !q.parts.includes(v.you) || q.answers[v.you]) return;
  if (q.kind === 'mc' && /^[1-4]$/.test(e.key)) { const i = +e.key - 1; if (!(q.removed[v.you] || []).includes(i)) { SND.click(); act({ type: 'answer', qid: q.id, choice: i }); } }
  if (q.kind === 'num') {
    if (/^[0-9]$/.test(e.key)) padPress(e.key);
    else if (e.key === 'Backspace') padPress('⌫');
    else if (e.key === '-') padPress('±');
    else if (e.key === 'Enter') { e.preventDefault(); padPress('OK'); }
  }
});
$('#btnSolo').onclick = () => { saveName(); SND.init(); renderSetup(); show('setup'); };
$('#setupBack').onclick = () => show('menu');
$('#setupGo').onclick = () => { startSolo(); };
$('#btnResume').onclick = () => { saveName(); const s = resumeShift(); if (s) startSolo(s); };
$('#btnDrop').onclick = () => { store.del('soloSave'); renderMenu(); };
$('#btnCreate').onclick = () => { saveName(); SND.init(); ensureNet(); S.mode = 'online'; send({ t: 'create', name: S.name || 'Ходок', fac: S.fac }); };
$('#joinForm').onsubmit = e => {
  e.preventDefault(); saveName(); SND.init();
  const code = $('#codeIn').value.trim().toUpperCase();
  if (code.length !== 4) { toast('Код комнаты — четыре буквы', true); return; }
  ensureNet(); S.mode = 'online'; send({ t: 'join', code, name: S.name || 'Ходок', fac: S.fac });
};
$('#nameIn').addEventListener('change', saveName);
$('#lobbyLeave').onclick = () => { send({ t: 'leave' }); toMenu(); };
$('#addBot').onclick = () => send({ t: 'lobby', op: 'addBot' });
$('#lobbyStart').onclick = () => { SND.init(); send({ t: 'lobby', op: 'start' }); };
$('#copyLink').onclick = () => {
  const url = location.origin + location.pathname + '?room=' + S.room.code;
  (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => toast('Ссылка скопирована: ' + url)).catch(() => toast('Ссылка: ' + url, false, 7000));
};
$('#btnRules').onclick = () => { $('#rulesBody').innerHTML = rulesHTML(); $('#rules').classList.remove('hide'); };
$('#rules').onclick = e => { if (e.target.id === 'rules') $('#rules').classList.add('hide'); };
const sndBtn = () => { $('#btnSound').innerHTML = ico(SND.on ? 'i-sound' : 'i-mute'); $('#btnSound').setAttribute('aria-label', SND.on ? 'Выключить звук' : 'Включить звук'); };
$('#btnSound').onclick = () => { SND.on = !SND.on; store.set('sound', SND.on); SND.init(); sndBtn(); };
$('#btnExit').onclick = () => {
  if (Date.now() - S.exitArm > 3000) { S.exitArm = Date.now(); toast(S.mode === 'online' ? 'Нажмите ещё раз, чтобы выйти. Ваш отряд перейдёт на автопилот.' : 'Нажмите ещё раз, чтобы выйти. Партия сохранится.'); return; }
  if (S.mode === 'online') send({ t: 'leave' });
  toMenu();
};
sndBtn();

/* ---------- запуск ---------- */
(async () => {
  try {
    // статичная копия (сайт, один файл) сервера не имеет — не стучимся зря
    if (/^https?:$/.test(location.protocol) && !document.querySelector('meta[name="zone-mode"][content="static"]')) {
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 2500);
      const r = await fetch('healthz', { signal: ctl.signal, cache: 'no-store' }); clearTimeout(tm);
      if (r.ok) { const j = await r.json(); S.online = !!j.zone; }
    }
  } catch (e) { S.online = false; }
  renderMenu();
  const code = new URLSearchParams(location.search).get('room');
  if (code && S.online) {
    $('#codeIn').value = code.toUpperCase().slice(0, 4);
    if (S.name) $('#joinForm').requestSubmit(); else { $('#nameIn').focus(); toast('Введите позывной и нажмите «Войти»'); }
  } else if (S.online && store.get('token', null)) {
    // возможно, игрок был в комнате: сервер вернёт его на место
    ensureNet(); S.mode = 'online';
  }
})();
requestAnimationFrame(timerLoop);
window.__zone = S; // для отладки и автотестов
})();
