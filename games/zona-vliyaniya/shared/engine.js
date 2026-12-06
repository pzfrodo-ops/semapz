/* Зона влияния — движок партии.
   Одно и то же правило для сервера (авторитетная партия онлайн) и браузера (игра с ИИ без сети).
   Состояние — простой JSON: его можно сохранить на диск и восстановить. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./data.js'), require('./questions.js'));
  else root.ZoneEngine = factory(root.ZoneData, root.ZoneQuestions);
})(typeof self !== 'undefined' ? self : this, function (D, QB) {
  'use strict';
  const R = D.RULES;
  const SP = () => R.speed || 1; // множитель пауз для автотестов
  const RES_KEYS = ['ammo', 'med', 'food'];

  /* ---------- случайность (своя, сохраняется в состоянии) ---------- */
  function rnd(st) {
    st.rs = (st.rs + 0x6D2B79F5) >>> 0;
    let t = st.rs;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const rint = (st, n) => Math.floor(rnd(st) * n);
  const rpick = (st, a) => a[rint(st, a.length)];
  function rshuffle(st, a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = rint(st, i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function gauss(st) { let u = 0, v = 0; while (!u) u = rnd(st); while (!v) v = rnd(st); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

  /* ---------- справочные функции ---------- */
  const P = id => D.POINT[id];
  const pl = (st, seat) => st.players[seat];
  const pt = (st, id) => st.points.find(p => p.id === id);
  const routeKey = (a, b) => [a, b].sort().join('|');
  const capOf = (p, k) => (k === 'ammo' && p.fac === 'military') ? 40 : R.caps[k];
  const homeOf = p => D.FAC[p.fac].home;
  const isHomeOf = (st, pointId) => st.players.find(p => homeOf(p) === pointId) || null;
  function supportCost(p) { return (p.fac === 'freedom' ? 3 : R.supportCost) * (p.gear === 'broken' ? 2 : 1); }
  function addRes(p, k, n) { const before = p.res[k]; p.res[k] = Math.max(0, Math.min(capOf(p, k), p.res[k] + n)); return p.res[k] - before; }
  function fmtRes(obj) { return RES_KEYS.filter(k => obj[k]).map(k => (obj[k] > 0 ? '+' : '−') + Math.abs(obj[k]) + ' ' + D.RES[k].short).join(', '); }
  function scoreOf(st, seat) {
    let s = pl(st, seat).bonus;
    for (const p of st.points) if (p.owner === seat) s += isHomeOf(st, p.id) && homeOf(pl(st, seat)) === p.id ? R.homeValue : P(p.id).value;
    return s;
  }
  function ownerName(st, p) {
    if (p.owner != null) return pl(st, p.owner).name;
    if (p.npc) return D.FAC[p.npc].name;
    return 'Ничья — мутанты';
  }

  function log(st, text, seat, kind) {
    st.log.push({ id: ++st.logId, r: st.round, text, seat: seat == null ? null : seat, kind: kind || 'info' });
    if (st.log.length > 140) st.log.splice(0, st.log.length - 140);
  }

  /* ---------- создание партии ---------- */
  function create(opts) {
    const now = opts.now || Date.now();
    const st = {
      ver: 1, rs: (opts.seed >>> 0) || 0x9e3779b9, rounds: opts.rounds || R.roundsDefault, round: 0,
      phase: 'start', stage: '', waitUntil: now + 1500 * SP(), deadline: 0,
      players: [], points: [], closed: {}, order: [], turnIdx: 0, turn: null, flags: {},
      q: null, ev: null, as: null, sortie: null, init: null, emi: null, last: null,
      log: [], logId: 0, qid: 0, decks: { mc: { 1: [], 2: [], 3: [] }, num: [] }, botAt: {}, result: null
    };
    opts.seats.forEach((s, i) => {
      st.players.push({
        id: i, name: s.name, fac: s.fac, bot: !!s.bot, level: s.level || 'mid', online: true, auto: false, missed: 0,
        pos: D.FAC[s.fac].home, res: { ...R.start }, wounds: 0, gear: 'ok', boosts: [],
        arts: { empty: 1, itch: 1, bracelet: 0, spray: 0 }, bonus: 0, streak: 0,
        stats: { q: 0, ok: 0, caps: 0, defs: 0, sacks: 0, supports: 0, supportsOk: 0, events: 0, lost: 0 }
      });
    });
    const homes = Object.fromEntries(st.players.map(p => [homeOf(p), p.id]));
    for (const p of D.POINTS) {
      const g0 = p.npc ? [0, 4, 8, 10, 12][p.def] : 0;
      const o = { id: p.id, owner: null, npc: p.npc, contested: p.contested || null, garrison: g0, gmax: g0, stock: { ammo: 0, med: 0, food: 0, art: 0, ...p.stock }, fresh: !!(p.lab || p.heart) };
      if (homes[p.id] != null) { o.owner = homes[p.id]; o.npc = null; o.garrison = R.homeGarrison; o.gmax = 0; o.stock = { ammo: 0, med: 0, food: 0, art: 0 }; o.fresh = false; }
      st.points.push(o);
    }
    log(st, 'Связь установлена. Группировки заняли свои базы.', null, 'sys');
    return st;
  }

  /* ---------- вопросы ---------- */
  function drawMC(st, diff, cats) {
    const deck = st.decks.mc[diff];
    if (!deck.length) st.decks.mc[diff] = rshuffle(st, QB.MC.map((q, i) => q[6] === diff ? i : -1).filter(i => i >= 0));
    const d = st.decks.mc[diff];
    let idx = -1;
    if (cats && cats.length && rnd(st) < 0.7) { const i = d.findIndex(k => cats.includes(QB.MC[k][0])); if (i >= 0) idx = d.splice(i, 1)[0]; }
    if (idx < 0) idx = d.pop();
    const q = QB.MC[idx], opts = rshuffle(st, q.slice(2, 6));
    return { kind: 'mc', diff, cat: q[0], text: q[1], opts, correct: opts.indexOf(q[2]) };
  }
  function drawNum(st) {
    if (!st.decks.num.length) st.decks.num = rshuffle(st, QB.NUM.map((_, i) => i));
    const q = QB.NUM[st.decks.num.pop()];
    return { kind: 'num', diff: 2, cat: 'Замер', text: q[0], ans: q[1], unit: q[2], type: q[3] };
  }
  function ask(st, now, base, parts, purpose, label) {
    const timer = base.kind === 'num' ? R.timers.numeric : (base.diff >= 3 ? R.timers.hard : R.timers.normal);
    st.q = { ...base, id: ++st.qid, parts: parts.slice(), answers: {}, purpose, label: label || '', startedAt: now,
      deadline: now + timer * 1000, timer, revealed: false, removed: {}, band: {}, res: null };
  }
  function answerQ(st, seat, a, now) {
    const q = st.q;
    if (!q || q.revealed) return 'Вопрос уже закрыт';
    if (a.qid !== q.id) return 'Это уже другой вопрос';
    if (!q.parts.includes(seat)) return 'Вы не отвечаете на этот вопрос';
    if (q.answers[seat]) return 'Ответ уже принят';
    const t = Math.max(0, now - q.startedAt);
    if (q.kind === 'mc') {
      const c = a.choice | 0;
      if (c < 0 || c > 3) return 'Нет такого варианта';
      if ((q.removed[seat] || []).includes(c)) return 'Этот вариант убран';
      q.answers[seat] = { choice: c, t };
    } else {
      const v = Number(a.value);
      if (!Number.isFinite(v) || Math.abs(v) > 1e9) return 'Нужно число';
      q.answers[seat] = { value: Math.round(v), t };
    }
    return null;
  }
  function revealQ(st, now) {
    const q = st.q; q.revealed = true; q.revealedAt = now;
    const res = {};
    for (const s of q.parts) {
      const a = q.answers[s], p = pl(st, s);
      if (q.kind === 'mc') {
        const correct = !!a && a.choice === q.correct;
        res[s] = { choice: a ? a.choice : -1, correct, t: a ? a.t : q.timer * 1000 + 1 };
        p.stats.q++;
        if (correct) {
          p.stats.ok++; p.streak++;
          if (p.streak >= 3) { p.streak = 0; p.bonus += R.streakBonus; log(st, `${p.name}: чутьё — три верных ответа подряд, +${R.streakBonus}`, s, 'good'); }
        } else p.streak = 0;
      } else {
        const dist = a ? Math.abs(a.value - q.ans) * (p.fac === 'scientists' ? 0.8 : 1) : null;
        res[s] = { value: a ? a.value : null, dist, t: a ? a.t : q.timer * 1000 + 1 };
      }
    }
    q.res = res;
    if (q.kind === 'num') {
      q.rank = q.parts.slice().sort((x, y) => {
        const a = res[x].dist, b = res[y].dist;
        if (a == null && b == null) return res[x].t - res[y].t;
        if (a == null) return 1; if (b == null) return -1;
        return (a - b) || (res[x].t - res[y].t);
      });
    }
  }

  /* ---------- оборона и натиск (видны игрокам на панели штурма) ---------- */
  function defense(st, pointId, attSeat, as) {
    const p = pt(st, pointId), base = P(pointId), parts = [];
    const home = p.owner != null && homeOf(pl(st, p.owner)) === pointId;
    parts.push({ k: 'base', label: home ? 'Укрепления базы' : 'Укрепления точки', v: home ? R.homeDefense : base.def });
    const owner = p.owner != null ? pl(st, p.owner) : null;
    const step = owner && owner.fac === 'military' ? 4 : R.garrisonStep;
    const gb = Math.min(R.garrisonBonusMax, Math.floor(p.garrison / step));
    if (gb) parts.push({ k: 'garrison', label: `Гарнизон: ${p.garrison} патр.`, v: gb });
    if (owner && owner.fac === 'duty' && p.garrison >= 5) parts.push({ k: 'duty', label: 'Дисциплина «Долга»', v: 1 });
    if (owner && owner.pos === pointId && owner.id !== attSeat) parts.push({ k: 'present', label: `Отряд ${owner.name} на месте`, v: 1 });
    const att = attSeat != null ? pl(st, attSeat) : null;
    if (att && !owner && p.npc === att.fac) parts.push({ k: 'allied', label: 'Свои пропускают', v: -1 });
    if (as) {
      if (as.activity) parts.push({ k: 'activity', label: 'Аномальная активность', v: as.activity });
      if (as.intel) parts.push({ k: 'intel', label: 'Разведданные', v: -1 });
      if (as.defAnswer) parts.push({ k: 'answer', label: 'Защитник ответил верно', v: 1 });
    }
    const total = Math.max(0, parts.reduce((a, x) => a + x.v, 0));
    return { total, parts };
  }
  function natisk(st, as) {
    const parts = [];
    if (as.main != null) parts.push({ k: 'main', label: as.main ? 'Верный ответ' : 'Ответ мимо', v: as.main });
    if (as.support) parts.push({ k: 'support', label: `Огневая поддержка ×${as.support}`, v: as.support * R.supportHit });
    if (as.spray) parts.push({ k: 'spray', label: 'Чёрные брызги', v: 1 });
    if (as.adrenaline) parts.push({ k: 'adrenaline', label: 'Кураж', v: 1 });
    if (as.lab) parts.push({ k: 'lab', label: 'Методика учёных', v: 1 });
    if (as.wound) parts.push({ k: 'wound', label: 'Ранение', v: -R.woundPenalty });
    return { total: Math.max(0, parts.reduce((a, x) => a + x.v, 0)), parts };
  }

  /* ---------- куда можно пойти ---------- */
  function moves(st, seat) {
    const p = pl(st, seat), out = [];
    for (const r of D.ADJ[p.pos]) {
      const target = pt(st, r.to), own = target.owner === seat;
      const key = routeKey(p.pos, r.to);
      const guide = p.boosts.includes('guide');
      const cost = guide ? 0 : (r.long && p.fac !== 'loners' ? R.longRouteFood : R.sortieFood);
      const fromCp = P(p.pos).kind === 'checkpoint' && pt(st, p.pos).owner === seat;
      let chance = guide || fromCp ? 0 : R.eventChance[P(r.to).danger] + (r.long ? R.longRouteEventBonus : 0) - (p.fac === 'loners' ? 0.1 : 0);
      chance = Math.max(0, Math.min(0.9, chance));
      let block = '';
      if (st.closed[key]) block = `Маршрут перекрыт ещё ${st.closed[key]} р.`;
      else if (p.res.food < cost) block = 'Не хватает провизии';
      else if (!own && p.wounds >= R.maxWounds) block = 'Тяжёлое ранение: штурм невозможен';
      out.push({ to: r.to, long: r.long, own, cost, chance, block, isHome: !!isHomeOf(st, r.to) && !own });
    }
    return out;
  }

  /* ---------- ход ---------- */
  function startRound(st, now) {
    st.round++;
    st.phase = 'initiative'; st.stage = 'q'; st.init = null; st.last = null;
    ask(st, now, drawNum(st), st.players.map(p => p.id), 'initiative', 'Сводка раунда');
    log(st, `Раунд ${st.round} из ${st.rounds}. Сводка: кто точнее, тот ходит первым.`, null, 'sys');
  }
  function afterInitiative(st, now) {
    const q = st.q, rank = q.rank.slice();
    st.order = rank; st.init = { rank };
    const a = pl(st, rank[0]); const ga = addRes(a, 'ammo', R.initiativeAmmo);
    log(st, `${a.name} точнее всех в сводке: ходит первым${ga ? `, +${ga} патр.` : ''}`, a.id, 'good');
    if (rank[1] != null) { const b = pl(st, rank[1]); const gf = addRes(b, 'food', R.initiativeFood); if (gf) log(st, `${b.name} второй: +${gf} пров.`, b.id); }
    st.stage = 'reveal'; st.waitUntil = now + R.pauses.reveal * SP();
  }
  function startTurn(st, now) {
    if (st.turnIdx >= st.order.length) return roundEnd(st, now);
    st.turn = st.order[st.turnIdx];
    st.phase = 'turn'; st.stage = 'choose'; st.flags = { logi: false, trade: false };
    st.q = null; st.ev = null; st.as = null; st.sortie = null;
    st.deadline = now + R.timers.decision * 1000;
  }
  function endTurn(st, now, pause) {
    st.phase = 'turn'; st.stage = 'done'; st.waitUntil = now + (pause || 1200) * SP();
    st.q = null; st.deadline = 0;
  }
  function nextTurn(st, now) { st.turnIdx++; st.ev = null; st.as = null; st.sortie = null; startTurn(st, now); }

  function doRest(st, now, auto) {
    const p = pl(st, st.turn), here = pt(st, p.pos);
    const f = addRes(p, 'food', R.restFood);
    let healed = false;
    if (p.wounds > 0 && (P(p.pos).kind === 'camp' || (here.owner === p.id && (P(p.pos).shelter || p.fac === 'scientists')))) { p.wounds--; healed = true; }
    const fixed = p.gear === 'broken'; p.gear = 'ok';
    log(st, `${p.name}${auto ? ' не успел решить и' : ''} устраивает привал: ${f ? `+${f} пров.` : 'провизия полна'}${healed ? ', ранение залечено' : ''}${fixed ? ', снаряжение починено' : ''}`, p.id);
    st.last = { kind: 'rest', seat: p.id };
    endTurn(st, now);
  }

  function startSortie(st, now, to) {
    const p = pl(st, st.turn), mv = moves(st, p.id).find(m => m.to === to);
    p.res.food -= mv.cost; st.deadline = 0;
    const usedGuide = p.boosts.includes('guide');
    if (usedGuide) p.boosts = p.boosts.filter(b => b !== 'guide');
    st.sortie = { seat: p.id, from: p.pos, to, long: mv.long, activity: 0 };
    log(st, `${p.name} выходит: ${P(p.pos).name} → ${P(to).name}${mv.cost ? ` (−${mv.cost} пров.)` : ' с проводником'}`, p.id);
    if (!usedGuide && rnd(st) < mv.chance) {
      const ev = rollEvent(st, to, p);
      if (ev) return startEvent(st, now, ev);
    }
    arrive(st, now);
  }
  function rollEvent(st, to, p) {
    const point = pt(st, to), base = P(to);
    const list = D.EVENTS.filter(e => {
      const w = e.where;
      if (w.ids && !w.ids.includes(to)) return false;
      if (w.minDanger && base.danger < w.minDanger) return false;
      if (w.outdoor && base.shelter) return false;
      if (w.npcHeld && !(point.owner == null && point.npc)) return false;
      if (e.id === 'skirmish' && point.owner === p.id) return false;
      if ((e.id === 'activity' || e.id === 'skirmish') && point.owner === p.id) return false;
      return true;
    });
    if (!list.length) return null;
    let sum = list.reduce((a, e) => a + e.w, 0), r = rnd(st) * sum;
    for (const e of list) { r -= e.w; if (r <= 0) return e; }
    return list[list.length - 1];
  }
  function startEvent(st, now, e) {
    const p = pl(st, st.turn), loc = P(st.sortie.to).name;
    if (e.kind === 'psi' && p.fac === 'monolith') {
      log(st, `${p.name}: «${e.title}» — «Монолит» не чувствует пси-поля`, p.id);
      return arrive(st, now);
    }
    st.phase = 'event'; st.stage = 'choose';
    st.ev = { id: e.id, kind: e.kind, title: e.title, text: rpick(st, e.text).replace(/\{loc\}/g, loc), loc: st.sortie.to,
      opts: e.opts.map(o => ({ id: o.id, label: o.label, hint: o.hint, cost: o.cost || null, q: o.q || 0, retreat: !!o.retreat })),
      def: e.def, choice: null, outcome: null, ok: null };
    st.deadline = now + R.timers.decision * 1000;
    p.stats.events++;
    log(st, `${p.name}: «${e.title}» на пути к «${loc}»`, p.id, 'event');
  }
  function affordable(p, cost) { return !cost || RES_KEYS.every(k => !cost[k] || p.res[k] >= cost[k]); }
  function chooseEvent(st, now, optId) {
    const p = pl(st, st.turn), e = D.EVENTS.find(x => x.id === st.ev.id), o = e.opts.find(x => x.id === optId);
    if (!o) return 'Нет такого варианта';
    if (!affordable(p, o.cost)) return 'Не хватает припасов';
    if (o.cost) for (const k of RES_KEYS) if (o.cost[k]) p.res[k] -= o.cost[k];
    st.ev.choice = o.id; st.deadline = 0;
    if (o.q) {
      const cats = e.kind === 'mutant' ? ['Мутанты', 'Природа', 'Выживание'] : e.kind === 'anomaly' || e.kind === 'loot' ? ['Аномалии и артефакты', 'Физика Зоны'] : e.kind === 'psi' ? ['Человек', 'Наука', 'Физика Зоны'] : ['Выживание', 'Техника'];
      ask(st, now, drawMC(st, o.q, cats), [p.id], 'event', e.title);
      st.stage = 'q';
    } else {
      applyEvent(st, o, true, now);
      st.stage = 'result'; st.waitUntil = now + R.pauses.event * SP();
    }
    return null;
  }
  function applyEffects(st, p, effs) {
    const notes = [];
    for (const [k, a, b] of effs || []) {
      if (k === 'res') { const d = addRes(p, a, b); if (d) notes.push(fmtRes({ [a]: d })); }
      else if (k === 'wound') notes.push(wound(st, p, a));
      else if (k === 'gear') { p.gear = a; notes.push(a === 'broken' ? 'снаряжение сломано' : 'снаряжение исправно'); }
      else if (k === 'boost') { if (!p.boosts.includes(a)) p.boosts.push(a); notes.push(D.BOOSTS[a].name); }
      else if (k === 'art') { const id = rpick(st, Object.keys(D.ARTS)); p.arts[id]++; notes.push('артефакт «' + D.ARTS[id].name + '»'); }
      else if (k === 'close') { st.closed[routeKey(st.sortie.from, st.sortie.to)] = a; notes.push('маршрут перекрыт'); }
      else if (k === 'mod') { st.sortie.activity += b; notes.push('+1 к обороне цели'); }
      else if (k === 'garrison') { const g = pt(st, st.sortie.to); g.garrison = Math.max(0, g.garrison + a); notes.push(`гарнизон цели ${a}`); }
      else if (k === 'score') { p.bonus += a; notes.push(`+${a} очков`); }
    }
    return notes.filter(Boolean);
  }
  function wound(st, p, n) {
    let note = '';
    for (let i = 0; i < n; i++) {
      if (p.wounds < R.maxWounds) { p.wounds++; note = p.wounds >= R.maxWounds ? 'тяжёлое ранение' : 'ранение'; }
      else if (p.res.med > 0) { p.res.med--; note = 'тяжёлое состояние: −1 апт.'; }
      else { const f = -addRes(p, 'food', -2); note = `тяжёлое состояние: −${f} пров.`; }
    }
    return note;
  }
  function applyEvent(st, o, success, now) {
    const p = pl(st, st.turn);
    const effs = (o.eff || []).concat(success ? (o.okEff || []) : (o.failEff || []));
    const notes = applyEffects(st, p, effs);
    st.ev.ok = success; st.ev.outcome = (success ? o.ok : o.fail) + (notes.length ? ` (${notes.join(', ')})` : '');
    st.ev.retreat = !!o.retreat;
    log(st, `${p.name}: ${st.ev.outcome}`, p.id, success ? 'event' : 'bad');
  }
  function afterEvent(st, now) {
    st.q = null;
    if (st.ev.retreat) { st.last = { kind: 'retreat', seat: st.turn }; return endTurn(st, now, 600); }
    arrive(st, now);
  }
  function arrive(st, now) {
    const p = pl(st, st.turn), to = st.sortie.to, target = pt(st, to);
    if (target.owner === p.id) {
      p.pos = to; log(st, `${p.name}: отряд на своей точке «${P(to).name}»`, p.id);
      st.last = { kind: 'move', seat: p.id, to };
      return endTurn(st, now);
    }
    startAssault(st, now);
  }

  /* ---------- штурм ---------- */
  function startAssault(st, now) {
    const p = pl(st, st.turn), to = st.sortie.to, target = pt(st, to);
    const as = { seat: p.id, point: to, from: st.sortie.from, def: target.owner, npc: target.owner == null ? target.npc : null,
      home: target.owner != null && homeOf(pl(st, target.owner)) === to,
      main: null, support: 0, supUsed: 0, spray: 0, adrenaline: 0, wound: p.wounds > 0 ? 1 : 0, intel: 0, activity: st.sortie.activity, defAnswer: 0,
      outcome: null, text: '', stage: 'main' };
    if (p.fac === 'scientists' && P(to).lab) as.lab = 1;
    if (p.boosts.includes('adrenaline')) { as.adrenaline = 1; p.boosts = p.boosts.filter(b => b !== 'adrenaline'); }
    if (p.boosts.includes('intel')) { as.intel = 1; p.boosts = p.boosts.filter(b => b !== 'intel'); }
    st.as = as; st.phase = 'assault'; st.stage = 'main';
    const diff = P(to).def >= 3 || P(to).lab ? 2 : (rnd(st) < 0.5 ? 1 : 2);
    const parts = [p.id]; if (as.def != null) parts.push(as.def);
    ask(st, now, drawMC(st, diff, P(to).cats), parts, 'main', 'Штурм');
    const who = as.def != null ? pl(st, as.def).name : (as.npc ? D.FAC[as.npc].name : 'мутанты');
    log(st, `${p.name} штурмует «${P(to).name}» (${who})${as.home ? ' — это база!' : ''}`, p.id, 'attack');
  }
  function totals(st) { const as = st.as; return { nat: natisk(st, as), def: defense(st, as.point, as.seat, as) }; }
  function canSupport(st) { const as = st.as, p = pl(st, as.seat); return as.supUsed < R.supportMax && p.res.ammo >= supportCost(p); }
  function afterMain(st, now) {
    const q = st.q, as = st.as;
    as.main = q.res[as.seat].correct ? R.mainHit : 0;
    if (as.def != null) as.defAnswer = q.res[as.def].correct ? 1 : 0;
    as.supUsed = 0;
    st.stage = 'main_res'; st.waitUntil = now + R.pauses.reveal * SP();
  }
  function decideAfter(st, now) {
    st.q = null;
    const { nat, def } = totals(st);
    if (nat.total > def.total) return finishAssault(st, now, 'capture');
    if (canSupport(st)) { st.stage = 'support'; st.deadline = now + R.timers.support * 1000; return; }
    resolveEnd(st, now);
  }
  function resolveEnd(st, now) {
    st.q = null;
    const { nat, def } = totals(st), as = st.as;
    if (nat.total > def.total) return finishAssault(st, now, 'capture');
    if (nat.total === def.total && as.def != null && nat.total > 0) {
      ask(st, now, drawNum(st), [as.seat, as.def], 'tiebreak', 'Замер: ничья');
      st.stage = 'tb';
      log(st, 'Силы равны — решает замер', null, 'sys');
      return;
    }
    finishAssault(st, now, 'hold');
  }
  function finishAssault(st, now, outcome) {
    const as = st.as, p = pl(st, as.seat), target = pt(st, as.point), base = P(as.point);
    st.q = null; as.outcome = outcome;
    const defender = as.def != null ? pl(st, as.def) : null;
    if (outcome === 'capture') {
      if (as.home) {
        const loot = {};
        for (const k of RES_KEYS) { const take = Math.floor(defender.res[k] / 3); defender.res[k] -= take; loot[k] = addRes(p, k, take); }
        target.garrison = 0; p.bonus += R.sackBonus; p.stats.sacks++; defender.stats.lost++;
        as.text = `База ${defender.name} разграблена: ${fmtRes(loot) || 'добычи нет'}, +${R.sackBonus} очков. Отряд вернулся на «${P(as.from).name}».`;
      } else {
        const loot = {};
        const g = p.fac === 'bandits' ? target.garrison : Math.floor(target.garrison / 2);
        loot.ammo = addRes(p, 'ammo', g);
        for (const k of RES_KEYS) { const got = addRes(p, k, target.stock[k] || 0); loot[k] = (loot[k] || 0) + got; }
        const extras = [];
        if (target.stock.art) { for (let i = 0; i < target.stock.art; i++) { const id = rpick(st, Object.keys(D.ARTS)); p.arts[id]++; extras.push('«' + D.ARTS[id].name + '»'); } }
        if (target.fresh) { const id = rpick(st, Object.keys(D.ARTS)); p.arts[id]++; extras.push('«' + D.ARTS[id].name + '» из лаборатории'); target.fresh = false; }
        if (base.heart && !st.heartTaken) { st.heartTaken = true; p.bonus += R.heartBonus; extras.push(`+${R.heartBonus} за первый захват ЧАЭС`); }
        if (p.fac === 'mercs') { const g = addRes(p, 'ammo', R.mercAmmo); if (g) extras.push(`+${g} патр. по контракту`); }
        if (defender) defender.stats.lost++;
        target.owner = p.id; target.npc = null; target.garrison = 0; target.gmax = 0; target.stock = { ammo: 0, med: 0, food: 0, art: 0 };
        p.pos = as.point;
        as.text = `«${base.name}» взята. Трофеи: ${[fmtRes(loot), ...extras].filter(Boolean).join(', ') || 'пусто'}.`;
      }
      p.stats.caps++;
      log(st, `${p.name}: ${as.text}`, p.id, 'good');
    } else {
      if (as.main) target.garrison = Math.max(0, target.garrison - R.attrition);
      if (defender) { defender.bonus += R.defendBonus; defender.stats.defs++; }
      as.text = `«${base.name}» устояла.${as.main ? ` Гарнизон потратил ${R.attrition} патр.` : ''}${defender ? ` ${defender.name}: +${R.defendBonus} за оборону.` : ''} Отряд отошёл на «${P(as.from).name}».`;
      log(st, `${p.name}: ${as.text}`, p.id, 'bad');
    }
    st.last = { kind: 'assault', seat: p.id, to: as.point, outcome };
    st.stage = 'result'; st.waitUntil = now + R.pauses.result * SP();
  }

  /* ---------- конец раунда, выброс ---------- */
  function roundEnd(st, now) {
    st.turn = null; st.q = null;
    for (const p of st.players) {
      const inc = { ammo: 0, med: 0, food: 0 };
      inc.ammo += addRes(p, 'ammo', 2); inc.food += addRes(p, 'food', 1);
      if (p.fac === 'scientists') inc.med += addRes(p, 'med', 1);
      for (const o of st.points) if (o.owner === p.id && o.id !== homeOf(p)) for (const k in P(o.id).prod) inc[k] += addRes(p, k, P(o.id).prod[k]);
      const t = fmtRes(inc); if (t) log(st, `${p.name}: доход с земель ${t}`, p.id);
    }
    for (const o of st.points) {
      if (o.owner != null) continue;
      if (o.npc) o.garrison = Math.min(o.gmax, o.garrison + R.npcRegen);
      for (const k in P(o.id).prod) o.stock[k] = Math.min(R.stockCap, (o.stock[k] || 0) + P(o.id).prod[k]);
      if (o.npc && o.contested && rnd(st) < R.contestedFlip) {
        const was = o.npc; o.npc = o.contested; o.contested = was; o.garrison = Math.min(o.gmax, 5);
        log(st, `Стычка: на точке «${P(o.id).name}» ${D.FAC[o.npc].name} выбили ${D.FAC[was].name}`, null, 'sys');
      }
    }
    for (const k in st.closed) { st.closed[k]--; if (st.closed[k] <= 0) delete st.closed[k]; }
    if (st.round % R.emissionEvery === 0) {
      st.phase = 'emission'; st.stage = 'warn'; st.waitUntil = now + R.pauses.warn * SP(); st.emi = null;
      log(st, 'Сирена! Приближается выброс. Кто не в укрытии — отвечает.', null, 'bad');
      return;
    }
    nextRound(st, now);
  }
  function startEmissionQ(st, now) {
    const exposed = st.players.filter(p => !P(p.pos).shelter).map(p => p.id);
    st.emi = { exposed, safe: st.players.filter(p => P(p.pos).shelter).map(p => p.id) };
    if (!exposed.length) { log(st, 'Все отряды в укрытиях. Выброс прошёл стороной.', null, 'good'); return afterEmission(st, now); }
    ask(st, now, drawMC(st, 2, ['Физика Зоны', 'Зона', 'Выживание']), exposed, 'emission', 'Выброс');
    st.stage = 'q';
  }
  function afterEmission(st, now) {
    if (st.q) {
      for (const s of st.q.parts) {
        const p = pl(st, s), ok = st.q.res[s].correct;
        if (ok) { const b = p.fac === 'monolith' ? 150 : R.emissionBonus; p.bonus += b; log(st, `${p.name} нашёл укрытие: +${b}`, s, 'good'); }
        else if (p.fac === 'monolith') log(st, `${p.name}: «Монолит» не боится выброса`, s);
        else log(st, `${p.name}: ${wound(st, p, 1)} от выброса`, s, 'bad');
      }
    }
    const fields = st.points.filter(o => P(o.id).kind === 'anomaly' && !o.stock.art);
    const cand = fields.concat(rshuffle(st, st.points.filter(o => o.owner == null && !o.stock.art && !fields.includes(o))).slice(0, 2));
    cand.forEach(o => o.stock.art = 1);
    if (cand.length) log(st, `После выброса новые аномальные поля: ${cand.map(o => P(o.id).name).join(', ')}`, null, 'sys');
    st.stage = 'res'; st.waitUntil = now + (st.q ? R.pauses.reveal : 2500) * SP();
  }
  function nextRound(st, now) {
    st.q = null; st.emi = null;
    if (st.round >= st.rounds) return finish(st, now);
    st.turnIdx = 0;
    startRound(st, now);
  }
  function finish(st, now) {
    st.phase = 'finished'; st.stage = ''; st.q = null; st.turn = null; st.deadline = 0;
    const rank = st.players.map(p => p.id).sort((a, b) => scoreOf(st, b) - scoreOf(st, a));
    st.result = { rank, scores: rank.map(s => scoreOf(st, s)) };
    log(st, `Партия окончена. Зону держит ${pl(st, rank[0]).name}.`, rank[0], 'good');
  }

  /* ---------- действия игрока ---------- */
  function act(st, seat, a, now) {
    if (!a || typeof a.type !== 'string') return { ok: false, err: 'Неизвестное действие' };
    const p = pl(st, seat);
    if (!p) return { ok: false, err: 'Нет такого места' };
    if (st.phase === 'finished') return { ok: false, err: 'Партия окончена' };
    let err = null;
    switch (a.type) {
      case 'answer': err = answerQ(st, seat, a, now); break;
      case 'art': err = useArt(st, seat, a, now); break;
      case 'heal':
        if (!isMyChoice(st, seat)) err = 'Сейчас не ваш ход';
        else if (p.wounds < 1) err = 'Ранений нет';
        else if (p.res.med < 1) err = 'Нет аптечек';
        else { p.res.med--; p.wounds--; log(st, `${p.name} перевязывает раны (−1 апт.)`, seat); }
        break;
      case 'logistics': err = logistics(st, seat, a); break;
      case 'trade': err = trade(st, seat, a); break;
      case 'rest': if (!isMyChoice(st, seat)) err = 'Сейчас не ваш ход'; else { p.missed = 0; doRest(st, now, false); } break;
      case 'move': {
        if (!isMyChoice(st, seat)) { err = 'Сейчас не ваш ход'; break; }
        const m = moves(st, seat).find(x => x.to === a.to);
        if (!m) err = 'Туда нет маршрута';
        else if (m.block) err = m.block;
        else { p.missed = 0; startSortie(st, now, a.to); }
        break;
      }
      case 'event':
        if (st.phase !== 'event' || st.stage !== 'choose' || st.turn !== seat) err = 'Сейчас нечего выбирать';
        else { err = chooseEvent(st, now, a.opt); if (!err) p.missed = 0; }
        break;
      case 'support':
        if (st.phase !== 'assault' || st.stage !== 'support' || st.as.seat !== seat) err = 'Поддержка сейчас недоступна';
        else if (a.go) {
          if (!canSupport(st)) err = 'Не хватает патронов или лимит исчерпан';
          else {
            const cost = supportCost(p); p.res.ammo -= cost; p.stats.supports++; st.as.supUsed++; st.deadline = 0;
            log(st, `${p.name}: огневая поддержка (−${cost} патр.) — сложный вопрос`, seat, 'attack');
            ask(st, now, drawMC(st, 3, P(st.as.point).cats), [seat], 'support', 'Огневая поддержка');
            st.stage = 'support_q';
          }
        } else { st.deadline = 0; resolveEnd(st, now); }
        break;
      default: err = 'Неизвестное действие';
    }
    if (err) return { ok: false, err };
    st.ver++;
    return { ok: true };
  }
  function isMyChoice(st, seat) { return st.phase === 'turn' && st.stage === 'choose' && st.turn === seat; }
  // Барахолка: 3 единицы одного припаса на 2 другого, раз за ход, ход не тратится.
  function canTrade(st, seat) {
    const p = pl(st, seat);
    return !!p && isMyChoice(st, seat) && P(p.pos).kind === 'market' && !(st.flags && st.flags.trade);
  }
  function trade(st, seat, a) {
    const p = pl(st, seat);
    if (!isMyChoice(st, seat)) return 'Сейчас не ваш ход';
    if (P(p.pos).kind !== 'market') return 'Обмен только на барахолке';
    if (st.flags.trade) return 'На барахолке уже менялись в этот ход';
    if (!RES_KEYS.includes(a.give) || !RES_KEYS.includes(a.get) || a.give === a.get) return 'Неизвестный обмен';
    if (p.res[a.give] < R.tradeGive) return 'Не хватает припасов на обмен';
    if (p.res[a.get] + R.tradeGet > capOf(p, a.get)) return 'Столько не унести';
    p.res[a.give] -= R.tradeGive; p.res[a.get] += R.tradeGet;
    st.flags.trade = true;
    log(st, `${p.name} меняется на барахолке: −${R.tradeGive} ${D.RES[a.give].short} → +${R.tradeGet} ${D.RES[a.get].short}`, seat);
    return null;
  }
  function logistics(st, seat, a) {
    const p = pl(st, seat);
    if (!isMyChoice(st, seat)) return 'Сейчас не ваш ход';
    if (st.flags.logi) return 'Склад уже трогали в этот ход';
    const o = pt(st, p.pos);
    if (o.owner !== seat) return 'Отряд стоит не на своей точке';
    const n = a.n === 10 ? 10 : 5;
    if (a.op === 'put') {
      if (p.res.ammo < n) return 'Не хватает патронов';
      if (o.garrison + n > R.garrisonCap) return `В гарнизоне не больше ${R.garrisonCap} патронов`;
      p.res.ammo -= n; o.garrison += n;
      log(st, `${p.name} оставляет ${n} патр. в гарнизоне «${P(o.id).name}» (теперь ${o.garrison})`, seat);
    } else if (a.op === 'take') {
      if (o.garrison < n) return 'В гарнизоне меньше патронов';
      if (p.res.ammo + n > capOf(p, 'ammo')) return 'Рюкзаки полны';
      p.res.ammo += n; o.garrison -= n;
      log(st, `${p.name} забирает ${n} патр. из гарнизона «${P(o.id).name}»`, seat);
    } else return 'Неизвестная операция';
    st.flags.logi = true;
    return null;
  }
  function useArt(st, seat, a, now) {
    const p = pl(st, seat), k = a.art;
    if (!D.ARTS[k]) return 'Нет такого артефакта';
    if (!p.arts[k]) return 'Артефакта нет в контейнере';
    const q = st.q;
    if (k === 'empty') {
      if (!q || q.revealed || q.kind !== 'mc' || !q.parts.includes(seat) || q.answers[seat]) return 'Пустышка работает только во время вопроса';
      if (q.removed[seat]) return 'Уже использовано';
      q.removed[seat] = rshuffle(st, [0, 1, 2, 3].filter(i => i !== q.correct)).slice(0, 2);
    } else if (k === 'itch') {
      if (!q || q.revealed || q.kind !== 'num' || !q.parts.includes(seat) || q.answers[seat]) return 'Зуда работает только во время замера';
      if (q.band[seat]) return 'Уже использовано';
      const w = q.type === 'y' ? 24 : Math.max(2, Math.round(Math.abs(q.ans) * 0.25));
      const lo = Math.round(q.ans - rnd(st) * w); q.band[seat] = [lo, lo + w];
    } else if (k === 'bracelet') {
      if (!isMyChoice(st, seat)) return 'Браслет применяют в свой ход';
      if (!p.wounds && p.gear === 'ok') return 'Лечить нечего';
      if (p.wounds) p.wounds--; p.gear = 'ok';
    } else if (k === 'spray') {
      if (st.phase !== 'assault' || !st.as || st.as.seat !== seat || st.as.spray || !['support', 'main'].includes(st.stage) || (st.stage === 'main' && (!q || q.revealed))) return 'Чёрные брызги работают во время своего штурма';
      st.as.spray = 1;
    }
    p.arts[k]--;
    log(st, `${p.name} применяет «${D.ARTS[k].name}»`, seat, 'good');
    return null;
  }

  /* ---------- ИИ ---------- */
  function lvl(p) { return D.BOT_LEVELS[p.level] || D.BOT_LEVELS.mid; }
  function botAcc(p, diff) { return Math.max(0.2, Math.min(0.95, lvl(p).acc - 0.12 * (diff - 2))); }
  function botAnswer(st, seat, now) {
    const q = st.q, p = pl(st, seat);
    if (q.kind === 'mc') {
      let correct = rnd(st) < botAcc(p, q.diff);
      if (!correct && p.arts.empty > 0 && rnd(st) < 0.45) { useArt(st, seat, { art: 'empty' }, now); correct = rnd(st) < 0.5; }
      const bad = [0, 1, 2, 3].filter(i => i !== q.correct && !(q.removed[seat] || []).includes(i));
      answerQ(st, seat, { qid: q.id, choice: correct ? q.correct : rpick(st, bad) }, now);
    } else {
      const L = lvl(p);
      let sig = q.type === 'y' ? L.yr : Math.max(1, Math.abs(q.ans) * L.rel);
      if (p.arts.itch > 0 && rnd(st) < (q.purpose === 'tiebreak' ? 0.7 : 0.25)) { useArt(st, seat, { art: 'itch' }, now); sig *= 0.3; }
      let v = Math.round(q.ans + gauss(st) * sig);
      if (q.type === 'y') v = Math.min(v, 2026);
      if (q.ans > 0 && v < 0) v = -v;
      answerQ(st, seat, { qid: q.id, value: v }, now);
    }
  }
  function estimateWin(st, seat, to) {
    const p = pl(st, seat), def = defense(st, to, seat, null).total + (pt(st, to).owner != null ? 0.5 : 0);
    const acc = botAcc(p, 2), accH = botAcc(p, 3);
    const sup = Math.min(R.supportMax, Math.floor(p.res.ammo / supportCost(p)));
    const nat = acc * R.mainHit + sup * accH - (p.wounds ? 1 : 0) + (p.arts.spray ? 1 : 0) + (p.boosts.includes('adrenaline') ? 1 : 0) + (p.boosts.includes('intel') ? 1 : 0) + (p.fac === 'scientists' && P(to).lab ? 1 : 0);
    const margin = nat - def;
    return Math.max(0.03, Math.min(0.92, 0.5 + margin * 0.28));
  }
  function botTurn(st, seat, now) {
    const p = pl(st, seat), here = pt(st, p.pos);
    if (p.wounds && p.res.med && (p.wounds >= 2 || rnd(st) < 0.7)) return act(st, seat, { type: 'heal' }, now);
    if ((p.wounds || p.gear === 'broken') && p.arts.bracelet && !p.res.med) return act(st, seat, { type: 'art', art: 'bracelet' }, now);
    if (canTrade(st, seat)) {
      const need = RES_KEYS.filter(k => p.res[k] + R.tradeGet <= capOf(p, k)).sort((a, b) => p.res[a] / capOf(p, a) - p.res[b] / capOf(p, b))[0];
      const spare = RES_KEYS.filter(k => k !== need && p.res[k] - R.tradeGive >= (k === 'food' ? 3 : k === 'ammo' ? 8 : 1)).sort((a, b) => p.res[b] / capOf(p, b) - p.res[a] / capOf(p, a))[0];
      if (need && spare && p.res[need] / capOf(p, need) < 0.4) return act(st, seat, { type: 'trade', give: spare, get: need }, now);
    }
    if (!st.flags.logi && here.owner === seat && here.garrison <= 5 && p.res.ammo >= 18) return act(st, seat, { type: 'logistics', op: 'put', n: p.res.ammo >= 24 ? 10 : 5 }, now);
    const leader = st.players.reduce((a, b) => scoreOf(st, a.id) >= scoreOf(st, b.id) ? a : b);
    let best = null, bv = 30;
    for (const m of moves(st, seat)) {
      if (m.block) continue;
      const o = pt(st, m.to), b = P(m.to);
      let v;
      if (m.own) {
        // перейти на свою точку имеет смысл, если оттуда есть хорошая цель
        const nb = D.ADJ[m.to].filter(r => pt(st, r.to).owner !== seat).map(r => P(r.to).value * estimateWin(st, seat, r.to));
        v = (nb.length ? Math.max(...nb) * 0.45 : 0) - 40 - m.cost * 10;
      } else {
        const stock = (o.stock.ammo || 0) * 6 + (o.stock.med || 0) * 25 + (o.stock.food || 0) * 8 + (o.stock.art ? 120 : 0) + (o.fresh ? 140 : 0);
        const val = (m.isHome ? R.sackBonus + 80 : b.value) + stock + (o.owner === leader.id && leader.id !== seat ? 90 : 0) + (b.heart && !st.heartTaken ? R.heartBonus : 0);
        v = val * estimateWin(st, seat, m.to) - m.cost * 12 - b.danger * m.chance * 40;
      }
      v += rnd(st) * 30;
      if (v > bv) { bv = v; best = m; }
    }
    if (best && (p.res.food > best.cost || !best.own)) return act(st, seat, { type: 'move', to: best.to }, now);
    return act(st, seat, { type: 'rest' }, now);
  }
  function botEvent(st, seat, now) {
    const p = pl(st, seat), e = D.EVENTS.find(x => x.id === st.ev.id);
    let pick = null;
    if (e.kind === 'loot' && e.opts.every(o => !o.q && !o.retreat)) {
      const need = k => p.res[k] / capOf(p, k);
      pick = e.opts.slice().sort((a, b) => {
        const ka = (a.eff || []).find(x => x[0] === 'res'), kb = (b.eff || []).find(x => x[0] === 'res');
        return (ka ? need(ka[1]) : 1) - (kb ? need(kb[1]) : 1);
      })[0];
    }
    if (!pick) {
      for (const o of e.opts) {
        if (o.retreat) continue;
        if (o.cost && affordable(p, o.cost)) {
          const ok = (!o.cost.ammo || p.res.ammo - o.cost.ammo >= 4) && (!o.cost.food || p.res.food - o.cost.food >= 1);
          if (ok) { pick = o; break; }
        }
      }
    }
    if (!pick) { const qo = e.opts.find(o => o.q && affordable(p, o.cost)); if (qo && botAcc(p, qo.q) >= 0.5 && p.wounds < 2) pick = qo; }
    if (!pick) { const free = e.opts.find(o => !o.cost && !o.q && !o.retreat && !(o.eff || []).some(x => x[0] === 'wound')); if (free) pick = free; }
    if (!pick) pick = e.opts.find(o => o.id === e.def && affordable(p, o.cost)) || e.opts.find(o => affordable(p, o.cost));
    return act(st, seat, { type: 'event', opt: pick.id }, now);
  }
  function botSupport(st, seat, now) {
    const p = pl(st, seat), { nat, def } = totals(st);
    const left = R.supportMax - st.as.supUsed;
    const need = def.total - nat.total + (st.as.def != null ? 0 : 1);
    if (p.arts.spray && !st.as.spray && need >= 1) return act(st, seat, { type: 'art', art: 'spray' }, now);
    const go = need >= 1 && need <= left && p.res.ammo >= supportCost(p) && (p.res.ammo - supportCost(p) >= 2 || need === 1);
    return act(st, seat, { type: 'support', go }, now);
  }
  function isBotish(p) { return p.bot || p.auto; }
  function botDelay(st, kind, p, q) {
    if (kind === 'answer') {
      const base = q.kind === 'num' ? 5000 : 3000 + q.diff * 1500;
      return (base + rnd(st) * (q.kind === 'num' ? 9000 : 7000)) * SP();
    }
    return (1300 + rnd(st) * 2200) * SP();
  }
  function runBots(st, now) {
    let changed = false;
    const due = (key, p, kind, q) => {
      if (st.botAt[key] == null) { st.botAt[key] = now + botDelay(st, kind, p, q); return false; }
      if (now < st.botAt[key]) return false;
      delete st.botAt[key];
      return true;
    };
    if (st.q && !st.q.revealed) {
      for (const s of st.q.parts) {
        const p = pl(st, s);
        if (!isBotish(p) || st.q.answers[s]) continue;
        if (due('q' + st.q.id + ':' + s, p, 'answer', st.q)) { botAnswer(st, s, now); changed = true; }
      }
    }
    if (st.turn != null) {
      const p = pl(st, st.turn), key = st.phase + st.stage + ':' + st.turn + ':' + st.turnIdx + ':' + st.round;
      if (isBotish(p)) {
        if (st.phase === 'turn' && st.stage === 'choose' && due(key + ':' + st.logId, p, 'decide')) { botTurn(st, st.turn, now); changed = true; }
        else if (st.phase === 'event' && st.stage === 'choose' && due(key, p, 'decide')) { botEvent(st, st.turn, now); changed = true; }
        else if (st.phase === 'assault' && st.stage === 'support' && due(key + st.as.supUsed + ':' + st.as.spray, p, 'decide')) { botSupport(st, st.turn, now); changed = true; }
      }
    }
    for (const k in st.botAt) if (st.botAt[k] < now - 600000) delete st.botAt[k];
    return changed;
  }

  /* ---------- такт сервера: таймеры, паузы, боты ---------- */
  function missed(st, seat) {
    const p = pl(st, seat);
    if (p.bot) return;
    p.missed++;
    if (!p.online && p.missed >= 2 && !p.auto) { p.auto = true; log(st, `${p.name} не на связи — отрядом командует автопилот`, seat, 'sys'); }
  }
  function tick(st, now) {
    const v0 = st.ver;
    if (st.phase === 'finished') return false;
    if (runBots(st, now)) st.ver++;
    // вопрос: все ответили или вышло время
    if (st.q && !st.q.revealed) {
      const all = st.q.parts.every(s => st.q.answers[s]);
      if (all || now >= st.q.deadline) {
        if (!all) for (const s of st.q.parts) if (!st.q.answers[s]) missed(st, s);
        revealQ(st, now);
        onReveal(st, now);
        st.ver++;
      }
    }
    // решение не принято вовремя
    if (st.deadline && now >= st.deadline && (!st.q || st.q.revealed)) {
      if (st.phase === 'turn' && st.stage === 'choose') { missed(st, st.turn); doRest(st, now, true); st.ver++; }
      else if (st.phase === 'event' && st.stage === 'choose') { missed(st, st.turn); const p = pl(st, st.turn); const e = D.EVENTS.find(x => x.id === st.ev.id); const o = e.opts.find(x => x.id === e.def && affordable(p, x.cost)) || e.opts.find(x => affordable(p, x.cost)); chooseEvent(st, now, o.id); st.ver++; }
      else if (st.phase === 'assault' && st.stage === 'support') { missed(st, st.turn); resolveEnd(st, now); st.ver++; }
      if (st.stage !== 'choose' && st.stage !== 'support') st.deadline = 0;
    }
    // паузы между шагами
    if (st.waitUntil && now >= st.waitUntil) {
      st.waitUntil = 0; st.ver++;
      if (st.phase === 'start') startRound(st, now);
      else if (st.phase === 'initiative' && st.stage === 'reveal') { st.q = null; st.turnIdx = 0; startTurn(st, now); }
      else if (st.phase === 'turn' && st.stage === 'done') nextTurn(st, now);
      else if (st.phase === 'event' && st.stage === 'result') afterEvent(st, now);
      else if (st.phase === 'assault' && (st.stage === 'main_res' || st.stage === 'support_res')) decideAfter(st, now);
      else if (st.phase === 'assault' && st.stage === 'tb_res') { st.q = null; finishAssault(st, now, st.as.tbWin === st.as.seat ? 'capture' : 'hold'); }
      else if (st.phase === 'assault' && st.stage === 'result') endTurn(st, now, 300);
      else if (st.phase === 'emission' && st.stage === 'warn') startEmissionQ(st, now);
      else if (st.phase === 'emission' && st.stage === 'res') nextRound(st, now);
    }
    return st.ver !== v0;
  }
  function onReveal(st, now) {
    const q = st.q;
    if (q.purpose === 'initiative') return afterInitiative(st, now);
    if (q.purpose === 'event') {
      const e = D.EVENTS.find(x => x.id === st.ev.id), o = e.opts.find(x => x.id === st.ev.choice);
      applyEvent(st, o, q.res[st.turn].correct, now);
      st.stage = 'result'; st.waitUntil = now + R.pauses.reveal * SP(); return;
    }
    if (q.purpose === 'main') return afterMain(st, now);
    if (q.purpose === 'support') {
      const ok = q.res[st.as.seat].correct;
      if (ok) { st.as.support++; pl(st, st.as.seat).stats.supportsOk++; }
      st.stage = 'support_res'; st.waitUntil = now + R.pauses.reveal * SP(); return;
    }
    if (q.purpose === 'tiebreak') {
      const r = q.res, a = st.as.seat, d = st.as.def;
      st.as.tbWin = (r[a].dist == null && r[d].dist == null) ? d : q.rank[0];
      st.stage = 'tb_res'; st.waitUntil = now + R.pauses.reveal * SP(); return;
    }
    if (q.purpose === 'emission') return afterEmission(st, now);
  }

  /* ---------- подключение ---------- */
  function setOnline(st, seat, online) {
    const p = pl(st, seat); if (!p || p.bot) return;
    if (p.online === online) return;
    p.online = online;
    if (online) { if (p.auto) log(st, `${p.name} снова на связи и командует сам`, seat, 'sys'); p.auto = false; p.missed = 0; }
    else log(st, `${p.name} пропал из эфира`, seat, 'sys');
    st.ver++;
  }

  /* ---------- что видит конкретный игрок ---------- */
  function view(st, seat) {
    const v = JSON.parse(JSON.stringify(st));
    delete v.decks; delete v.rs; delete v.botAt;
    if (v.q) {
      if (!v.q.revealed) {
        delete v.q.correct; delete v.q.ans;
        for (const k in v.q.answers) if (+k !== seat) v.q.answers[k] = { hidden: true };
      }
      v.q.removed = st.q.removed[seat] ? { [seat]: st.q.removed[seat] } : {};
      v.q.band = st.q.band[seat] ? { [seat]: st.q.band[seat] } : {};
    }
    v.you = seat;
    return v;
  }

  // Что ждёт ввода прямо сейчас (для подсветки интерфейса и автотестов)
  function pending(st) {
    const out = [];
    if (st.q && !st.q.revealed) for (const s of st.q.parts) if (!st.q.answers[s]) out.push({ seat: s, kind: 'answer' });
    if (st.turn != null && (!st.q || st.q.revealed)) {
      if (st.phase === 'turn' && st.stage === 'choose') out.push({ seat: st.turn, kind: 'turn' });
      if (st.phase === 'event' && st.stage === 'choose') out.push({ seat: st.turn, kind: 'event' });
      if (st.phase === 'assault' && st.stage === 'support') out.push({ seat: st.turn, kind: 'support' });
    }
    return out;
  }

  return { create, act, tick, view, setOnline, pending, scoreOf, defense, natisk, moves, supportCost, canSupport, canTrade, capOf, homeOf, ownerName, routeKey, isHomeOf };
});
