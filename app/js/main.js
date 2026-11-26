// main.js -- Conecta la interfaz con el worker (modelos), el audio y los visualizadores.
import { CHORDS, tokensANotas, PASOS } from './music.js';
import { LofiPlayer, renderStems } from './audio.js';
import { songToMidi } from './midi.js';
import { Scope, PianoRoll, TokenStream, DrumGrid, PixelDeck, drawProbs, drumStateLabel } from './viz.js';
import { createScene } from './scene.js';

const $ = (s) => document.querySelector(s);

// ------------------------------ Controles ------------------------------
// Presets = los mismos configs de LoFiIntegration.ipynb (+ uno corto para demos)
const PRESETS = {
  chill: { temp: 0.85, length: 2500, bpm: 76 },
  experiment: { temp: 1.1, length: 3000, bpm: 82 },
  jazzy: { temp: 1.0, length: 3500, bpm: 80 },
};

const chordOpts = [['-1', 'Aleatorio'], ...CHORDS.slice(0, 13).map((c, i) => [String(i), `${c.name}  ·  ${c.notes.join('-')}`])];

const GEN = [
  { sec: 'Melodía' },
  { id: 'temp', label: 'Temperatura', min: 0.5, max: 2, step: 0.05, val: 0.95, fmt: (v) => v.toFixed(2) },
  { id: 'topP', label: 'Top-p (núcleo)', min: 0.5, max: 1, step: 0.01, val: 0.9, fmt: (v) => v.toFixed(2) },
  { id: 'length', label: 'Largo', min: 500, max: 4000, step: 100, val: 1500, fmt: (v) => `${v} tok` },
  { id: 'burnIn', label: 'Calentamiento', min: 0, max: 500, step: 50, val: 250, fmt: (v) => `${v} tok` },
  { id: 'chord', label: 'Acorde semilla', type: 'select', val: '-1', opts: chordOpts },
  { sec: 'Armonía' },
  { id: 'scale', label: 'Escala', type: 'select', val: 'random', opts: [['random', 'Aleatoria'], ['C_mayor', 'C mayor'], ['A_menor', 'A menor'], ['D_dorico', 'D dórico'], ['G_mayor', 'G mayor'], ['E_menor', 'E menor'], ['none', 'Sin ajuste (crudo)']] },
  { id: 'bpm', label: 'BPM', min: 60, max: 100, step: 1, val: 78, fmt: (v) => v },
  { id: 'bassOctave', label: 'Octava del bajo', min: 0, max: 2, step: 1, val: 0, fmt: (v) => `+${v}` },
  { sec: 'Batería' },
  { id: 'drumsOn', label: 'Batería', type: 'check', val: true },
  { id: 'drumTemp', label: 'Temperatura batería', min: 0.5, max: 1.5, step: 0.05, val: 0.9, fmt: (v) => v.toFixed(2) },
  { id: 'swing', label: 'Swing', min: 0, max: 0.3, step: 0.01, val: 0.12, fmt: (v) => `${Math.round(v * 100)}%` },
];

const MASTER = [
  { sec: 'Mezcla' },
  { id: 'volPiano', label: 'Piano (Rhodes)', min: 0, max: 1.5, step: 0.05, val: 0.75, fmt: (v) => v.toFixed(2) },
  { id: 'volBass', label: 'Bajo', min: 0, max: 1.5, step: 0.05, val: 0.75, fmt: (v) => v.toFixed(2) },
  { id: 'volDrums', label: 'Batería', min: 0, max: 1.5, step: 0.05, val: 0.8, fmt: (v) => v.toFixed(2) },
  { sec: 'Cinta y vinilo' },
  { id: 'vinylOn', label: 'Vinilo', type: 'check', val: true },
  { id: 'vinylDb', label: 'Volumen vinilo', min: -40, max: -6, step: 1, val: -22, fmt: (v) => `${v} dB` },
  { id: 'lowpass', label: 'Low-pass', min: 800, max: 12000, step: 100, val: 3100, fmt: (v) => `${v} Hz` },
  { id: 'compOn', label: 'Compresión', type: 'check', val: true },
  { id: 'gainDb', label: 'Ganancia final', min: -12, max: 3, step: 0.5, val: -3, fmt: (v) => `${v} dB` },
];

const state = {};
const outputs = {};

function buildControls(container, spec, onChange) {
  for (const c of spec) {
    if (c.sec) { container.insertAdjacentHTML('beforeend', `<div class="sec">${c.sec}</div>`); continue; }
    state[c.id] = c.val;
    const wrap = document.createElement('div');
    if (c.type === 'check') {
      wrap.className = 'ctl check';
      wrap.innerHTML = `<label for="c-${c.id}">${c.label}</label><input type="checkbox" id="c-${c.id}" ${c.val ? 'checked' : ''}>`;
      wrap.querySelector('input').addEventListener('change', (e) => { state[c.id] = e.target.checked; onChange(c.id); });
    } else if (c.type === 'select') {
      wrap.className = 'ctl';
      wrap.innerHTML = `<label for="c-${c.id}">${c.label}</label><select id="c-${c.id}">${c.opts.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>`;
      wrap.querySelector('select').value = c.val;
      wrap.querySelector('select').addEventListener('change', (e) => { state[c.id] = e.target.value; onChange(c.id); });
    } else {
      wrap.className = 'ctl';
      wrap.innerHTML = `<div class="ctl-head"><label for="c-${c.id}">${c.label}</label><output></output></div>
        <input type="range" id="c-${c.id}" min="${c.min}" max="${c.max}" step="${c.step}" value="${c.val}">`;
      const out = wrap.querySelector('output');
      out.textContent = c.fmt(c.val);
      outputs[c.id] = (v) => { out.textContent = c.fmt(v); wrap.querySelector('input').value = v; };
      wrap.querySelector('input').addEventListener('input', (e) => { state[c.id] = +e.target.value; out.textContent = c.fmt(+e.target.value); onChange(c.id); });
    }
    container.appendChild(wrap);
  }
}

buildControls($('#gen-controls'), GEN, () => markPreset(null));
buildControls($('#master-controls'), MASTER, () => player?.setParams(masterParams()));

const presetBox = $('#presets');
for (const name of Object.keys(PRESETS)) {
  const b = document.createElement('button');
  b.textContent = name; b.dataset.p = name;
  b.onclick = () => { for (const [k, v] of Object.entries(PRESETS[name])) { state[k] = v; outputs[k]?.(v); } markPreset(name); };
  presetBox.appendChild(b);
}
function markPreset(name) { for (const b of presetBox.children) b.classList.toggle('on', b.dataset.p === name); }
markPreset(null);

// ---------------- fondo: escena pixel animada (scene.js)
createScene($('#scene')).start();

const masterParams = () => Object.fromEntries(MASTER.filter((c) => c.id).map((c) => [c.id, state[c.id]]));
$('#dice').onclick = () => { $('#seed').value = Math.floor(Math.random() * 1e6); };

// ------------------------------ Estado de la app ------------------------------
// Sin indicador arriba: solo la carga y los errores se muestran bajo el boton de Generar
const status = (text, cls = '') => { if (cls === 'error' || cls === 'load') $('#eta').textContent = text; };
const steps = [...document.querySelectorAll('#pipeline li')];
const setStep = (i) => steps.forEach((li, k) => { li.classList.toggle('done', k < i); li.classList.toggle('active', k === i); });
const fmtT = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

let player = null, song = null, busy = false, liveTokens = [], genParams = null, loaded = false;
const scope = new Scope($('#scope'), null);
const roll = new PianoRoll($('#roll'), (t) => { player?.seek(t); });
const tokenStream = new TokenStream($('#tokens'));
const drumGrid = new DrumGrid($('#drumgrid'));
const deck = new PixelDeck($('#deck'));

function ensurePlayer() {
  if (player) return;
  player = new LofiPlayer();
  scope.setAnalyser(player.analyser);
  player.onEnded = () => { $('#play').textContent = '▶'; };
}

// ------------------------------ Worker (modelos) ------------------------------
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
const loadProg = {};
worker.onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'loading') {
    if (loadProg.error) return;   // si ya hubo error, que el progreso no lo tape
    loadProg[m.name] = [m.got, m.total];
    const got = Object.values(loadProg).reduce((a, [g]) => a + g, 0), tot = Object.values(loadProg).reduce((a, [, t]) => a + t, 0);
    status(`Cargando modelos… ${(got / 1e6).toFixed(1)} / ${(tot / 1e6).toFixed(1)} MB`, 'load');
  } else if (m.type === 'loaded') {
    loaded = true;
    $('#eta').textContent = '';
    $('#generate').disabled = false;
  } else if (m.type === 'progress') onProgress(m);
  else if (m.type === 'done') await onDone(m.song);
  else if (m.type === 'cancelled') { endBusy(); $('#eta').textContent = 'Generación cancelada'; setStep(-1); }
  else if (m.type === 'error') { if (!loaded) loadProg.error = true; endBusy(); status(`Error: ${m.message}`, 'error'); }
};
worker.onerror = (e) => status(`Error en el worker: ${e.message || 'revisa la consola'}`, 'error');
worker.postMessage({ type: 'load', base: new URL('../weights', import.meta.url).href });

function onProgress(p) {
  const bar = $('#gen-progress i');
  if (p.phase === 'melody') {
    setStep(1);
    liveTokens.push(...p.tokens);
    tokenStream.push(p.tokens);
    drawProbs($('#probs'), p.top, p.chosen);
    $('#probs-title').textContent = `Probabilidad del siguiente token · núcleo = ${p.nucleus} tokens`;
    const warm = p.done <= p.burnIn;
    roll.setLive(tokensANotas(liveTokens.slice(Math.max(0, p.burnIn - 8))));
    bar.style.width = `${(p.done / p.total) * 85}%`;
    const eta = (p.total - p.done) / p.tps;
    $('#eta').textContent = `${warm ? 'calentando (burn-in) · ' : ''}${p.done}/${p.total} tokens · ${p.tps.toFixed(0)} tok/s · faltan ~${Math.ceil(eta)} s`;
    status('Generando melodía…', 'busy');
  } else if (p.phase === 'drums') {
    setStep(4);
    drumGrid.show(p.states);
    drawProbs($('#probs'), p.top, p.states[p.states.length - 1], drumStateLabel);
    $('#probs-title').textContent = 'Probabilidad del siguiente paso de batería (16 estados)';
    bar.style.width = `${85 + (p.done / p.total) * 10}%`;
    $('#eta').textContent = `batería: paso ${p.done}/${p.total}`;
    status('Generando batería…', 'busy');
  }
}

async function onDone(s) {
  setStep(5);
  status('Sintetizando audio y masterizando…', 'busy');
  $('#eta').textContent = 'sintetizando instrumentos…';
  const stems = await renderStems(s);
  song = s;
  player.load(stems, s.duration, masterParams());
  roll.setSong(s);
  $('#gen-progress i').style.width = '100%';
  setStep(6);
  endBusy();
  const secs = s.stats.ms / 1000;
  $('#eta').textContent = `listo en ${secs.toFixed(1)} s`;
  $('#now-playing').hidden = false;
  $('#now-playing').textContent = `${s.scale.replace('_', ' ')} · ${s.params.bpm} BPM · semilla ${s.params.seed} · acorde ${s.chord}`;
  $('#dur').textContent = fmtT(s.duration);
  $('#seek').max = s.duration;
  for (const id of ['#play', '#seek', '#dl-midi', '#dl-wav']) $(id).disabled = false;
  status('Track listo', 'ready');
  await player.play(0);
  $('#play').textContent = '❚❚';
}

function endBusy() {
  busy = false;
  $('#generate').disabled = !loaded;
  $('#generate').textContent = 'Generar track';
  $('#cancel').hidden = true;
  document.querySelectorAll('#gen-panel input, #gen-panel select, #presets button').forEach((x) => { x.disabled = false; });
}

$('#generate').onclick = async () => {
  if (busy) return;
  ensurePlayer();
  await player.ctx.resume();                     // el click "desbloquea" el audio del navegador
  player.stop();
  $('#play').textContent = '▶';
  busy = true;
  liveTokens = [];
  tokenStream.clear();
  roll.setLive([]);
  $('#gen-progress i').style.width = '0%';
  $('#generate').disabled = true;
  $('#generate').textContent = 'Generando…';
  $('#cancel').hidden = false;
  document.querySelectorAll('#gen-panel input, #gen-panel select, #presets button').forEach((x) => { x.disabled = true; });
  for (const id of ['#play', '#seek', '#dl-midi', '#dl-wav']) $(id).disabled = true;
  setStep(0);
  genParams = {
    seed: Math.abs(parseInt($('#seed').value, 10) || 0),
    chord: parseInt(state.chord, 10), temp: state.temp, topP: state.topP, length: state.length, burnIn: state.burnIn,
    scale: state.scale, bpm: state.bpm, bassOctave: state.bassOctave,
    drumsOn: state.drumsOn, drumTemp: state.drumTemp, swing: state.swing,
  };
  worker.postMessage({ type: 'generate', params: genParams });
};
$('#cancel').onclick = () => worker.postMessage({ type: 'cancel' });

// ------------------------------ Transporte ------------------------------
async function togglePlay() {
  if (!song) return;
  if (player.playing) { player.pause(); $('#play').textContent = '▶'; }
  else { await player.play(); $('#play').textContent = '❚❚'; }
}
$('#play').onclick = togglePlay;
$('#seek').addEventListener('input', (e) => player?.seek(+e.target.value));
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !['INPUT', 'SELECT', 'BUTTON'].includes(document.activeElement.tagName)) { e.preventDefault(); togglePlay(); }
});

const download = (blob, name) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
const fileBase = () => `lofi_${song.params.seed}_${song.params.bpm}bpm_${song.scale}`;
$('#dl-midi').onclick = () => download(songToMidi(song), `${fileBase()}.mid`);
$('#dl-wav').onclick = async () => {
  $('#dl-wav').disabled = true; $('#dl-wav').textContent = '…';
  download(await player.renderWav(), `${fileBase()}.wav`);
  $('#dl-wav').disabled = false; $('#dl-wav').textContent = 'WAV';
};

// ------------------------------ Loop de animacion ------------------------------
function frame(now) {
  const playing = !!player?.playing;
  const t = player?.time || 0;
  deck.draw(playing, now);
  scope.draw(playing, now);
  roll.draw(t, playing);
  if (song) {
    $('#time').textContent = fmtT(t);
    if (document.activeElement !== $('#seek')) $('#seek').value = t;
    if (song.drumStates.length) {
      const stepSec = (60 / song.params.bpm) * (4 / PASOS);
      const k = Math.max(0, Math.floor((t - 0.012) / stepSec));
      const bar = Math.floor(k / PASOS);
      drumGrid.show(song.drumStates.slice(bar * PASOS, bar * PASOS + PASOS), playing ? k % PASOS : -1);
      $('#drum-caption').textContent = `Compás ${bar + 1} · paso actual = ${drumStateLabel(song.drumStates[k] ?? 0)}`;
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
