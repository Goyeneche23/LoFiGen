// generator.js -- Arma una cancion completa (melodia + bajo + bateria) con los dos modelos.
// Es la version JS de generar() + guardar_cancion() de LoFiIntegration.ipynb.
import {
  makeRng, crearSeed, sample, tokensANotas, ESCALAS, ajustarAEscala, construirBajo,
  crearSeedDrums, estadosADrums, PASOS, SEQ_DRUMS,
} from './music.js';

const tick = () => new Promise((r) => setTimeout(r, 0));   // deja respirar al worker (cancelar / mensajes)

export async function generarCancion(melody, drums, P, onProgress = () => {}, isCancelled = () => false) {
  const rng = makeRng(P.seed);

  // ---------------- 1. Melodia (modelo de 388 tokens) ----------------
  const { seed, chord } = crearSeed(rng, P.chord);
  const generado = [...seed];
  const st = melody.newState();
  let logits = null;
  for (const t of seed) logits = melody.step(t, st);       // "calentamos" la memoria con el acorde semilla

  const total = P.burnIn + P.length;
  const t0 = performance.now();
  let pendientes = [];
  for (let k = 0; k < total; k++) {
    const report = k % 6 === 0 || k === total - 1;
    const { tok, top, nucleus } = sample(logits, P.temp, P.topP, rng, report ? 10 : 0);
    generado.push(tok);
    pendientes.push(tok);
    logits = melody.step(tok, st);                          // memoria LSTM avanza 1 token
    if (report) {
      onProgress({ phase: 'melody', done: k + 1, total, burnIn: P.burnIn, tokens: pendientes, top, nucleus,
        chosen: tok, tps: (k + 1) / ((performance.now() - t0) / 1000) });
      pendientes = [];
      await tick();
      if (isCancelled()) return null;
    }
  }
  const tokens = generado.slice(P.burnIn);                  // descarta el calentamiento (burn-in)

  // ---------------- 2. Notas + escala + humanizado ----------------
  const notas = tokensANotas(tokens);
  if (!notas.length) throw new Error('El modelo no genero notas completas. Prueba otra semilla o mas tokens.');
  let escalaNombre = P.scale === 'random' ? rng.choice(Object.keys(ESCALAS)) : P.scale;
  const escala = escalaNombre === 'none' ? null : new Set(ESCALAS[escalaNombre]);
  for (const n of notas) {
    n.pitch = ajustarAEscala(n.pitch, escala);              // forzar tonalidad
    const jitter = rng.uniform(-0.01, 0.01);                // timing humano
    n.start = Math.max(0, n.start + jitter);
    n.end = Math.max(n.start + 0.05, n.end + jitter);
    n.vel = Math.max(40, Math.min(110, n.vel + rng.randint(-6, 6)));
  }
  const duracion = Math.max(...notas.map((n) => n.end));

  // ---------------- 3. Bajo ----------------
  const bajo = construirBajo(notas, P.bpm, escala, rng, P.bassOctave);

  // ---------------- 4. Bateria (modelo de 16 tokens, ventana de 32 pasos) ----------------
  let bateria = [], estados = [];
  if (P.drumsOn) {
    const step = (60 / P.bpm) * (4 / PASOS);
    const numPasos = Math.floor(duracion / step) + PASOS;
    estados = crearSeedDrums();
    while (estados.length < numPasos) {
      let entrada = estados.slice(-SEQ_DRUMS);
      entrada = Array(SEQ_DRUMS - entrada.length).fill(0).concat(entrada);   // relleno con 0 = silencio
      const lg = drums.runWindow(entrada);
      const { tok, top } = sample(lg, P.drumTemp, 1.0, rng, 8);            // categorical normal (sin top-p)
      estados.push(tok);
      if (estados.length % 16 === 0) {
        onProgress({ phase: 'drums', done: estados.length, total: numPasos, states: estados.slice(-16), top });
        await tick();
        if (isCancelled()) return null;
      }
    }
    estados = estados.slice(0, numPasos);
    bateria = estadosADrums(estados, P.bpm, P.swing, 0.012, rng);
  }

  return {
    params: P, chord, scale: escalaNombre, duration: duracion + 0.5,
    tokens, drumStates: estados,
    piano: notas, bass: bajo, drums: bateria,
    stats: {
      tokens: tokens.length, notes: notas.length, drumHits: bateria.length,
      ms: performance.now() - t0,
    },
  };
}
