// worker.js -- Corre los modelos en un hilo aparte para que la pagina no se congele.
import { LSTMModel } from './model.js';
import { generarCancion } from './generator.js';

let melody = null, drums = null, cancelado = false;

// Bytes reales del .bin segun el manifiesto: (numero de pesos) x 2 bytes (float16)
const bytesEsperados = (m) => 2 * Object.values(m.tensors).reduce((a, t) => a + t.shape.reduce((x, y) => x * y, 1), 0);

async function fetchConProgreso(url, nombre, esperado) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`No se pudo cargar ${url} (${res.status})`);
  // Ojo: GitHub Pages manda el archivo comprimido (gzip), asi que content-length es el tamano
  // comprimido. Por eso el total sale del manifiesto y los pedazos se juntan sin asumir un tamano fijo.
  const total = esperado || +res.headers.get('content-length') || 0;
  if (!res.body) return res.arrayBuffer();
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    postMessage({ type: 'loading', name: nombre, got: Math.min(got, total), total });
  }
  const buf = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { buf.set(c, o); o += c.length; }
  if (esperado && got !== esperado) throw new Error(`${nombre}: llegaron ${got} bytes, se esperaban ${esperado}`);
  return buf.buffer;
}

async function cargar(base) {
  const [mj, dj] = await Promise.all([
    fetch(`${base}/melody.json`).then((r) => r.json()),
    fetch(`${base}/drums.json`).then((r) => r.json()),
  ]);
  const [mb, db] = await Promise.all([
    fetchConProgreso(`${base}/melody.bin`, 'melodia', bytesEsperados(mj)),
    fetchConProgreso(`${base}/drums.bin`, 'bateria', bytesEsperados(dj)),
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
