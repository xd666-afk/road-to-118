import { mkdirSync, writeFileSync } from 'node:fs';

const sampleRate = 22_050;
const secondsPerBeat = 60 / 72;
const frames = Math.round(64 * secondsPerBeat * sampleRate);
const mix = new Float32Array(frames);
const tau = Math.PI * 2;

// The final Dm9 and G6 lead back to Am9 when the track loops.
const chords = [
  [45, 52, 55, 59, 60], [41, 48, 52, 55, 57],
  [48, 55, 59, 62, 64], [43, 50, 55, 57, 59],
  [45, 52, 55, 59, 60], [41, 48, 52, 55, 57],
  [38, 45, 53, 57, 64], [43, 50, 55, 57, 59],
];
const phrases = [
  [[0, 64], [2.5, 67], [4.5, 69], [6.75, 71]],
  [[0.5, 69], [2, 67], [4, 64], [6, 60]],
  [[1, 64], [3, 67], [4.75, 74], [6.5, 72]],
  [[0.5, 71], [2.5, 67], [5, 69], [6.75, 62]],
  [[0, 64], [2.5, 67], [4.5, 69], [6.75, 72]],
  [[1, 76], [3, 72], [5.5, 69], [7, 67]],
  [[0.75, 69], [2.5, 65], [4.75, 64], [6.5, 62]],
  [[0.5, 67], [2.75, 71], [4.5, 69], [6.5, 67]],
];

function addNote(beat, midi, length, level, instrument) {
  const frequency = 440 * 2 ** ((midi - 69) / 12);
  const first = Math.round(beat * secondsPerBeat * sampleRate);
  const total = Math.round(length * sampleRate);
  for (let i = 0; i < total; i++) {
    const time = i / sampleRate;
    const phase = tau * frequency * time;
    let value;
    if (instrument === 'pad') {
      const attack = Math.min(1, time / 1.35);
      const release = Math.min(1, (length - time) / 1.9);
      const drift = .92 + .08 * Math.sin(tau * .27 * time + midi);
      value = attack * release * drift * (
        .68 * Math.sin(phase) + .21 * Math.sin(phase * 1.002) + .11 * Math.sin(phase * 2)
      );
    } else {
      const envelope = Math.min(1, time / .028) * Math.min(1, (length - time) / .21) * Math.exp(-time * 2.9);
      value = envelope * (.86 * Math.sin(phase) + .11 * Math.sin(phase * 2) + .03 * Math.sin(phase * 3));
    }
    mix[(first + i) % frames] += level * value;
  }
}

chords.forEach((notes, index) => {
  const beat = index * 8;
  notes.forEach((note, voice) => addNote(beat, note, 8 * secondsPerBeat + 1.5, voice === 0 ? .15 : .078, 'pad'));
  [1.5, 3.5, 5.5, 7.5].forEach((offset, i) => addNote(beat + offset, notes[i % 3] + 12, 1.15, .043, 'pluck'));
  for (const [offset, note] of phrases[index]) {
    addNote(beat + offset, note, 1.72, .155, 'pluck');
    addNote(beat + offset + .75, note, 1.42, .034, 'pluck');
    addNote(beat + offset + 1.5, note, 1.28, .013, 'pluck');
  }
});

let peak = 0;
for (const sample of mix) peak = Math.max(peak, Math.abs(sample));
const wav = Buffer.alloc(44 + frames * 2);
wav.write('RIFF', 0);
wav.writeUInt32LE(wav.length - 8, 4);
wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(sampleRate, 24);
wav.writeUInt32LE(sampleRate * 2, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36);
wav.writeUInt32LE(frames * 2, 40);
const scale = 32767 * .65 / peak;
mix.forEach((sample, i) => wav.writeInt16LE(Math.round(sample * scale), 44 + 2 * i));

const output = new URL('../public/assets/audio/', import.meta.url);
mkdirSync(output, { recursive: true });
writeFileSync(new URL('quiet-orbit.wav', output), wav);
