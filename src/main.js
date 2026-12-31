/* ==========================================================================
   Lifecycle, HUD, tutorial glue and scoring.

   The host wraps every game in the same three-call contract:

     initializeSDK()   once, at startup
     loadingDone()     once the first interactive frame is on screen
     reportResult()    once, when the run ends

   A Minit drop is one session: load, play, result. No title screen, no "tap to
   begin", no replay menu -- the host owns both ends.
   ========================================================================== */
import {
	initializeSDK, getConfigValue, reportResult, loadingDone, onViewableChange,
} from '@minit-games/sdk';
import {
	shouldShowTutorial, createTutorialOverlay, preloadFeedbackFont,
	showPositiveFeedback, showNeutralFeedback, showNegativeFeedback,
} from '@minit-games/sdk/ui';

import { createScene } from './scene.js';
import { createAudio } from './audio.js';

initializeSDK();

/* ---- config --------------------------------------------------------------
   Config values always arrive as strings -- the host appends every declared
   key to the game URL. Coerce, and keep a default so local dev and a direct
   URL still work. The keys are declared in public/meta.json. */
const rawSeed = Number(getConfigValue('seed', '1337'));
const SEED = Number.isFinite(rawSeed) ? Math.max(0, Math.floor(rawSeed)) : 1337;
const SOUND_ON = getConfigValue('sound', 'true') === 'true';
const MUSIC_ON = getConfigValue('music', 'true') === 'true';

const canvas = document.getElementById('application-canvas');
const savedNumEl = document.getElementById('saved-num');
const floorEl = document.getElementById('floor');
const timerEl = document.getElementById('timer');
const closeBtn = document.getElementById('close-btn');
const flashEl = document.getElementById('flash');

const audio = createAudio({ sound: SOUND_ON, music: MUSIC_ON });
preloadFeedbackFont();

/* The gesture that starts the game is also the one that unlocks audio: a
   context resumed outside a gesture stays suspended, and everything played
   into it is discarded rather than queued. Listen in capture phase so taps on
   the Close button unlock it just as well as taps on the canvas. */
document.addEventListener('pointerdown', () => { audio.unlock(); }, { capture: true, passive: true });

let scene = null;
let finished = false;

/* ---- HUD ----------------------------------------------------------------- */
let shownSecond = 65;
let lastBtnMode = '';
let shakeTimer = 0;

function updateSaved(count, delta) {
	const clamped = Math.max(0, Math.min(10, count));
	savedNumEl.textContent = `${clamped}/10`;
	savedNumEl.classList.remove('pop', 'hurt');
	if (delta !== 0) {
		// restart the CSS animation
		void savedNumEl.offsetWidth;
		savedNumEl.classList.add(delta > 0 ? 'pop' : 'hurt');
	}
}

function updateTimer(seconds) {
	const s = Math.max(0, Math.ceil(seconds));
	const m = Math.floor(s / 60);
	const r = s % 60;
	timerEl.textContent = `${m}:${r < 10 ? '0' : ''}${r}`;
	timerEl.classList.toggle('low', s <= 10 && s > 0);
}

function setFloorLabel(label) {
	floorEl.textContent = label === 'T' ? 'Floor T' : `Floor ${label}`;
}

function setButtonMode(mode) {
	if (mode === lastBtnMode) return;
	lastBtnMode = mode;
	closeBtn.classList.remove('armed', 'locked', 'idle');
	closeBtn.classList.add(mode);
	closeBtn.setAttribute('aria-disabled', mode === 'armed' ? 'false' : 'true');
}

/* ---- tutorial hint (SDK tutorial overlay: finger + highlight, no dialog) -- */
let tutorialOverlay = null;
let hintFinger = null;
let hintHighlight = null;

function showCloseHint() {
	if (!tutorialOverlay) {
		tutorialOverlay = createTutorialOverlay({ container: document.body });
	}
	if (!hintFinger) {
		const r = closeBtn.getBoundingClientRect();
		const cx = r.left + r.width / 2;
		const cy = r.top + r.height / 2;
		const radius = Math.max(46, r.width * 0.6);
		hintHighlight = tutorialOverlay.highlight({ x: cx, y: cy, radius, periodMs: 1300 });
		hintFinger = tutorialOverlay.showFinger({ x: cx, y: cy + r.height * 0.1, direction: 'up', gesture: 'tap' });
	}
}

function hideCloseHint() {
	if (hintFinger) { hintFinger.remove(); hintFinger = null; }
	if (hintHighlight) { hintHighlight.remove(); hintHighlight = null; }
	if (tutorialOverlay) { tutorialOverlay.destroy(); tutorialOverlay = null; }
}

/* ---- scene hooks --------------------------------------------------------- */
function redFlash() {
	flashEl.classList.add('on');
	setTimeout(() => { flashEl.classList.remove('on'); }, 70);
}

const hooks = {
	onSfx(name) {
		if (finished) return;
		const fn = audio[name];
		if (typeof fn === 'function') fn();
	},
	onSaved(count, delta) {
		updateSaved(count, delta);
	},
	onFeedback(kind, text) {
		if (finished) return;
		if (kind === 'positive') showPositiveFeedback(text);
		else if (kind === 'negative') showNegativeFeedback(text);
		else showNeutralFeedback(text);
	},
	onFloor(label, themeName) {
		setFloorLabel(label);
	},
	onTutorialHint(visible) {
		if (visible) showCloseHint(); else hideCloseHint();
	},
	onTutorialDone() {
		hideCloseHint();
		if (finished) return;
		audio.tutorialDone();
		showPositiveFeedback('Tutorial Done!');
	},
	onFx(kind) {
		if (kind === 'hit') redFlash();
	},
	onGameOver(result) {
		endGame(result);
	},
	onState(s) {
		if (!s) return;
		if (s.phase === 'watching' && s.doorState === 'open') {
			setButtonMode(s.locked ? 'locked' : 'armed');
		} else {
			setButtonMode('idle');
		}
		const whole = Math.max(0, Math.ceil(s.remaining));
		if (whole !== shownSecond) {
			shownSecond = whole;
			updateTimer(whole);
			if (!finished && s.running && !s.tutorial && !s.ending) {
				if (whole === 10) showNeutralFeedback('10s Left!');
				if (whole <= 10 && whole > 0) audio.heartbeat();
			}
		}
	},
};

/* ---- ending the run ------------------------------------------------------ */
function makeFlavorText(result) {
	if (result.reason === 'win') {
		return `All 10 saved with ${Math.max(0, Math.ceil(result.remaining))}s to spare`;
	}
	if (result.losses > 0) {
		return `${result.saved} saved — ${result.losses} taken by monsters`;
	}
	if (result.saved === 0) return 'Not one person made it inside';
	return `${result.saved} of 10 saved before the clock ran out`;
}

function endGame(result) {
	if (finished) return;
	finished = true;
	hideCloseHint();
	setButtonMode('idle');
	const score = Math.max(0, Math.min(10, result.saved));
	const flavorText = makeFlavorText(result).slice(0, 64);

	// Persisting anything non-empty retires the tutorial for this player;
	// shouldShowTutorial() reads the same slot.
	reportResult(score, { flavorText, userData: 'played' });

	// The host overlays its result screen and takes focus, so there is nothing
	// left worth rendering.
	scene.setPaused(true);
	audio.setMusic(false);
	audio.setSound(false);
}

/* ---- input --------------------------------------------------------------- */
function tapCloseButton() {
	if (finished || !scene) return;
	const result = scene.pressClose();
	if (result === 'locked') {
		closeBtn.classList.remove('shake');
		void closeBtn.offsetWidth;
		closeBtn.classList.add('shake');
		clearTimeout(shakeTimer);
		shakeTimer = setTimeout(() => closeBtn.classList.remove('shake'), 360);
	} else if (result === 'ok') {
		closeBtn.classList.add('pressed');
		setTimeout(() => closeBtn.classList.remove('pressed'), 150);
	}
}

closeBtn.addEventListener('pointerdown', (e) => {
	e.preventDefault();
	audio.unlock();
	tapCloseButton();
});
closeBtn.addEventListener('pointerup', () => closeBtn.classList.remove('pressed'));
closeBtn.addEventListener('pointercancel', () => closeBtn.classList.remove('pressed'));
closeBtn.addEventListener('pointerleave', () => closeBtn.classList.remove('pressed'));

// Space / Enter is an extra for desktop testing; mobile only ever needs touch.
window.addEventListener('keydown', (e) => {
	if (e.repeat) return;
	if (e.code === 'Space' || e.code === 'Enter') {
		e.preventDefault();
		audio.unlock();
		tapCloseButton();
	}
});

/* ---- boot ---------------------------------------------------------------- */
async function boot() {
	const tutorial = shouldShowTutorial();
	setFloorLabel(tutorial ? 'T' : 'B1');

	scene = await createScene(canvas, { seed: SEED, hooks });

	onViewableChange((viewable) => {
		if (finished || !scene) return;
		scene.setPaused(!viewable);
	});

	updateTimer(65);
	if (tutorial) scene.startTutorial(); else scene.startRun();

	let ready = false;
	scene.app.on('update', () => {
		if (!ready) {
			ready = true;
			// The app holds a loading screen over the WebView until this fires, so
			// it goes as soon as there is a real frame -- no start button.
			loadingDone();
		}
	});

	scene.app.start();
}

boot();
