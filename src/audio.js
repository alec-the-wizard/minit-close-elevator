/* ==========================================================================
   Audio.

   Everything the game makes noise with lives here, on one AudioContext:

     * the original music loop, decoded from the mu-law bytes the build
       inlined (tools/gen-music.mjs); and
     * every effect, synthesised on the spot -- elevator bell, door hiss and
       slam, monster growls, heartbeat, the descent rumble, a cabin hum bed.

   Two buses hang off the master gain so the `sound` and `music` config values
   can be honoured independently: turning music off still leaves the effects,
   and turning sound off still leaves the music.

   The Minit app repairs its audio in index.html; what this file owns is never
   starting before a gesture has unlocked the context, and registering the
   context with the SDK so it suspends and resumes with the page.
   ========================================================================== */
import { registerAudioContext } from '@minit-games/sdk';
import { MUSIC_RATE, MUSIC_MULAW_BASE64 } from './assets/music.js';

/** G.711 mu-law. Mirrors muLawEncode() in tools/gen-music.mjs. */
function muLawDecode(u) {
	u = ~u & 0xff;
	const sign = u & 0x80, exponent = (u >> 4) & 0x07, mantissa = u & 0x0f;
	const s = (((mantissa << 3) + 0x84) << exponent) - 0x84;
	return (sign ? -s : s) / 32768;
}

export function createAudio({ sound = true, music = true } = {}) {
	const Ctx = window.AudioContext || window.webkitAudioContext;
	if (!Ctx) { return nullAudio(); }

	const ctx = new Ctx();
	registerAudioContext(ctx);

	const master = ctx.createGain();
	master.gain.value = 1;
	master.connect(ctx.destination);

	const sfxBus = ctx.createGain();
	sfxBus.gain.value = sound ? 0.85 : 0;
	sfxBus.connect(master);

	const musicBus = ctx.createGain();
	musicBus.gain.value = 0;
	musicBus.connect(master);

	/* ---- music buffer ---------------------------------------------------- */
	const bytes = atob(MUSIC_MULAW_BASE64);
	const musicBuffer = ctx.createBuffer(1, bytes.length, MUSIC_RATE);
	const musicData = musicBuffer.getChannelData(0);
	for (let i = 0; i < bytes.length; i++) musicData[i] = muLawDecode(bytes.charCodeAt(i));

	/* ---- reusable noise -------------------------------------------------- */
	const noiseBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 1.5), ctx.sampleRate);
	{
		const d = noiseBuffer.getChannelData(0);
		let s = 22222;
		for (let i = 0; i < d.length; i++) {
			s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
			d[i] = (s / 4294967296) * 2 - 1;
		}
	}

	/* ---- ambient hum + descent rumble (looping beds) ---------------------- */
	function makeHumBuffer() {
		const len = ctx.sampleRate * 4;
		const buf = ctx.createBuffer(1, len, ctx.sampleRate);
		const d = buf.getChannelData(0);
		const F = ctx.sampleRate;
		for (let i = 0; i < len; i++) {
			const t = i / F;
			const lfo = 0.78 + 0.22 * Math.sin((2 * Math.PI * t) / 4);
			d[i] = lfo * (
				0.42 * Math.sin(2 * Math.PI * 55 * t) +
				0.2 * Math.sin(2 * Math.PI * 110 * t) +
				0.09 * Math.sin(2 * Math.PI * 165 * t + 0.8) +
				0.05 * Math.sin(2 * Math.PI * 330 * t + 0.3) * (0.5 + 0.5 * Math.sin((2 * Math.PI * 2 * t) / 4))
			);
		}
		return buf;
	}
	let humSource = null, humGain = null, humBuffer = null;
	let rumbleSource = null, rumbleGain = null, rumbleStopTimer = 0;
	let wantHum = false;

	function startHum() {
		if (humSource || !wantHum || ctx.state !== 'running') return;
		humBuffer = humBuffer || makeHumBuffer();
		humSource = ctx.createBufferSource();
		humSource.buffer = humBuffer;
		humSource.loop = true;
		humGain = ctx.createGain();
		humGain.gain.value = 0;
		humSource.connect(humGain);
		humGain.connect(sfxBus);
		humSource.start();
		humGain.gain.linearRampToValueAtTime(0.22, ctx.currentTime + 0.6);
	}

	function startRumble() {
		if (ctx.state !== 'running') return;
		if (!rumbleSource) {
			rumbleSource = ctx.createBufferSource();
			rumbleSource.buffer = noiseBuffer;
			rumbleSource.loop = true;
			const lp = ctx.createBiquadFilter();
			lp.type = 'lowpass';
			lp.frequency.value = 130;
			lp.Q.value = 0.8;
			rumbleGain = ctx.createGain();
			rumbleGain.gain.value = 0;
			rumbleSource.connect(lp);
			lp.connect(rumbleGain);
			rumbleGain.connect(sfxBus);
			rumbleSource.start();
		}
		clearTimeout(rumbleStopTimer);
		const t = ctx.currentTime;
		rumbleGain.gain.cancelScheduledValues(t);
		rumbleGain.gain.setValueAtTime(Math.max(0.0001, rumbleGain.gain.value), t);
		rumbleGain.gain.linearRampToValueAtTime(0.55, t + 0.18);
		rumbleStopTimer = setTimeout(() => {
			if (!rumbleGain) return;
			const now = ctx.currentTime;
			rumbleGain.gain.cancelScheduledValues(now);
			rumbleGain.gain.setValueAtTime(Math.max(0.0001, rumbleGain.gain.value), now);
			rumbleGain.gain.linearRampToValueAtTime(0.0001, now + 0.3);
		}, 1150);
	}

	/* ---- unlocking ------------------------------------------------------- */
	let musicSource = null;
	let wantMusic = music;
	let unlocked = false;

	async function unlock() {
		if (ctx.state !== 'running') {
			try { await ctx.resume(); } catch { /* refused outside a gesture; retried on the next one */ }
		}
		if (ctx.state === 'running' && !unlocked) {
			unlocked = true;
			if (wantMusic) { startMusic(); }
			wantHum = true;
			startHum();
		}
		return unlocked;
	}

	function startMusic() {
		if (musicSource || !wantMusic || ctx.state !== 'running') { return; }
		musicSource = ctx.createBufferSource();
		musicSource.buffer = musicBuffer;
		musicSource.loop = true;
		musicSource.connect(musicBus);
		musicSource.start();
		musicBus.gain.cancelScheduledValues(ctx.currentTime);
		musicBus.gain.setValueAtTime(0, ctx.currentTime);
		musicBus.gain.linearRampToValueAtTime(0.62, ctx.currentTime + 0.9);
	}

	function stopMusic() {
		if (!musicSource) { return; }
		const source = musicSource;
		musicSource = null;
		musicBus.gain.cancelScheduledValues(ctx.currentTime);
		musicBus.gain.setValueAtTime(musicBus.gain.value, ctx.currentTime);
		musicBus.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.4);
		try { source.stop(ctx.currentTime + 0.5); } catch { /* already stopped */ }
	}

	/* ---- synth primitives ------------------------------------------------ */
	function tone({ type = 'sine', from, to = from, dur = 0.2, peak = 0.3, delay = 0, attack = 0.006, curve = 'exp' }) {
		if (ctx.state !== 'running') return;
		const t = ctx.currentTime + delay;
		const osc = ctx.createOscillator();
		const g = ctx.createGain();
		osc.type = type;
		osc.frequency.setValueAtTime(from, t);
		if (to !== from) {
			if (curve === 'exp') osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t + dur);
			else osc.frequency.linearRampToValueAtTime(to, t + dur);
		}
		g.gain.setValueAtTime(0.0001, t);
		g.gain.linearRampToValueAtTime(peak, t + attack);
		g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
		osc.connect(g);
		g.connect(sfxBus);
		osc.start(t);
		osc.stop(t + dur + 0.03);
	}

	function noise({ dur = 0.2, peak = 0.3, delay = 0, type = 'bandpass', freq = 800, freqTo = null, q = 1.0, attack = 0.004 }) {
		if (ctx.state !== 'running') return;
		const t = ctx.currentTime + delay;
		const src = ctx.createBufferSource();
		src.buffer = noiseBuffer;
		const f = ctx.createBiquadFilter();
		f.type = type;
		f.frequency.setValueAtTime(freq, t);
		if (freqTo !== null) f.frequency.exponentialRampToValueAtTime(Math.max(20, freqTo), t + dur);
		f.Q.value = q;
		const g = ctx.createGain();
		g.gain.setValueAtTime(0.0001, t);
		g.gain.linearRampToValueAtTime(peak, t + attack);
		g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
		src.connect(f);
		f.connect(g);
		g.connect(sfxBus);
		src.start(t, Math.random() * 0.5);
		src.stop(t + dur + 0.03);
	}

	function tremoloGrowl(from, to, dur, peak) {
		if (ctx.state !== 'running') return;
		const t = ctx.currentTime;
		const osc = ctx.createOscillator();
		osc.type = 'sawtooth';
		osc.frequency.setValueAtTime(from, t);
		osc.frequency.exponentialRampToValueAtTime(to, t + dur);
		const lfo = ctx.createOscillator();
		lfo.frequency.value = 23;
		const lfoGain = ctx.createGain();
		lfoGain.gain.value = 0.35;
		const g = ctx.createGain();
		g.gain.setValueAtTime(0.0001, t);
		g.gain.linearRampToValueAtTime(peak, t + 0.06);
		g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
		const lp = ctx.createBiquadFilter();
		lp.type = 'lowpass';
		lp.frequency.value = 420;
		lfo.connect(lfoGain);
		lfoGain.connect(g.gain);
		osc.connect(lp);
		lp.connect(g);
		g.connect(sfxBus);
		osc.start(t); lfo.start(t);
		osc.stop(t + dur + 0.03); lfo.stop(t + dur + 0.03);
	}

	return {
		context: ctx,
		unlock,

		/** Big red button: a mechanical clunk. */
		button() {
			tone({ type: 'square', from: 210, to: 90, dur: 0.1, peak: 0.22 });
			noise({ dur: 0.07, peak: 0.25, type: 'bandpass', freq: 1800, q: 2 });
		},

		/** Tried to close while the tutorial still needs its two people. */
		locked() {
			tone({ type: 'square', from: 118, to: 104, dur: 0.12, peak: 0.12 });
			tone({ type: 'square', from: 110, to: 96, dur: 0.14, peak: 0.11, delay: 0.13 });
		},

		/** Doors sliding shut: pneumatic hiss + servo whine. */
		doorClose() {
			noise({ dur: 0.42, peak: 0.24, type: 'highpass', freq: 900, freqTo: 2200 });
			tone({ type: 'sawtooth', from: 96, to: 58, dur: 0.42, peak: 0.13 });
			tone({ type: 'sine', from: 62, to: 46, dur: 0.4, peak: 0.2 });
		},

		/** Doors hit their stops. */
		slam() {
			tone({ type: 'sine', from: 110, to: 36, dur: 0.32, peak: 0.65, attack: 0.002 });
			noise({ dur: 0.2, peak: 0.42, type: 'lowpass', freq: 700, freqTo: 180 });
			tone({ type: 'square', from: 180, to: 80, dur: 0.07, peak: 0.12 });
		},

		/** One more person is safe. */
		saved() {
			tone({ type: 'triangle', from: 660, to: 660, dur: 0.12, peak: 0.16 });
			tone({ type: 'triangle', from: 880, to: 880, dur: 0.2, peak: 0.16, delay: 0.08 });
		},

		/** Floor cleared with people saved. */
		chime() {
			[523.25, 659.25, 783.99].forEach((f, i) => {
				tone({ type: 'triangle', from: f, to: f, dur: 0.34, peak: 0.15, delay: i * 0.075 });
				tone({ type: 'sine', from: f * 2, to: f * 2, dur: 0.2, peak: 0.05, delay: i * 0.075 });
			});
		},

		/** A monster got in and took someone. */
		lost() {
			tone({ type: 'sawtooth', from: 196, to: 92, dur: 0.55, peak: 0.28 });
			tone({ type: 'sawtooth', from: 207.6, to: 97, dur: 0.55, peak: 0.24 });
			tone({ type: 'square', from: 65, to: 41, dur: 0.7, peak: 0.22 });
			noise({ dur: 0.5, peak: 0.3, type: 'lowpass', freq: 900, freqTo: 150 });
			tremoloGrowl(140, 62, 0.6, 0.2);
		},

		/** Monster slamming the closed door. */
		bang() {
			tone({ type: 'sine', from: 88, to: 34, dur: 0.24, peak: 0.5, attack: 0.002 });
			noise({ dur: 0.16, peak: 0.32, type: 'bandpass', freq: 220, q: 1.5 });
			noise({ dur: 0.09, peak: 0.12, type: 'highpass', freq: 2600, delay: 0.01 });
		},

		/** Elevator arrives at a floor: the little brass bell. */
		ding() {
			tone({ type: 'sine', from: 1318.5, to: 1318.5, dur: 0.9, peak: 0.22 });
			tone({ type: 'sine', from: 2637, to: 2637, dur: 0.55, peak: 0.09 });
			tone({ type: 'sine', from: 1975.5, to: 1975.5, dur: 0.35, peak: 0.05 });
		},

		/** Monster emerging from the fog. */
		growl() {
			tremoloGrowl(74, 48, 0.95, 0.3);
			noise({ dur: 0.8, peak: 0.16, type: 'lowpass', freq: 380, freqTo: 150 });
		},

		/** Lift descending: low mechanical rumble for about a second. */
		descent() { startRumble(); },

		/** Win fanfare. */
		win() {
			[392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
				tone({ type: 'square', from: f, to: f, dur: 0.38, peak: 0.13, delay: i * 0.11 });
				tone({ type: 'triangle', from: f / 2, to: f / 2, dur: 0.42, peak: 0.16, delay: i * 0.11 });
			});
		},

		/** The minute ran out. */
		timeup() {
			tone({ type: 'sawtooth', from: 233, to: 110, dur: 0.8, peak: 0.22 });
			tone({ type: 'square', from: 247, to: 116, dur: 0.8, peak: 0.14 });
			tone({ type: 'sine', from: 62, to: 40, dur: 0.9, peak: 0.3 });
		},

		/** Tutorial floor cleared. */
		tutorialDone() {
			[659.25, 880].forEach((f, i) => tone({ type: 'triangle', from: f, to: f, dur: 0.3, peak: 0.17, delay: i * 0.12 }));
		},

		/** Last-ten-seconds heartbeat (one lub-dub). */
		heartbeat() {
			tone({ type: 'sine', from: 92, to: 44, dur: 0.22, peak: 0.32, attack: 0.004 });
			tone({ type: 'sine', from: 78, to: 38, dur: 0.18, peak: 0.2, delay: 0.2, attack: 0.004 });
		},

		setSound(on) {
			sfxBus.gain.value = on ? 0.85 : 0;
			if (!on) { if (humGain) humGain.gain.value = 0; if (rumbleGain) rumbleGain.gain.value = 0; }
		},

		setMusic(on) {
			wantMusic = on;
			if (on) { if (unlocked) { startMusic(); } } else { stopMusic(); }
		},
	};
}

/** Used where there is no Web Audio at all, so callers never branch. */
function nullAudio() {
	const noop = () => {};
	return {
		context: null, unlock: async () => false,
		button: noop, locked: noop, doorClose: noop, slam: noop, saved: noop, chime: noop,
		lost: noop, bang: noop, ding: noop, growl: noop, descent: noop, win: noop,
		timeup: noop, tutorialDone: noop, heartbeat: noop, setSound: noop, setMusic: noop,
	};
}
