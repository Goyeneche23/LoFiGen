// model.js -- LSTM de 2 capas + Dense, igual que tf.keras.Sequential de los notebooks,
// pero ejecutada a mano en JavaScript (sin TensorFlow) y paso a paso con estado (stateful).
//
// Keras guarda cada LSTM como: kernel (entrada x 4u), recurrent_kernel (u x 4u), bias (4u)
// y las 4 compuertas en orden i (input), f (forget), c (candidato), o (output).

// Tabla para decodificar float16 -> float32 (los pesos se guardaron en f16 para pesar la mitad)
let F16 = null;
function f16Table() {
  if (F16) return F16;
  F16 = new Float32Array(65536);
  for (let h = 0; h < 65536; h++) {
    const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 0x1f, f = h & 0x3ff;
    F16[h] = e === 0 ? s * f * 2 ** -24 : e === 31 ? (f ? NaN : s * Infinity) : s * (1 + f / 1024) * 2 ** (e - 15);
  }
  return F16;
}

// z += x @ W   (W row-major: rows x cols). Recorre filas contiguas -> amigable con la cache
// Se procesan 4 filas a la vez: z se lee/escribe 4 veces menos (es lo que mas cuesta en JS)
function axpy(z, x, W, rows, cols) {
  let i = 0;
  for (; i + 3 < rows; i += 4) {
    const x0 = x[i], x1 = x[i + 1], x2 = x[i + 2], x3 = x[i + 3];
    const o0 = i * cols, o1 = o0 + cols, o2 = o1 + cols, o3 = o2 + cols;
    for (let j = 0; j < cols; j++) {
      z[j] += x0 * W[o0 + j] + x1 * W[o1 + j] + x2 * W[o2 + j] + x3 * W[o3 + j];
    }
  }
  for (; i < rows; i++) {
    const xi = x[i], o = i * cols;
    for (let j = 0; j < cols; j++) z[j] += xi * W[o + j];
  }
}

const sig = (x) => 1 / (1 + Math.exp(-x));

// Aplica las compuertas: c = f*c + i*g ; h = o*tanh(c)
function cell(z, h, c, U) {
  for (let k = 0; k < U; k++) {
    const i = sig(z[k]), f = sig(z[U + k]), g = Math.tanh(z[2 * U + k]), o = sig(z[3 * U + k]);
    c[k] = f * c[k] + i * g;
    h[k] = o * Math.tanh(c[k]);
  }
}

export class LSTMModel {
  constructor(manifest, buffer) {
    const u16 = new Uint16Array(buffer), T = f16Table();
    this.V = manifest.vocab; this.U = manifest.units; this.G = 4 * this.U;
    const get = (k) => {
      const { shape, offset } = manifest.tensors[k];
      const n = shape.reduce((a, b) => a * b, 1), out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = T[u16[offset + i]];
      return out;
    };
    this.in1 = get('in1');   // embedding[token] @ kernel1 + bias1, precalculado
    this.r1 = get('r1');
    this.k2r2 = get('k2r2'); // [kernel2 ; recurrent2] apilados
    this.b2 = get('b2');
    this.dw = get('dw'); this.db = get('db');
    this.z = new Float32Array(this.G);
    this.x2 = new Float32Array(2 * this.U);
    this.logits = new Float32Array(this.V);
  }

  newState() {
    const U = this.U;
    return { h1: new Float32Array(U), c1: new Float32Array(U), h2: new Float32Array(U), c2: new Float32Array(U) };
  }

  // Mete UN token, actualiza la memoria (state) y regresa los logits del siguiente token
  step(tok, s) {
    const { U, G, z, x2 } = this;
    z.set(this.in1.subarray(tok * G, (tok + 1) * G));
    axpy(z, s.h1, this.r1, U, G);
    cell(z, s.h1, s.c1, U);                 // capa LSTM 1

    x2.set(s.h1, 0); x2.set(s.h2, U);
    z.set(this.b2);
    axpy(z, x2, this.k2r2, 2 * U, G);
    cell(z, s.h2, s.c2, U);                 // capa LSTM 2 (Dropout no hace nada al generar)

    this.logits.set(this.db);
    axpy(this.logits, s.h2, this.dw, U, this.V);   // Dense -> logits
    return this.logits;
  }

  // Igual que modelo(entrada)[0, -1, :] en Keras: corre una ventana completa desde memoria en cero
  runWindow(tokens) {
    const s = this.newState();
    let out = null;
    for (const t of tokens) out = this.step(t, s);
    return out;
  }
}
