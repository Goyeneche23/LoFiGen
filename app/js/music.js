// music.js -- Toda la logica musical portada 1:1 de LoFiIntegration.ipynb
// (seed, sampling, tokens -> notas, escala, bajo, bateria, humanizado).

// ---------- Aleatorio con semilla (para poder repetir una cancion) ----------
export function makeRng(seed) {
  let a = seed >>> 0;
  const next = () => {                      // mulberry32
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    random: next,
    randint: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),   // como random.randint (incluye hi)
    uniform: (lo, hi) => lo + next() * (hi - lo),
    choice: (arr) => arr[Math.floor(next() * arr.length)],
  };
}

// ---------- Tokens de melodia (vocab 388) ----------
export const TOK = { ON: 0, OFF: 128, TIME: 256, VEL: 356, VOCAB: 388 };
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (p) => NOTE_NAMES[p % 12] + (Math.floor(p / 12) - 1);

export function describeToken(t) {
  if (t < 128) return { kind: 'on', label: `ON ${noteName(t)}` };
  if (t < 256) return { kind: 'off', label: `OFF ${noteName(t - 128)}` };
  if (t < 356) return { kind: 'time', label: `+${((t - 256) * 10)}ms` };
  return { kind: 'vel', label: `VEL ${(t - 356) * 4}` };
}

// Mismos 14 acordes de crear_seed() (F aparece dos veces en el original)
export const CHORDS = [
  { name: 'C', notes: [60, 64, 67] }, { name: 'Am', notes: [57, 60, 64] }, { name: 'Dm', notes: [62, 65, 69] },
  { name: 'F', notes: [65, 69, 72] }, { name: 'G', notes: [67, 71, 74] }, { name: 'Csus4', notes: [60, 65, 67] },
  { name: 'Csus2', notes: [60, 62, 67] }, { name: 'Asus4', notes: [57, 62, 64] }, { name: 'C6', notes: [60, 64, 69] },
  { name: 'F/A', notes: [57, 60, 65] }, { name: 'Dsus4', notes: [62, 67, 69] }, { name: 'C7', notes: [60, 64, 70] },
  { name: 'Am7', notes: [57, 60, 67] }, { name: 'F', notes: [65, 69, 72] },
];

export function crearSeed(rng, chordIdx = -1) {
  const acorde = chordIdx >= 0 ? CHORDS[chordIdx] : rng.choice(CHORDS);
  const seed = [TOK.VEL + rng.randint(12, 18)];          // velocity 48-72
  for (const n of acorde.notes) seed.push(n);           // NOTE_ON del acorde
  seed.push(TOK.TIME + rng.randint(35, 55));            // espera 0.35-0.55 s
  for (const n of acorde.notes) seed.push(n + 128);     // NOTE_OFF del acorde
  return { seed, chord: acorde.name };
}

// Temperatura + nucleus (top-p) sampling, igual que generar()
export function sample(logits, temp, topP, rng, topK = 0) {
  const V = logits.length;
  let max = -Infinity;
  for (let i = 0; i < V; i++) max = Math.max(max, logits[i] / temp);
  const p = new Float64Array(V);
  let sum = 0;
  for (let i = 0; i < V; i++) { p[i] = Math.exp(logits[i] / temp - max); sum += p[i]; }
  const idx = Array.from({ length: V }, (_, i) => i);
  for (let i = 0; i < V; i++) p[i] /= sum;               // softmax
  idx.sort((a, b) => p[b] - p[a]);                      // argsort descendente
  let cum = 0, n = V;
  for (let k = 0; k < V; k++) { cum += p[idx[k]]; if (cum >= topP) { n = k + 1; break; } }
  let nsum = 0;
  for (let k = 0; k < n; k++) nsum += p[idx[k]];
  let r = rng.random() * nsum, tok = idx[0];
  for (let k = 0; k < n; k++) { r -= p[idx[k]]; if (r <= 0) { tok = idx[k]; break; } }
  const top = topK ? idx.slice(0, topK).map((i, k) => [i, p[i], k < n]) : null;
  return { tok, top, nucleus: n };
}

// convertirAMidi(): tokens -> notas {pitch,start,end,vel}
export function tokensANotas(tokens) {
  const notas = [], activas = new Map();
  let tiempo = 0, vel = 64;
  for (const t of tokens) {
    if (t >= 256 && t < 356) tiempo += (t - 256) * 0.01;
    else if (t >= 356 && t < 388) vel = (t - 356) * 4;
    else if (t < 128) activas.set(t, tiempo);
    else if (t < 256) {
      const p = t - 128;
      if (activas.has(p)) {
        notas.push({ pitch: p, start: activas.get(p), end: tiempo, vel: Math.max(50, vel - 10) });
        activas.delete(p);
      }
    }
  }
  return notas;
}

// ---------- Escalas (semitonos relativos a C) ----------
export const ESCALAS = {
  C_mayor: [0, 2, 4, 5, 7, 9, 11],
  A_menor: [9, 11, 0, 2, 4, 5, 7],
  D_dorico: [2, 4, 5, 7, 9, 11, 0],
  G_mayor: [7, 9, 11, 0, 2, 4, 6],
  E_menor: [4, 6, 7, 9, 11, 0, 2],
};

export function ajustarAEscala(pitch, escala) {
  if (!escala || escala.has(pitch % 12)) return pitch;
  for (const d of [1, -1, 2, -2]) if (escala.has((pitch + d + 120) % 12)) return pitch + d;
  return pitch;
}

// construir_bajo(): una nota por compas, raiz = nota mas grave que el modelo toco en ese compas
export function construirBajo(notas, bpm, escala, rng, octava = 0) {
  const compas = (60 / bpm) * 4;
  const dur = Math.max(...notas.map((n) => n.end));
  const out = [];
  let t = 0, raizAnt = 0;
  while (t < dur) {
    const en = notas.filter((n) => n.start >= t && n.start < t + compas);
    const raiz = en.length ? Math.min(...en.map((n) => n.pitch)) % 12 : raizAnt;
    raizAnt = raiz;
    const jitter = rng.uniform(-0.01, 0.01);
    out.push({
      pitch: ajustarAEscala(24 + 12 * octava + raiz, escala),
      start: Math.max(0, t + jitter), end: t + compas * 0.9, vel: rng.randint(80, 100),
    });
    t += compas;
  }
  return out;
}

// ---------- Bateria: rejilla de 16 pasos, cada paso es un bitmask de 4 bits ----------
export const PASOS = 16, SEQ_DRUMS = 32;
export const DRUMS = [36, 38, 42, 37];            // kick, snare, hihat, rimshot
export const DRUM_NAMES = ['kick', 'snare', 'hihat', 'rim'];

export function crearSeedDrums() {               // boom-bap basico de 1 compas
  const seed = [];
  for (let i = 0; i < PASOS; i++) {
    let e = 0;
    if (i === 0 || i === 8) e |= 1;              // kick en 1 y 3
    if (i === 4 || i === 12) e |= 2;             // snare en 2 y 4
    if (i % 2 === 0) e |= 4;                     // hihat en corcheas
    seed.push(e);
  }
  return seed;
}

export function velocidadHumana(idx, paso, rng) {
  let base = [100, 95, 68, 80][idx];
  if (paso % 4 === 0) base += 10;                // acento en cada tiempo
  return Math.max(30, Math.min(120, base + rng.randint(-8, 8)));
}

export function estadosADrums(estados, bpm, swing, atraso, rng) {
  const step = (60 / bpm) * (4 / PASOS);
  const out = [];
  estados.forEach((estado, i) => {
    let t = i * step;
    if (i % 2 === 1) t += step * swing;          // swing: retrasa las semicorcheas pares
    t += atraso;                                 // "laid back": todo un pelito tarde
    DRUMS.forEach((pitch, idx) => {
      if (estado & (1 << idx)) out.push({ pitch, drum: idx, start: t, end: t + 0.05, vel: velocidadHumana(idx, i, rng) });
    });
  });
  return out;
}
