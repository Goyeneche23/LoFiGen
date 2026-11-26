// audio.js -- Version en el navegador de LoFiRender.ipynb.
// En vez de FluidSynth + soundfont, sintetizamos los instrumentos con Web Audio:
//   Piano  -> Rhodes por sintesis FM (program 4 = "Electric Piano 1", igual que el notebook)
//   Bass   -> triangulo + seno con low-pass (program 33 = "Fingered Bass")
//   Drums  -> kick / snare / hihat / rim sintetizados
// y luego el masterizado: low-pass -> compresion -> vinilo -> ganancia final.

const SR = 44100;
const midiHz = (p) => 440 * 2 ** ((p - 69) / 12);

// ------------------------------- Instrumentos -------------------------------
function rhodes(ctx, out, n) {
  const f = midiHz(n.pitch), v = n.vel / 127;
  const t0 = n.start, t1 = Math.max(n.end, t0 + 0.08);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0, t0);
  amp.gain.linearRampToValueAtTime(0.22 * v, t0 + 0.005);
  amp.gain.setTargetAtTime(0.09 * v, t0 + 0.005, 0.7);          // decae lento mientras se sostiene
  amp.gain.setTargetAtTime(0, t1, 0.12);                         // release
  const car = ctx.createOscillator();
  car.frequency.value = f;
  const mod = ctx.createOscillator();                            // FM 1:1 -> timbre de "campanita" del Rhodes
  mod.frequency.value = f;
  const idx = ctx.createGain();
  idx.gain.setValueAtTime(f * (0.6 + 1.6 * v), t0);
  idx.gain.setTargetAtTime(f * 0.15, t0, 0.25);
  mod.connect(idx).connect(car.frequency);
  const tine = ctx.createOscillator();                           // ataque metalico corto
  tine.frequency.value = f * 7.02;
  const tg = ctx.createGain();
  tg.gain.setValueAtTime(0.05 * v, t0);
  tg.gain.setTargetAtTime(0, t0, 0.03);
  tine.connect(tg).connect(amp);
  car.connect(amp).connect(out);
  const stop = t1 + 0.8;
  for (const o of [car, mod, tine]) { o.start(t0); o.stop(stop); }
}

function bass(ctx, out, n) {
  const f = midiHz(n.pitch), v = n.vel / 127;
  const t0 = n.start, t1 = n.end;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.8;
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0, t0);
  amp.gain.linearRampToValueAtTime(0.5 * v, t0 + 0.012);
  amp.gain.setTargetAtTime(0.32 * v, t0 + 0.012, 0.4);
  amp.gain.setTargetAtTime(0, t1, 0.05);
  const tri = ctx.createOscillator(); tri.type = 'triangle'; tri.frequency.value = f;
  const sub = ctx.createOscillator(); sub.frequency.value = f;
  const tri2 = ctx.createOscillator(); tri2.type = 'triangle'; tri2.frequency.value = f * 2;   // armonico: se oye en bocinas de laptop
  const g2 = ctx.createGain(); g2.gain.value = 0.35;
  tri.connect(lp); sub.connect(lp); tri2.connect(g2).connect(lp);
  lp.connect(amp).connect(out);
  for (const o of [tri, sub, tri2]) { o.start(t0); o.stop(t1 + 0.4); }
}

function noiseBuffer(ctx) {
  const b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

function drum(ctx, out, n, noise) {
  const t = n.start, v = n.vel / 127;
  const env = (node, peak, decay) => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(peak * v, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + decay);
    node.connect(g).connect(out);
    return g;
  };
  const noiseSrc = (dur) => { const s = ctx.createBufferSource(); s.buffer = noise; s.start(t, Math.random() * 0.5); s.stop(t + dur); return s; };
  if (n.drum === 0) {                                             // kick: seno con caida de pitch
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    env(o, 1.0, 0.45); o.start(t); o.stop(t + 0.5);
  } else if (n.drum === 1) {                                      // snare: ruido + cuerpo
    const s = noiseSrc(0.25);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1900; bp.Q.value = 0.7;
    s.connect(bp); env(bp, 0.55, 0.2);
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 185;
    env(o, 0.35, 0.09); o.start(t); o.stop(t + 0.12);
  } else if (n.drum === 2) {                                      // hihat: ruido agudo cortito
    const s = noiseSrc(0.08);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7000;
    s.connect(hp); env(hp, 0.22, 0.05);
  } else {                                                        // rimshot
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 1650;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1650; bp.Q.value = 3;
    o.connect(bp); env(bp, 0.4, 0.04); o.start(t); o.stop(t + 0.05);
  }
}

// Renderiza cada instrumento por separado (stems) en un OfflineAudioContext
export async function renderStems(song) {
  const len = Math.ceil((song.duration + 1.5) * SR);
  const one = async (notes, fn) => {
    const ctx = new OfflineAudioContext(1, len, SR);
    const bus = ctx.createGain();
    bus.connect(ctx.destination);
    const noise = noiseBuffer(ctx);
    for (const n of notes) fn(ctx, bus, n, noise);
    const buf = await ctx.startRendering();
    const d = buf.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
    if (peak > 0) for (let i = 0; i < d.length; i++) d[i] /= peak;   // cada stem normalizado a pico 1
    return buf;
  };
  const [piano, bassB, drums] = await Promise.all([one(song.piano, rhodes), one(song.bass, bass), one(song.drums, drum)]);
  return { piano, bass: bassB, drums };
}

// --------------------------------- Master ---------------------------------
// generar_vinilo(): hiss (ruido blanco con promedio movil de 9) + pops aleatorios
function vinylBuffer(ctx, segundos = 12) {
  const n = Math.floor(segundos * ctx.sampleRate);
  const ruido = new Float32Array(n);
  for (let i = 0; i < n; i++) ruido[i] = (Math.random() + Math.random() + Math.random() - 1.5) * 1.4;
  const hiss = new Float32Array(n);
  let acc = 0;
  for (let i = 0; i < n; i++) { acc += ruido[i] - (i >= 9 ? ruido[i - 9] : 0); hiss[i] = acc / 9; }
  let mh = 0;
  for (let i = 0; i < n; i++) mh = Math.max(mh, Math.abs(hiss[i]));
  const s = new Float32Array(n);
  for (let i = 0; i < n; i++) s[i] = (hiss[i] / mh) * 0.35;
  const pops = Math.floor(segundos * (2 + Math.random() * 3));
  for (let k = 0; k < pops; k++) {
    const i = Math.floor(Math.random() * (n - 3)), a = 0.3 + Math.random() * 0.5;
    s[i] += a; s[i + 1] += -0.6 * a; s[i + 2] += 0.3 * a;
  }
  let m = 0;
  for (let i = 0; i < n; i++) m = Math.max(m, Math.abs(s[i]));
  const b = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = s[i] / m;
  return b;
}

const db = (x) => 10 ** (x / 20);

function buildGraph(ctx, vinyl) {
  const g = {
    stems: { piano: ctx.createGain(), bass: ctx.createGain(), drums: ctx.createGain() },
    pre: ctx.createGain(),                         // normaliza la mezcla a pico ~1 (como el notebook)
    lp: ctx.createBiquadFilter(), comp: ctx.createDynamicsCompressor(),
    makeup: ctx.createGain(), vinylGain: ctx.createGain(), master: ctx.createGain(),
    limiter: ctx.createDynamicsCompressor(),
  };
  for (const s of Object.values(g.stems)) s.connect(g.pre);
  g.lp.type = 'lowpass'; g.lp.Q.value = 0.5;
  g.comp.threshold.value = -20; g.comp.knee.value = 0; g.comp.attack.value = 0.005; g.comp.release.value = 0.05;
  g.limiter.threshold.value = -1; g.limiter.ratio.value = 20; g.limiter.attack.value = 0.001; g.limiter.release.value = 0.1;
  g.pre.connect(g.lp).connect(g.comp).connect(g.makeup).connect(g.master);
  g.vinylGain.connect(g.master);
  g.master.connect(g.limiter);
  g.vinyl = vinyl;
  return g;
}

function applyParams(g, M, preGain) {
  g.stems.piano.gain.value = M.volPiano;
  g.stems.bass.gain.value = M.volBass;
  g.stems.drums.gain.value = M.volDrums;
  g.pre.gain.value = preGain;
  g.lp.frequency.value = M.lowpass;
  g.comp.ratio.value = M.compOn ? 4 : 1;
  g.makeup.gain.value = M.compOn ? db(6) : 1;
  g.vinylGain.gain.value = M.vinylOn ? db(M.vinylDb) * 0.5 : 0;
  g.master.gain.value = db(M.gainDb);
}

// Pico de la mezcla seca para normalizar antes del master
function mixPeak(stems, M) {
  const a = stems.piano.getChannelData(0), b = stems.bass.getChannelData(0), c = stems.drums.getChannelData(0);
  let p = 0;
  for (let i = 0; i < a.length; i += 2) p = Math.max(p, Math.abs(a[i] * M.volPiano + b[i] * M.volBass + c[i] * M.volDrums));
  return p || 1;
}

export class LofiPlayer {
  constructor() {
    this.ctx = new AudioContext({ sampleRate: SR });
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 4096;
    this.analyser.smoothingTimeConstant = 0.8;
    this.graph = buildGraph(this.ctx, vinylBuffer(this.ctx));
    this.graph.limiter.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);
    this.stems = null; this.sources = []; this.playing = false; this.offset = 0; this.startedAt = 0;
    this.duration = 0; this.onEnded = null;
  }

  load(stems, duration, M) {
    this.stop();
    this.stems = stems; this.duration = duration; this.offset = 0;
    this.setParams(M);
  }

  setParams(M) {
    this.M = M;
    if (!this.stems) return;
    applyParams(this.graph, M, 1 / mixPeak(this.stems, M));
  }

  get time() { return this.playing ? Math.min(this.duration, this.ctx.currentTime - this.startedAt) : this.offset; }

  async play(from = this.offset) {
    if (!this.stems) return;
    await this.ctx.resume();
    this._stopSources();
    const t = this.ctx.currentTime + 0.05;
    for (const k of ['piano', 'bass', 'drums']) {
      const s = this.ctx.createBufferSource();
      s.buffer = this.stems[k];
      s.connect(this.graph.stems[k]);
      s.start(t, from);
      this.sources.push(s);
    }
    const v = this.ctx.createBufferSource();
    v.buffer = this.graph.vinyl; v.loop = true;
    v.connect(this.graph.vinylGain); v.start(t, Math.random() * 10);
    this.sources.push(v);
    this.sources[0].onended = () => { if (this.playing && this.time >= this.duration - 0.1) { this.playing = false; this.offset = 0; this._stopSources(); this.onEnded?.(); } };
    this.startedAt = t - from;
    this.playing = true;
  }

  pause() { if (!this.playing) return; this.offset = this.time; this.playing = false; this._stopSources(); }
  stop() { this.playing = false; this.offset = 0; this._stopSources(); }
  seek(t) { t = Math.max(0, Math.min(this.duration - 0.05, t)); if (this.playing) this.play(t); else this.offset = t; }
  _stopSources() { for (const s of this.sources) { try { s.onended = null; s.stop(); } catch { /* ya parado */ } } this.sources = []; }

  // Exporta a WAV con el master actual (igual que final.export() del notebook, pero en WAV)
  async renderWav() {
    const M = this.M, len = this.stems.piano.length;
    const ctx = new OfflineAudioContext(1, len, SR);
    const g = buildGraph(ctx, vinylBuffer(ctx));
    g.limiter.connect(ctx.destination);
    applyParams(g, M, 1 / mixPeak(this.stems, M));
    for (const k of ['piano', 'bass', 'drums']) {
      const s = ctx.createBufferSource(); s.buffer = this.stems[k]; s.connect(g.stems[k]); s.start(0);
    }
    const v = ctx.createBufferSource(); v.buffer = g.vinyl; v.loop = true; v.connect(g.vinylGain); v.start(0);
    const buf = await ctx.startRendering();
    const d = buf.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
    const k = (peak ? 1 / peak : 1) * db(-1);                    // normalize() + un poco de headroom
    const out = new DataView(new ArrayBuffer(44 + d.length * 2));
    const w = (o, s) => [...s].forEach((ch, i) => out.setUint8(o + i, ch.charCodeAt(0)));
    w(0, 'RIFF'); out.setUint32(4, 36 + d.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
    out.setUint32(24, SR, true); out.setUint32(28, SR * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
    w(36, 'data'); out.setUint32(40, d.length * 2, true);
    for (let i = 0; i < d.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, d[i] * k)) * 32767, true);
    return new Blob([out], { type: 'audio/wav' });
  }
}
