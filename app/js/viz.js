// viz.js -- Visualizadores: espectro + forma de onda, piano roll, tokens, probabilidades y rejilla de bateria.
import { describeToken, noteName, DRUM_NAMES } from './music.js';

const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

function fit(canvas) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

// ---------------------------- Espectro + onda ----------------------------
export class Scope {
  constructor(canvas, analyser) {
    this.canvas = canvas; this.analyser = analyser;
    this.freq = new Uint8Array(analyser ? analyser.frequencyBinCount : 0);
    this.wave = new Float32Array(analyser ? analyser.fftSize : 0);
    this.smooth = new Float32Array(96);
  }
  setAnalyser(a) { this.analyser = a; this.freq = new Uint8Array(a.frequencyBinCount); this.wave = new Float32Array(a.fftSize); }
  draw(playing, now) {
    const { ctx, w, h } = fit(this.canvas);
    ctx.clearRect(0, 0, w, h);
    const N = this.smooth.length, sr = 44100;
    const a1 = css('--lav'), a2 = css('--peach'), a3 = css('--teal');
    if (this.analyser) this.analyser.getByteFrequencyData(this.freq);
    const bins = this.freq.length;
    const gap = 2, bw = (w - gap * (N - 1)) / N;
    const grad = ctx.createLinearGradient(0, h, 0, 0);
    grad.addColorStop(0, a1); grad.addColorStop(1, a2);
    for (let i = 0; i < N; i++) {
      const f0 = 30 * (16000 / 30) ** (i / N), f1 = 30 * (16000 / 30) ** ((i + 1) / N);   // bandas logaritmicas
      const b0 = Math.floor((f0 / (sr / 2)) * bins), b1 = Math.max(b0 + 1, Math.floor((f1 / (sr / 2)) * bins));
      let m = 0;
      for (let b = b0; b < b1 && b < bins; b++) m = Math.max(m, this.freq[b]);
      let v = playing ? m / 255 : 0.04 + 0.03 * Math.sin(now / 700 + i / 5);
      this.smooth[i] = this.smooth[i] * 0.6 + v * 0.4;
      const bh = Math.max(2, this.smooth[i] * h * 0.92);
      ctx.fillStyle = grad;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.roundRect(i * (bw + gap), h - bh, bw, bh, [3, 3, 0, 0]);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // forma de onda encima
    ctx.strokeStyle = a3; ctx.lineWidth = 2; ctx.beginPath();
    if (this.analyser && playing) {
      this.analyser.getFloatTimeDomainData(this.wave);
      const L = 1024;
      for (let i = 0; i < L; i++) {
        const x = (i / (L - 1)) * w, y = h * 0.42 - this.wave[i] * h * 0.38;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
    } else {
      for (let i = 0; i <= 200; i++) {
        const x = (i / 200) * w, y = h * 0.42 + Math.sin(i / 9 + now / 400) * 3;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
    }
    ctx.stroke();
  }
}

// ------------------------------- Piano roll -------------------------------
export class PianoRoll {
  constructor(canvas, onSeek) {
    this.canvas = canvas; this.song = null; this.live = null;
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.song || !this.view) return;
      const r = canvas.getBoundingClientRect();
      onSeek(this.view.t0 + ((e.clientX - r.left) / r.width) * this.view.span);
    });
  }
  setSong(song) { this.song = song; this.live = null; }
  setLive(piano) { this.live = piano; this.song = null; }

  draw(time = 0, playing = false) {
    const { ctx, w, h } = fit(this.canvas);
    ctx.clearRect(0, 0, w, h);
    const piano = this.song ? this.song.piano : this.live || [];
    const bassN = this.song ? this.song.bass : [];
    const drums = this.song ? this.song.drums : [];
    const all = piano.concat(bassN);
    const drumH = this.song && drums.length ? Math.min(64, h * 0.24) : 0;
    const top = 6, noteH = h - drumH - top - 6;
    let lo = 36, hi = 84;
    if (all.length) {
      lo = Math.min(...all.map((n) => n.pitch)) - 2; hi = Math.max(...all.map((n) => n.pitch)) + 2;
      if (hi - lo < 30) { const c = (hi + lo) / 2; lo = c - 15; hi = c + 15; }
    }
    const span = 12;
    let t0;
    if (this.song) t0 = Math.max(0, Math.min(time - span * 0.25, this.song.duration - span));
    else { const end = piano.length ? Math.max(...piano.map((n) => n.end)) : 0; t0 = Math.max(0, end - span * 0.85); }
    this.view = { t0, span };
    const X = (t) => ((t - t0) / span) * w;
    const Y = (p) => top + (1 - (p - lo) / (hi - lo)) * noteH;
    const rowH = Math.max(2, noteH / (hi - lo) - 1);

    // lineas de octava (C) y de compas
    ctx.font = '10px "JetBrains Mono", monospace';
    for (let p = Math.ceil(lo); p <= hi; p++) {
      if (p % 12 !== 0) continue;
      ctx.fillStyle = css('--grid'); ctx.fillRect(0, Y(p), w, 1);
      ctx.fillStyle = css('--muted'); ctx.fillText(noteName(p), 4, Y(p) - 2);
    }
    if (this.song) {
      const bar = (60 / this.song.params.bpm) * 4;
      for (let b = Math.floor(t0 / bar); b * bar < t0 + span; b++) {
        ctx.fillStyle = css('--grid'); ctx.fillRect(X(b * bar), top, 1, h - top);
      }
    }
    const drawNotes = (notes, color) => {
      for (const n of notes) {
        if (n.end < t0 || n.start > t0 + span) continue;
        const on = playing && time >= n.start && time <= n.end;
        ctx.fillStyle = color;
        ctx.globalAlpha = on ? 1 : 0.35 + 0.45 * (n.vel / 127);
        if (on) { ctx.shadowColor = color; ctx.shadowBlur = 12; }
        ctx.beginPath();
        ctx.roundRect(X(n.start), Y(n.pitch) - rowH / 2, Math.max(2, X(n.end) - X(n.start)), rowH, 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    };
    drawNotes(bassN, css('--teal'));
    drawNotes(piano, css('--lav'));
    // carriles de bateria
    if (drumH) {
      const y0 = h - drumH, lane = drumH / 4;
      ctx.globalAlpha = 1;
      ctx.fillStyle = css('--panel-2'); ctx.fillRect(0, y0, w, drumH);
      for (let k = 0; k < 4; k++) {
        ctx.fillStyle = css('--muted'); ctx.fillText(DRUM_NAMES[k], 4, y0 + lane * k + lane * 0.7);
      }
      for (const n of drums) {
        if (n.start < t0 || n.start > t0 + span) continue;
        const on = playing && time >= n.start && time <= n.start + 0.12;
        ctx.fillStyle = css('--peach');
        ctx.globalAlpha = on ? 1 : 0.3 + 0.5 * (n.vel / 127);
        ctx.fillRect(X(n.start), y0 + lane * n.drum + 2, Math.max(3, (0.08 / span) * w), lane - 4);
      }
    }
    ctx.globalAlpha = 1;
    if (this.song) {                                      // cabezal de reproduccion
      ctx.fillStyle = css('--text'); ctx.fillRect(X(time), 0, 2, h);
    }
  }
}

// ---------------------------- Flujo de tokens ----------------------------
export class TokenStream {
  constructor(el) { this.el = el; this.max = 42; }
  clear() { this.el.innerHTML = ''; }
  push(tokens) {
    const frag = document.createDocumentFragment();
    for (const t of tokens) {
      const d = describeToken(t), s = document.createElement('span');
      s.className = `tok tok-${d.kind}`;
      s.textContent = d.label;
      s.title = `token ${t}`;
      frag.appendChild(s);
    }
    this.el.appendChild(frag);
    while (this.el.children.length > this.max) this.el.firstChild.remove();
  }
}

// ---------------------- Probabilidades del siguiente token ----------------------
export function drawProbs(el, top, chosen, label = (t) => describeToken(t).label) {
  if (!top) return;
  const maxP = top[0][1];
  el.innerHTML = top.map(([tok, p, inNucleus]) => `
    <div class="prob ${tok === chosen ? 'chosen' : ''} ${inNucleus ? '' : 'out'}">
      <span class="prob-l">${label(tok)}</span>
      <span class="prob-bar"><i style="width:${(p / maxP) * 100}%"></i></span>
      <span class="prob-v">${(p * 100).toFixed(1)}%</span>
    </div>`).join('');
}

export const drumStateLabel = (s) => (s === 0 ? 'silencio' : DRUM_NAMES.filter((_, i) => s & (1 << i)).join('+')) + ` (${s.toString(2).padStart(4, '0')})`;


// ---------------------------- Rejilla de bateria ----------------------------
export class DrumGrid {
  constructor(el) {
    this.el = el;
    el.innerHTML = DRUM_NAMES.map((n, r) => `<div class="dg-row"><span>${n}</span>${Array.from({ length: 16 }, (_, c) => `<i data-r="${r}" data-c="${c}"></i>`).join('')}</div>`).join('');
    this.cells = [...el.querySelectorAll('i')];
    this.key = '';
  }
  show(states, current = -1) {
    const key = states.join(',') + '|' + current;
    if (key === this.key) return;
    this.key = key;
    for (const c of this.cells) {
      const r = +c.dataset.r, col = +c.dataset.c;
      c.classList.toggle('on', !!(states[col] & (1 << r)));
      c.classList.toggle('now', col === current);
      c.classList.toggle('beat', col % 4 === 0);
    }
  }
}

// ---------------------------- Tocadiscos pixel art ----------------------------
// Se dibuja pixel por pixel en un canvas de 48x48 y el CSS lo agranda con image-rendering: pixelated.
// Como se recalcula cada pixel en cada cuadro, el disco gira "en pixeles" (no es una imagen rotada).
export class PixelDeck {
  constructor(canvas) {
    this.c = canvas; this.N = 48;
    canvas.width = canvas.height = this.N;
    this.ctx = canvas.getContext('2d');
    this.img = this.ctx.createImageData(this.N, this.N);
    this.spin = 0; this.arm = 0; this.last = 0;
    const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    this.P = {
      plinth: hex('#163a4e'), edge: hex('#2a5868'), mat: hex('#081018'),
      g1: hex('#132029'), g2: hex('#1a2b36'), shine: hex('#3f5f6e'),
      peach: hex('#ffb38a'), lav: hex('#b9a6ff'), hole: hex('#08182a'),
      arm: hex('#d8d0ea'), head: hex('#f3ead8'), pivot: hex('#8d82ad'),
    };
  }

  draw(playing, now) {
    if (!this.themed) {                                                    // toma los colores del CSS una vez
      this.themed = true;
      const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
      Object.assign(this.P, {
        plinth: hex(css('--panel-2')), edge: hex(css('--line')),
        peach: hex(css('--peach')), lav: hex(css('--lav')),
      });
    }
    const { N, img, P } = this, d = img.data;
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
    this.last = now;
    if (playing) this.spin += dt * 3.49;                                   // 33 1/3 rpm
    this.arm += ((playing ? 1 : 0) - this.arm) * Math.min(1, dt * 3);      // el brazo entra y sale suave
    const cx = 22, cy = 24, R = 20, TAU = Math.PI * 2;
    const put = (x, y, col) => {
      if (x < 0 || y < 0 || x >= N || y >= N) return;
      const i = (y * N + x) * 4;
      d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = 255;
    };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      if ((x === 0 || x === N - 1) && (y === 0 || y === N - 1)) { d[(y * N + x) * 4 + 3] = 0; continue; }   // esquinas redondeadas
      let col = x === 0 || y === 0 || x === N - 1 || y === N - 1 ? P.edge : P.plinth;
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, r = Math.hypot(dx, dy);
      if (r < R + 1.2) col = P.mat;                                          // plato
      if (r < R) {
        const ang = Math.atan2(dy, dx);
        col = Math.floor(r) % 2 ? P.g1 : P.g2;                               // surcos
        const rel = ((ang + 2.36) % TAU + TAU) % TAU;
        if (r > 8 && r < R - 1 && (rel < 0.22 || Math.abs(rel - Math.PI) < 0.22)) col = P.shine;   // reflejo fijo
        if (r < 7) {                                                         // etiqueta: dos colores que giran
          const a = ((ang - this.spin) % TAU + TAU) % TAU;
          col = a < Math.PI ? P.peach : P.lav;
        }
        if (r < 1.3) col = P.hole;
      }
      put(x, y, col);
    }
    // brazo: pivote arriba a la derecha; la aguja entra al disco cuando suena
    const px = 41, py = 6, L = 28;
    const restA = Math.atan2(28, 3), playA = Math.atan2(26, -9);
    const A = restA + (playA - restA) * this.arm;
    const hx = px + Math.cos(A) * L, hy = py + Math.sin(A) * L;
    for (let k = 0; k <= L; k++) put(Math.round(px + (hx - px) * k / L), Math.round(py + (hy - py) * k / L), P.arm);
    for (let ox = -1; ox <= 1; ox++) for (let oy = 0; oy <= 1; oy++) put(Math.round(hx) + ox, Math.round(hy) + oy, P.head);
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) put(px + ox, py + oy, P.pivot);
    this.ctx.putImageData(img, 0, 0);
  }
}

