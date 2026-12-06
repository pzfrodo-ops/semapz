/* Зона влияния — звук мест. При выборе точки на карте звучит её атмосфера секунд десять.
   Записи — CC0 с Freesound (список в README), гитара у костра, гул и пси-фон синтезируются здесь. */
(function (root) {
  'use strict';
  const SRC = {
    fire: 'snd/fire.mp3', geiger: 'snd/geiger.mp3', wind: 'snd/wind.mp3', radio: 'snd/radio.mp3',
    crowd: 'snd/crowd.mp3', frogs: 'snd/frogs.mp3', creak: 'snd/creak.mp3', crow: 'snd/crow.mp3'
  };
  // слой: [звук, громкость]. Сначала ищем по точке, потом по типу места.
  const MIX = {
    camp: [['fire', .9], ['guitar', .55]],
    checkpoint: [['radio', .5], ['wind', .35]],
    market: [['crowd', .75], ['radio', .2]],
    depot: [['creak', .6], ['wind', .4]],
    lab: [['geiger', .5], ['hum', .45]],
    anomaly: [['geiger', .8], ['drone', .5], ['wind', .25]],
    heart: [['geiger', .75], ['drone', .7]],
    site: [['wind', .6], ['crow', .3]],
    bar: [['crowd', .8], ['guitar', .28]],
    marsh: [['frogs', .9], ['wind', .2]],
    yantar: [['frogs', .45], ['geiger', .3]],
    cordon: [['crow', .7], ['wind', .3]],
    dump: [['creak', .7], ['crow', .3]],
    wild: [['creak', .55], ['wind', .5]],
    radar: [['hum', .5], ['drone', .4], ['wind', .3]],
    warehouses: [['wind', .45], ['radio', .3]],
    pripyat: [['wind', .75], ['crow', .25]],
    limansk: [['wind', .75], ['creak', .25]],
    deadcity: [['wind', .65], ['crow', .4]]
  };
  const DUR = 10, VOL = .5;
  const cache = {};
  let cur = null;

  function bytes(src) {
    const b64 = src.slice(src.indexOf(',') + 1), bin = atob(b64), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return Promise.resolve(u.buffer);
  }
  function load(ctx, name) {
    if (!cache[name]) {
      const src = SRC[name];
      cache[name] = (src.startsWith('data:') ? bytes(src) : fetch(src).then(r => r.arrayBuffer()))
        .then(b => new Promise((res, rej) => ctx.decodeAudioData(b, res, rej)))
        .catch(() => null);
    }
    return cache[name];
  }

  // гитара Карплуса — Стронга: щипок затухающей струны
  const strings = {};
  function pluck(ctx, freq) {
    const key = Math.round(freq * 10);
    if (strings[key]) return strings[key];
    const sr = ctx.sampleRate, len = Math.floor(sr * 2.2), buf = ctx.createBuffer(1, len, sr), d = buf.getChannelData(0);
    const n = Math.max(2, Math.round(sr / freq)), ring = new Float32Array(n);
    for (let i = 0; i < n; i++) ring[i] = Math.random() * 2 - 1;
    let p = 0;
    for (let i = 0; i < len; i++) {
      const a = ring[p], b = ring[(p + 1) % n];
      d[i] = a;
      ring[p] = (a + b) * .4965;
      p = (p + 1) % n;
    }
    return (strings[key] = buf);
  }
  // свой перебор: ля минор, фа, до, ми — восемь тактов у костра
  const NOTE = { E2: 82.41, F2: 87.31, A2: 110, B2: 123.47, C3: 130.81, E3: 164.81, F3: 174.61, G3: 196, Gs3: 207.65, A3: 220, B3: 246.94, C4: 261.63, E4: 329.63 };
  const CHORDS = [['A2', 'E3', 'A3', 'C4', 'E4', 'C4'], ['F2', 'C3', 'F3', 'A3', 'C4', 'A3'], ['C3', 'G3', 'C4', 'E4', 'C4', 'G3'], ['E2', 'B2', 'E3', 'Gs3', 'B3', 'Gs3']];
  function guitar(ctx, out, t0, vol) {
    const g = ctx.createGain(); g.gain.value = vol * .55;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
    g.connect(lp).connect(out);
    const step = .34, srcs = [];
    let t = t0 + .3;
    for (let bar = 0; bar < 4; bar++) for (let i = 0; i < 6; i++) {
      const name = CHORDS[bar][i], s = ctx.createBufferSource(), sg = ctx.createGain();
      s.buffer = pluck(ctx, NOTE[name]); sg.gain.value = i === 0 ? 1 : .62 + Math.random() * .12;
      s.connect(sg).connect(g); s.start(t + Math.random() * .018); srcs.push(s);
      t += step;
    }
    return srcs;
  }
  // низкий гул трансформаторов и пси-фон
  function hum(ctx, out, t0, vol, deep) {
    const g = ctx.createGain(); g.gain.value = vol * .18;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = deep ? 220 : 420;
    g.connect(lp).connect(out);
    const srcs = [];
    for (const [f, type, k] of deep ? [[41, 'sine', 1], [61.5, 'triangle', .5], [82, 'sine', .35]] : [[50, 'sawtooth', .6], [100, 'sawtooth', .35], [150, 'square', .08]]) {
      const o = ctx.createOscillator(), og = ctx.createGain(); o.type = type; o.frequency.value = f; og.gain.value = k;
      const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = deep ? .23 : 5.5; lg.gain.value = deep ? k * .45 : k * .12;
      lfo.connect(lg).connect(og.gain); o.connect(og).connect(g);
      o.start(t0); lfo.start(t0); srcs.push(o, lfo);
    }
    return srcs;
  }

  function stop(fade) {
    if (!cur) return;
    const c = cur; cur = null;
    try {
      const t = c.ctx.currentTime;
      c.out.gain.cancelScheduledValues(t); c.out.gain.setValueAtTime(Math.max(.0001, c.out.gain.value), t); c.out.gain.exponentialRampToValueAtTime(.0001, t + (fade || .5));
      c.srcs.forEach(s => { try { s.stop(t + (fade || .5) + .05); } catch (e) {} });
    } catch (e) {}
  }

  async function play(ctx, id, kind) {
    if (!ctx) return;
    stop(.4);
    const mix = MIX[id] || MIX[kind] || MIX.site;
    const token = {}; cur = { ctx, out: ctx.createGain(), srcs: [], token };
    const c = cur, t0 = ctx.currentTime + .05;
    c.out.gain.setValueAtTime(.0001, t0); c.out.gain.exponentialRampToValueAtTime(VOL, t0 + .8);
    c.out.gain.setValueAtTime(VOL, t0 + DUR - 1.8); c.out.gain.exponentialRampToValueAtTime(.0001, t0 + DUR);
    c.out.connect(ctx.destination);
    for (const [name, vol] of mix) {
      if (name === 'guitar') { c.srcs.push(...guitar(ctx, c.out, t0, vol)); continue; }
      if (name === 'hum' || name === 'drone') { c.srcs.push(...hum(ctx, c.out, t0, vol, name === 'drone')); continue; }
      const buf = await load(ctx, name);
      if (!buf || cur !== c) continue;
      const s = ctx.createBufferSource(), g = ctx.createGain();
      s.buffer = buf; s.loop = true; g.gain.value = vol;
      s.connect(g).connect(c.out); s.start(Math.max(ctx.currentTime, t0), Math.random() * Math.max(0, buf.duration - 4)); c.srcs.push(s);
    }
    c.srcs.forEach(s => { try { s.stop(t0 + DUR + .1); } catch (e) {} });
  }

  root.ZoneAmbience = { play, stop, SRC };
})(typeof self !== 'undefined' ? self : this);
