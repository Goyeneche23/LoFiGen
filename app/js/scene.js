// scene.js -- Fondo pixel art animado (tema "Shinkai"): atardecer azul-rosa, nubes, ciudad,
// un tren que pasa, follaje y lluvia cayendo sobre un estanque.
// Se dibuja a 320x180 y el CSS lo agranda con image-rendering: pixelated.

const W = 320, H = 180;
const HORIZON = 132;     // base de la ciudad
const POND = 141;        // donde empieza el agua

function seeded(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const mix = (a, b, t) => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t));
const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];

function skyColor(y, x) {
  const stops = [[0, [12, 40, 86]], [0.4, [38, 102, 182]], [0.66, [96, 166, 226]], [0.82, [176, 220, 232]], [0.92, [255, 222, 176]], [1, [255, 236, 200]]];
  const t = Math.min(1, y / HORIZON);
  const bands = 22;                                         // pocas bandas + dithering = look pixel
  const q = Math.floor(t * bands + BAYER[y % 4][x % 4] / 16) / bands;
  for (let i = 1; i < stops.length; i++) {
    if (q <= stops[i][0]) return mix(stops[i - 1][1], stops[i][1], (q - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]));
  }
  return stops[stops.length - 1][1];
}

function buildBase() {
  const rnd = seeded(7);
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const img = g.createImageData(W, H), d = img.data;
  const put = (x, y, col) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const i = (y * W + x) * 4; d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = 255; };
  const get = (x, y) => { const i = (y * W + x) * 4; return [d[i], d[i + 1], d[i + 2]]; };

  // 1. cielo
  for (let y = 0; y < POND; y++) for (let x = 0; x < W; x++) put(x, y, skyColor(y, x));

  // 2. nubes: blancas arriba, rosas abajo (iluminadas por el atardecer)
  const clouds = [
    { cx: 236, cy: 62, parts: [[0, 0, 26], [-26, 8, 18], [24, 6, 20], [-8, -16, 18], [14, -12, 16], [40, 14, 12], [-44, 14, 10]] },
    { cx: 70, cy: 44, parts: [[0, 0, 15], [-16, 5, 10], [15, 4, 12], [4, -9, 10]] },
    { cx: 150, cy: 100, parts: [[0, 0, 8], [-14, 2, 6], [14, 2, 7], [28, 3, 5], [-26, 3, 4]] },
  ];
  const tones = [[248, 250, 255], [222, 234, 250], [186, 206, 236], [255, 222, 196], [255, 198, 170]];
  for (const cl of clouds) {
    const top = Math.min(...cl.parts.map(([dx, dy, r]) => cl.cy + dy - r));
    const bot = Math.max(...cl.parts.map(([dx, dy, r]) => cl.cy + dy + r));
    for (let y = Math.max(0, top); y < Math.min(POND, bot); y++) for (let x = 0; x < W; x++) {
      if (!cl.parts.some(([dx, dy, r]) => (x - cl.cx - dx) ** 2 + (y - cl.cy - dy) ** 2 < r * r)) continue;
      const t = (y - top) / (bot - top) + (BAYER[y % 4][x % 4] / 16 - 0.5) * 0.18;
      put(x, y, tones[Math.max(0, Math.min(4, Math.floor(t * 5)))]);
    }
  }

  // 3. estrellas fijas (las que titilan van aparte)
  for (let k = 0; k < 30; k++) put(Math.floor(rnd() * W), Math.floor(rnd() * 40), [180, 200, 255]);

  // 3b. colinas verdes detras de la ciudad
  for (let x = 0; x < W; x++) {
    const top = Math.round(HORIZON - 30 + Math.sin(x * 0.021) * 9 + Math.sin(x * 0.057 + 1.3) * 4);
    for (let y = top; y < POND; y++) put(x, y, (y - top) < 2 ? [84, 150, 118] : [46, 104, 96]);
  }

  // 4. ciudad en silueta con ventanas
  const windows = [];
  let x = 0;
  while (x < W) {
    const w = 6 + Math.floor(rnd() * 14), h = 8 + Math.floor(rnd() * (x > 120 && x < 200 ? 42 : 26));
    const col = rnd() < 0.5 ? [22, 50, 82] : [28, 60, 94];
    for (let yy = HORIZON - h; yy < POND; yy++) for (let xx = x; xx < x + w; xx++) put(xx, yy, col);
    for (let yy = HORIZON - h + 2; yy < HORIZON - 1; yy += 3) for (let xx = x + 1; xx < x + w - 1; xx += 2) {
      if (rnd() < 0.18) { put(xx, yy, [255, 212, 140]); windows.push([xx, yy]); }
    }
    x += w + (rnd() < 0.3 ? 1 : 0);
  }

  // 5. via del tren elevada
  for (let xx = 0; xx < W; xx++) { put(xx, 127, [10, 18, 44]); put(xx, 128, [14, 24, 56]); }
  for (let xx = 6; xx < W; xx += 34) for (let yy = 129; yy < POND; yy++) { put(xx, yy, [10, 18, 44]); put(xx + 1, yy, [10, 18, 44]); }

  // 6. estanque: reflejo del cielo, mas oscuro, con lineas de brillo
  for (let y = POND; y < H; y++) for (let x2 = 0; x2 < W; x2++) {
    const src = Math.max(0, 2 * POND - y - 1);
    const s = get(x2, Math.min(POND - 1, src));
    let c2 = mix(s, [8, 40, 44], 0.55);
    if ((y + Math.floor(x2 / 9)) % 7 === 0 && rnd() < 0.5) c2 = mix(c2, [255, 220, 230], 0.25);
    put(x2, y, c2);
  }
  for (let xx = 0; xx < W; xx++) put(xx, POND, [40, 70, 120]);

  // 7. follaje (esquinas de arriba y arbustos en la orilla), verde oscuro tipo "jardin de las palabras"
  const greens = [[10, 40, 34], [18, 68, 50], [34, 106, 62], [78, 156, 80], [150, 210, 112]];   // la ultima = hoja con sol
  const blob = (cx, cy, r) => {
    for (let y = cy - r; y <= cy + r; y++) for (let x2 = cx - r; x2 <= cx + r; x2++) {
      const dd = Math.hypot(x2 - cx, y - cy) / r;
      if (dd > 1 || y < 0 || y >= H || x2 < 0 || x2 >= W) continue;
      const light = 1 - (y - (cy - r)) / (2 * r) - dd * 0.3 + (BAYER[y % 4][x2 % 4] / 16 - 0.5) * 0.35;
      put(x2, y, greens[Math.max(0, Math.min(4, Math.floor(light * 4.3)))]);
    }
  };
  for (let k = 0; k < 24; k++) blob(Math.floor(rnd() * 75) - 12, Math.floor(rnd() * 46) - 12, 10 + Math.floor(rnd() * 15));
  for (let k = 0; k < 24; k++) blob(W - Math.floor(rnd() * 75) + 12, Math.floor(rnd() * 46) - 12, 10 + Math.floor(rnd() * 15));
  for (let k = 0; k < 14; k++) {                                   // ramas que cuelgan
    const vx = rnd() < 0.5 ? Math.floor(rnd() * 70) : W - Math.floor(rnd() * 70), len = 12 + Math.floor(rnd() * 30);
    for (let y = 18; y < 18 + len; y += 2) blob(vx + Math.round(Math.sin(y * 0.3) * 2), y, 2 + (rnd() < 0.4 ? 1 : 0));
  }
  for (let k = 0; k < 34; k++) blob(Math.floor(rnd() * W), POND - 2 + Math.floor(rnd() * 4), 3 + Math.floor(rnd() * 6));
  for (let x2 = 0; x2 < W; x2 += 1 + Math.floor(rnd() * 2)) {     // pasto en la orilla de enfrente
    const h2 = 2 + Math.floor(rnd() * 5);
    for (let y = H - h2; y < H; y++) put(x2, y, y === H - h2 ? greens[3] : greens[1]);
  }

  g.putImageData(img, 0, 0);
  return { canvas: c, windows };
}

export function createScene(canvas) {
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const base = buildBase();
  const rnd = seeded(99);
  const stars = Array.from({ length: 18 }, () => ({ x: Math.floor(rnd() * W), y: Math.floor(rnd() * 46), p: rnd() * 6 }));
  const drops = Array.from({ length: 170 }, () => ({ x: rnd() * (W + 40), y: rnd() * H, v: 3 + rnd() * 2.5, l: 3 + Math.floor(rnd() * 3) }));
  const ripples = [];
  const flick = base.windows.filter(() => rnd() < 0.15);
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let raf = 0, last = 0, t0 = performance.now();

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (now - last < 33) return;                          // ~30 fps es suficiente para pixel art
    last = now;
    const t = (now - t0) / 1000;
    ctx.drawImage(base.canvas, 0, 0);

    for (const s of stars) {                              // estrellas que titilan
      const a = 0.35 + 0.65 * Math.max(0, Math.sin(t * 1.3 + s.p));
      ctx.fillStyle = `rgba(220,232,255,${a.toFixed(2)})`;
      ctx.fillRect(s.x, s.y, 1, 1);
    }
    for (const [i, w] of flick.entries()) {               // algunas ventanas se apagan y prenden
      if (Math.sin(t * 0.7 + i * 1.7) > 0.6) { ctx.fillStyle = '#1c2c62'; ctx.fillRect(w[0], w[1], 1, 1); }
    }

    // tren: pasa cada 22 s, tarda 7 s en cruzar
    const ph = t % 22;
    if (ph < 7) {
      const tx = -110 + (ph / 7) * (W + 220);
      ctx.fillStyle = '#16244f'; ctx.fillRect(Math.round(tx), 119, 104, 8);
      ctx.fillStyle = '#0c1636'; ctx.fillRect(Math.round(tx), 126, 104, 1);
      ctx.fillStyle = '#ffe2a6';
      for (let k = 3; k < 100; k += 5) if (k % 35 > 2) ctx.fillRect(Math.round(tx) + k, 121, 3, 2);
      ctx.fillStyle = '#fff3c9'; ctx.fillRect(Math.round(tx) + 103, 122, 1, 2);
    }

    if (!reduce) {
      ctx.fillStyle = 'rgba(210,236,240,0.5)';            // lluvia
      for (const d of drops) {
        for (let k = 0; k < d.l; k++) ctx.fillRect(Math.round(d.x - k * 0.35), Math.round(d.y - k), 1, 1);
        d.y += d.v; d.x -= d.v * 0.35;
        if (d.y > POND + 2 + (d.x % 30)) {
          if (d.y < H) ripples.push({ x: d.x, y: d.y, r: 0 });
          d.y = -rnd() * 30; d.x = rnd() * (W + 40);
        }
      }
      for (let i = ripples.length - 1; i >= 0; i--) {     // ondas en el agua
        const r = ripples[i];
        r.r += 0.35;
        if (r.r > 6) { ripples.splice(i, 1); continue; }
        ctx.fillStyle = `rgba(210,228,255,${(0.5 * (1 - r.r / 6)).toFixed(2)})`;
        const rx = Math.round(r.r), ry = Math.max(1, Math.round(r.r / 3));
        ctx.fillRect(Math.round(r.x - rx), Math.round(r.y), 1, 1); ctx.fillRect(Math.round(r.x + rx), Math.round(r.y), 1, 1);
        ctx.fillRect(Math.round(r.x - rx / 2), Math.round(r.y - ry), rx || 1, 1); ctx.fillRect(Math.round(r.x - rx / 2), Math.round(r.y + ry), rx || 1, 1);
      }
    }
  }

  return {
    start() { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } },
    stop() { cancelAnimationFrame(raf); raf = 0; },
  };
}
