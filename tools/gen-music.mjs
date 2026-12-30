// Synthesises the original looping soundtrack for "Close the Elevator" and
// inlines it into the bundle.
//
//   node tools/gen-music.mjs
//
// Nothing is downloaded and nothing is sampled: every sound below is built
// from oscillators and periodic noise in plain JavaScript, so the loop is
// original to this game and reproducible from this file alone.
//
// The track is a 21.3 second PS1-era horror loop in D minor (8 bars at 90 BPM):
// a pulsing low bass, a slow minor pad, a music-box melody with a dotted-eighth
// echo, a heartbeat thump, distant clanks and a thin high whine. Every tail
// (echo, release, noise) wraps around the loop point, so the seam is silent.
//
// Why the music is inlined as text rather than shipped as a file:
//
// The platform rules forbid fetch() and XMLHttpRequest, and the validation
// sweep greps for them -- so the usual "fetch the .ogg, hand the ArrayBuffer to
// decodeAudioData" route is out. An <audio> element plus
// createMediaElementSource would avoid fetch, but that path has a long history
// of returning silence on iOS. So the bytes travel inside the JS bundle and are
// decoded to an AudioBuffer in code -- the exact path measured working in the
// Minit SDK templates.
//
// G.711 mu-law halves 16-bit PCM. On a synth loop at 16 kHz its quantisation
// noise is part of the lo-fi PS1 character and keeps the base64 payload around
// half a megabyte.
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_RATE = 16000;
const PEAK = 0.74;          // headroom for the sound effects mixed over the top

const BPM = 90;
const BARS = 8;
const BEAT = 60 / BPM;
const BAR = BEAT * 4;
const DURATION = BARS * BAR;             // 21.333 s
const N = Math.round(DURATION * OUT_RATE);
const TAU = Math.PI * 2;

/* ---- deterministic noise ------------------------------------------------ */
function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Noise that is exactly periodic over the loop: a sum of sine partials placed
 * on multiples of 1/DURATION with random phases. No seam, no crossfade.
 */
function periodicNoise({ count, fMin, fMax, seed }) {
  const rnd = makeRng(seed);
  const partials = [];
  for (let i = 0; i < count; i++) {
    const kMin = Math.ceil(fMin * DURATION);
    const kMax = Math.floor(fMax * DURATION);
    const k = kMin + Math.floor(rnd() * (kMax - kMin + 1));
    partials.push({ f: k / DURATION, phase: rnd() * TAU, amp: 0.6 + rnd() * 0.8 });
  }
  const norm = 1 / Math.sqrt(partials.length);
  const data = new Float32Array(N);
  for (const p of partials) {
    const w = TAU * p.f / OUT_RATE;
    for (let i = 0; i < N; i++) data[i] += p.amp * Math.sin(w * i + p.phase);
  }
  for (let i = 0; i < N; i++) data[i] *= norm;
  return data;
}

/* ---- mixing helpers ----------------------------------------------------- */
const out = new Float32Array(N);       // dry mix
const leadSend = new Float32Array(N);  // goes through the echo unit

const idx = (t) => ((Math.round(t * OUT_RATE) % N) + N) % N;
const midi = (n) => 440 * 2 ** ((n - 69) / 12);

function addTo(buffer, start, samples, amp = 1) {
  let p = idx(start);
  for (let i = 0; i < samples.length; i++) {
    buffer[p] += samples[i] * amp;
    p++;
    if (p === N) p = 0;                  // wrap: tails fold back over the seam
  }
}

/** A warm band-limited saw/square by additive synthesis (harmonics roll off). */
function additive(freq, t, { harmonics = 8, odd = false, rolloff = 1 } = {}) {
  let s = 0;
  for (let h = 1; h <= harmonics; h += odd ? 2 : 1) {
    if (freq * h > 6500) break;
    s += Math.sin(TAU * freq * h * t) / (h ** rolloff);
  }
  return s;
}

/* ---- 1. sub drone ------------------------------------------------------- */
{
  const lfo1 = (i) => 0.72 + 0.28 * Math.sin((TAU * 2 * i) / N);
  const lfo2 = (i) => 0.78 + 0.22 * Math.sin((TAU * 3 * i) / N + 1.1);
  for (let i = 0; i < N; i++) {
    const t = i / OUT_RATE;
    const wobble = 1 + 0.0016 * Math.sin((TAU * 4 * i) / N);
    out[i] += 0.105 * lfo1(i) * Math.sin(TAU * 73.416 * wobble * t);
    out[i] += 0.038 * lfo2(i) * Math.sin(TAU * 110.0 * t + 0.6);
    out[i] += 0.026 * lfo1(i) * Math.sin(TAU * 146.83 * t + 0.2);
  }
  const rumble = periodicNoise({ count: 90, fMin: 28, fMax: 180, seed: 7 });
  for (let i = 0; i < N; i++) {
    out[i] += 0.05 * rumble[i] * (0.65 + 0.35 * Math.sin((TAU * 2 * i) / N + 0.8));
  }
}

/* ---- 2. pad chords ------------------------------------------------------ */
{
  // [startBar, bars, midi notes]
  const chords = [
    [0, 2, [50, 57, 62]],          // Dm
    [2, 1, [46, 53, 58]],          // Bb
    [3, 1, [51, 58, 63]],          // Eb
    [4, 2, [50, 57, 62, 65]],      // Dm
    [6, 1, [43, 50, 55, 58]],      // Gm
    [7, 1, [45, 52, 57, 61]],      // A (leading tone pulls back to D)
  ];
  for (const [startBar, bars, notes] of chords) {
    const start = startBar * BAR - 0.18;
    const dur = bars * BAR + 0.75;
    const len = Math.round(dur * OUT_RATE);
    for (const note of notes) {
      for (const detune of [-0.0035, 0.0035]) {
        const f = midi(note) * (1 + detune);
        const buf = new Float32Array(len);
        for (let i = 0; i < len; i++) {
          const t = i / OUT_RATE;
          let env = 1;
          const a = Math.min(1, t / 0.85);
          env = a * a * (3 - 2 * a);                         // smooth swell in
          if (t > dur - 0.75) {
            const r = Math.max(0, 1 - (t - (dur - 0.75)) / 0.72);
            env *= r * r;
          }
          const trem = 0.82 + 0.18 * Math.sin(TAU * 0.42 * t + note);
          buf[i] = env * trem * additive(f, t, { harmonics: 7, rolloff: 1.35 });
        }
        addTo(out, start, buf, 0.0155);
      }
    }
  }
}

/* ---- 3. pulsing bass ---------------------------------------------------- */
{
  const roots = [38, 38, 46, 39, 38, 38, 43, 45];   // D D Bb Eb D D G A
  // eighth-note grid in each bar: a limping 1-2-3 heartbeat
  const hits = [[0, 1.0, 0], [2, 0.72, 0], [3, 0.62, 0], [5, 0.8, 0], [6, 0.66, 12]];
  for (let b = 0; b < BARS; b++) {
    for (const [step, vel, octave] of hits) {
      const start = b * BAR + step * 0.5 * BEAT;
      const note = roots[b] + octave;
      const f = midi(note);
      const dur = 0.30;
      const len = Math.round(dur * OUT_RATE);
      const buf = new Float32Array(len);
      let phase = 0;
      for (let i = 0; i < len; i++) {
        const t = i / OUT_RATE;
        const env = Math.min(1, t / 0.006) * Math.exp(-t * 7.5) * Math.min(1, (dur - t) / 0.03);
        let s = 0;
        for (let h = 1; h <= 7; h++) {
          if (f * h > 900) break;
          phase = TAU * f * t;                               // stateless: always loop-safe
          const roll = 1 / h ** 1.15;
          s += (h % 2 ? 1 : 0.55) * roll * Math.sin(phase * h);
        }
        buf[i] = env * s;
      }
      addTo(out, start, buf, 0.135 * vel);
      addTo(leadSend, start, buf, 0.008 * vel);
    }
  }
}

/* ---- 4. music-box melody (FM bells) ------------------------------------- */
{
  // [startBeat, midi, durationBeats]
  const melody = [
    // bars 1-2 (Dm)
    [0, 74, 1.4], [1.5, 77, 0.5], [2, 76, 1], [3, 74, 1], [4, 69, 1.4], [5.5, 72, 0.5], [6, 70, 1], [7, 69, 1.2],
    // bars 3-4 (Bb, Eb)
    [8, 70, 1], [9, 74, 1], [10, 77, 1.4], [11.5, 76, 0.5], [12, 75, 1.4], [13.5, 79, 0.5], [14, 77, 1], [15, 75, 1.2],
    // bars 5-6 (Dm)
    [16, 74, 1.4], [17.5, 77, 0.5], [18, 81, 1], [19, 79, 1], [20, 77, 1], [21, 76, 1], [22, 74, 1.9],
    // bars 7-8 (Gm, A) -> wraps into bar 1
    [24, 67, 1], [25, 70, 1], [26, 74, 1.4], [27.5, 72, 0.5], [28, 73, 1.6], [29.75, 76, 0.75], [30.5, 69, 1.5],
  ];
  const bell = (f, dur, amp, bright) => {
    const len = Math.round(dur * OUT_RATE);
    const buf = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / OUT_RATE;
      const env = Math.min(1, t / 0.003) * Math.exp(-t * (2.6 / (dur * 0.55))) *
        Math.min(1, (dur - t) / 0.04);
      // slow, loop-periodic vibrato-free wobble of the modulator
      const index = bright * Math.exp(-t * 5.5) + 0.12;
      const mod = Math.sin(TAU * f * 3.007 * t) * index;
      const body = Math.sin(TAU * f * t + mod);
      const glass = 0.22 * Math.sin(TAU * f * 4.0 * t) * Math.exp(-t * 13);
      buf[i] = env * (body + glass);
    }
    return buf;
  };
  for (const [startBeat, note, beats] of melody) {
    const start = startBeat * BEAT;
    const f = midi(note);
    const dur = Math.max(0.55, beats * BEAT + 0.75);
    const buf = bell(f, dur, 1, 1.7);
    addTo(out, start, buf, 0.135);
    addTo(leadSend, start, buf, 0.12);
    // quiet lower-octave shadow for a music-box body
    addTo(out, start, bell(f / 2, dur, 1, 0.7), 0.05);
    addTo(leadSend, start, bell(f / 2, dur, 1, 0.7), 0.025);
  }
}

/* ---- 5. echo (dotted eighth, wrapped around the loop) ------------------- */
{
  const delay = Math.round(0.75 * BEAT * OUT_RATE);       // 0.5 s
  const taps = [[1, 0.34], [2, 0.17], [3, 0.085], [4, 0.04]];
  for (const [k, gain] of taps) {
    const shift = (delay * k) % N;
    for (let i = 0; i < N; i++) {
      const j = i + shift;                                // delayed copy wraps
      out[j >= N ? j - N : j] += leadSend[i] * gain;
    }
  }
}

/* ---- 6. heartbeat, ticks, clank, whine ---------------------------------- */
{
  const thump = (f0, f1, dur, tau) => {
    const len = Math.round(dur * OUT_RATE);
    const buf = new Float32Array(len);
    let phase = 0;
    for (let i = 0; i < len; i++) {
      const t = i / OUT_RATE;
      const f = f1 + (f0 - f1) * Math.exp(-t * 16);
      phase += TAU * f / OUT_RATE;
      buf[i] = Math.sin(phase) * Math.min(1, t / 0.004) * Math.exp(-t / tau) *
        Math.min(1, (dur - t) / 0.02);
    }
    return buf;
  };
  const lub = thump(96, 43, 0.34, 0.085);
  const dub = thump(80, 38, 0.28, 0.065);
  for (let b = 0; b < BARS; b++) {
    const base = b * BAR;
    addTo(out, base + 0 * BEAT, lub, 0.30);
    addTo(out, base + 0.30 * BEAT, dub, 0.18);
    addTo(out, base + 2.5 * BEAT, lub, 0.25);
    addTo(out, base + 2.80 * BEAT, dub, 0.15);
  }

  // quiet eighth-note ticks, like a dying fluorescent tube
  const tickNoise = periodicNoise({ count: 220, fMin: 2400, fMax: 6200, seed: 21 });
  const tick = new Float32Array(Math.round(0.05 * OUT_RATE));
  const seedRnd = makeRng(99);
  for (let i = 0; i < tick.length; i++) {
    const t = i / OUT_RATE;
    tick[i] = (seedRnd() * 2 - 1) * Math.exp(-t * 95) * (i % 3 === 0 ? 1 : 0.7);
  }
  for (let b = 0; b < BARS; b++) {
    for (let s = 0; s < 8; s++) {
      const accent = s % 2 === 1 ? 1 : 0.45;
      const start = b * BAR + s * 0.5 * BEAT;
      addTo(out, start, tick, 0.032 * accent);
    }
  }
  // hiss bed
  for (let i = 0; i < N; i++) out[i] += 0.011 * tickNoise[i];

  // distant metal clank every two bars, fed through the echo
  const clank = new Float32Array(Math.round(1.4 * OUT_RATE));
  for (const [f, amp, tau] of [[466, 0.5, 0.30], [742, 0.35, 0.22], [1187, 0.26, 0.14], [1733, 0.16, 0.09]]) {
    for (let i = 0; i < clank.length; i++) {
      const t = i / OUT_RATE;
      clank[i] += amp * Math.sin(TAU * f * t + f) * Math.exp(-t / tau) * Math.min(1, t / 0.002);
    }
  }
  for (let b = 1; b < BARS; b += 2) {
    const start = b * BAR + 1.75 * BEAT;
    addTo(out, start, clank, 0.042);
    addTo(leadSend, start, clank, 0.05);
  }

  // high, thin whine swelling twice per loop
  for (let i = 0; i < N; i++) {
    const ph = (TAU * 6 * i) / N;
    const swell1 = Math.max(0, Math.sin(ph - 0.4)) ** 6;
    const swell2 = Math.max(0, Math.sin(ph - 0.4 + Math.PI)) ** 6;
    const env = swell1 + swell2;
    const t = i / OUT_RATE;
    const vib = 1 + 0.004 * Math.sin((TAU * 107 * i) / N);
    const tone =
      Math.sin(TAU * 1174.66 * vib * t) +
      0.7 * Math.sin(TAU * 1244.51 * vib * t + 0.7) +
      0.35 * Math.sin(TAU * 2349.3 * t + 0.2);
    out[i] += 0.013 * env * tone;
  }
}

/* ---- master: circular filters, saturation, normalise -------------------- */
function circularOnePole(data, cut, highpass = false) {
  const k = 1 - Math.exp(-TAU * cut / OUT_RATE);
  const y = new Float32Array(N);
  let s = 0;
  // two passes around the loop so the filter state is settled at sample 0
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < N; i++) {
      s += k * (data[i] - s);
      y[i] = highpass ? data[i] - s : s;
    }
  }
  return y;
}
// remove DC / subsonics, then roll off the extreme top for a warm tape feel
let mixed = circularOnePole(out, 26, true);
mixed = circularOnePole(mixed, 5600, false);

let peak = 0;
for (const v of mixed) peak = Math.max(peak, Math.abs(v));
const drive = 1.25 / Math.max(peak, 1e-6);              // soft saturation into the limiter
let peak2 = 0;
for (let i = 0; i < N; i++) {
  mixed[i] = Math.tanh(mixed[i] * drive * 0.82);
  peak2 = Math.max(peak2, Math.abs(mixed[i]));
}
const gain = PEAK / peak2;
for (let i = 0; i < N; i++) mixed[i] *= gain;

/* ---- loop seam + loudness report ---------------------------------------- */
const steps = [];
for (let i = 1; i < N; i++) steps.push(Math.abs(mixed[i] - mixed[i - 1]));
steps.sort((a, b) => a - b);
const p95 = steps[Math.floor(steps.length * 0.95)];
const seam = Math.abs(mixed[N - 1] - mixed[0]);
let sumSq = 0;
for (const v of mixed) sumSq += v * v;
const rms = Math.sqrt(sumSq / N);
console.log(`  track: ${BARS} bars at ${BPM} BPM, ${DURATION.toFixed(2)}s, peak ${PEAK}`);
console.log(`  rms ${rms.toFixed(3)}, loop seam ${seam.toFixed(4)} vs p95 adjacent step ${p95.toFixed(4)} -> ` +
  (seam <= p95 ? 'continuous' : 'AUDIBLE SEAM'));

/* ---- G.711 mu-law encode (mirrored by muLawDecode in src/audio.js) ------ */
function muLawEncode(sample) {
  const BIAS = 0x84, CLIP = 32635;
  let s = Math.max(-32768, Math.min(32767, Math.round(sample * 32767)));
  let sign = (s >> 8) & 0x80;
  if (sign) s = -s;
  if (s > CLIP) s = CLIP;
  s += BIAS;
  let exponent = 7;
  for (let mask = 0x4000; (s & mask) === 0 && exponent > 0; exponent--, mask >>= 1);
  const mantissa = (s >> (exponent + 3)) & 0x0f;
  return ~(sign | (exponent << 4) | mantissa) & 0xff;
}
function muLawDecode(u) {
  u = ~u & 0xff;
  const sign = u & 0x80, exponent = (u >> 4) & 0x07, mantissa = u & 0x0f;
  const s = (((mantissa << 3) + 0x84) << exponent) - 0x84;
  return (sign ? -s : s) / 32768;
}

const encoded = Buffer.alloc(N);
for (let i = 0; i < N; i++) encoded[i] = muLawEncode(mixed[i]);

let err = 0;
for (let i = 0; i < N; i++) { const d = muLawDecode(encoded[i]) - mixed[i]; err += d * d; }
const rmsErr = Math.sqrt(err / N);
const snr = 20 * Math.log10(rms / rmsErr);
console.log(`  mu-law round trip: ${snr.toFixed(1)} dB SNR`);

const b64 = encoded.toString('base64');
await mkdir(join(ROOT, 'src/assets'), { recursive: true });
await writeFile(join(ROOT, 'src/assets/music.js'),
  `// GENERATED by tools/gen-music.mjs -- do not edit by hand.\n` +
  `// Original loop synthesised for "Close the Elevator" (no samples, no third-party audio).\n` +
  `// Mono ${OUT_RATE} Hz, G.711 mu-law, decoded by muLawDecode() in ../audio.js.\n` +
  `export const MUSIC_RATE = ${OUT_RATE};\n` +
  `export const MUSIC_MULAW_BASE64 =\n  '${b64}';\n`);

console.log(`  wrote src/assets/music.js - mono ${OUT_RATE} Hz, ${DURATION.toFixed(1)}s, ` +
  `${(b64.length / 1024).toFixed(0)} KB of base64 (${(encoded.length / 1024).toFixed(0)} KB decoded)`);
