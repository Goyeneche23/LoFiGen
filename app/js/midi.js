// midi.js -- Escribe la cancion como archivo .mid (lo mismo que midi.write() de pretty_midi)
const PPQ = 480;

function vlq(n) {
  const bytes = [n & 0x7f];
  while ((n >>= 7)) bytes.unshift((n & 0x7f) | 0x80);
  return bytes;
}

function track(events, name) {
  const data = [0, 0xff, 0x03, name.length, ...[...name].map((c) => c.charCodeAt(0))];
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);
  let last = 0;
  for (const e of events) {
    data.push(...vlq(e.tick - last), ...e.bytes);
    last = e.tick;
  }
  data.push(0, 0xff, 0x2f, 0);
  const len = data.length;
  return [0x4d, 0x54, 0x72, 0x6b, (len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255, ...data];
}

export function songToMidi(song) {
  const bpm = song.params.bpm;
  const tk = (s) => Math.max(0, Math.round((s * bpm / 60) * PPQ));
  const us = Math.round(60000000 / bpm);
  const tempo = track([{ tick: 0, order: 0, bytes: [0xff, 0x51, 0x03, (us >> 16) & 255, (us >> 8) & 255, us & 255] }], 'Tempo');
  const inst = (notes, ch, program, name) => {
    const ev = [{ tick: 0, order: 0, bytes: [0xc0 | ch, program] }];
    for (const n of notes) {
      ev.push({ tick: tk(n.start), order: 2, bytes: [0x90 | ch, n.pitch, Math.max(1, Math.min(127, n.vel | 0))] });
      ev.push({ tick: Math.max(tk(n.end), tk(n.start) + 1), order: 1, bytes: [0x80 | ch, n.pitch, 0] });
    }
    return track(ev, name);
  };
  const tracks = [tempo, inst(song.piano, 0, 4, 'Piano'), inst(song.bass, 1, 33, 'Bass')];
  if (song.drums.length) tracks.push(inst(song.drums, 9, 0, 'Drums'));
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, tracks.length, (PPQ >> 8) & 255, PPQ & 255];
  return new Blob([new Uint8Array([...header, ...tracks.flat()])], { type: 'audio/midi' });
}
