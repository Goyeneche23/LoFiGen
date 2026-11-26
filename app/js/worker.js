// worker.js -- Corre los modelos en un hilo aparte para que la pagina no se congele.
import { LSTMModel } from './model.js';
import { generarCancion } from './generator.js';

let melody = null, drums = null, cancelado = false;

async function fetchConProgreso(url, nombre) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`No se pudo cargar ${url} (${res.status})`);
  const total = +res.headers.get('content-length') || 0;
  if (!res.body || !total) return res.arrayBuffer();
  const reader = res.body.getReader();
  const buf = new Uint8Array(total);
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf.set(value, got);
    got += value.length;
    postMessage({ type: 'loading', name: nombre, got, total });
  }
  return buf.buffer;
}

async function cargar(base) {
  const [mj, dj] = await Promise.all([
    fetch(`${base}/melody.json`).then((r) => r.json()),
    fetch(`${base}/drums.json`).then((r) => r.json()),
  ]);
  const [mb, db] = await Promise.all([
    fetchConProgreso(`${base}/melody.bin`, 'melodia'),
    fetchConProgreso(`${base}/drums.bin`, 'bateria'),
  ]);
  melody = new LSTMModel(mj, mb);
  drums = new LSTMModel(dj, db);
  postMessage({ type: 'loaded', melody: { vocab: mj.vocab, units: mj.units }, drums: { vocab: dj.vocab, units: dj.units } });
}

onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'load') await cargar(m.base);
    else if (m.type === 'cancel') cancelado = true;
    else if (m.type === 'generate') {
      cancelado = false;
      const song = await generarCancion(melody, drums, m.params, (p) => postMessage({ type: 'progress', ...p }), () => cancelado);
      postMessage(song ? { type: 'done', song } : { type: 'cancelled' });
    }
  } catch (err) {
    postMessage({ type: 'error', message: err.message || String(err) });
  }
};
