/* ==========================================================================
   Procedural PS1-style textures and materials.

   Every surface in the game is painted here on a tiny <canvas> (32x32 or
   64x64), uploaded as a nearest-filtered, mipmap-free texture. Low resolution,
   no filtering and a limited palette is most of the PlayStation look, and it
   means the whole build ships with no image files at all.
   ========================================================================== */
import {
	Texture, StandardMaterial, Color, Vec2,
	PIXELFORMAT_RGBA8, ADDRESS_REPEAT, ADDRESS_CLAMP_TO_EDGE,
	FILTER_NEAREST, BLEND_NORMAL, CULLFACE_NONE,
} from 'playcanvas';

/* ---- tiny seeded rng, so textures are identical every run ---------------- */
function rng(seed) {
	let s = seed >>> 0;
	return () => {
		s = (s + 0x6d2b79f5) >>> 0;
		let t = Math.imul(s ^ (s >>> 15), 1 | s);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function shade(hex, amount) {
	const n = parseInt(hex.slice(1), 16);
	const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
	const r = clamp(((n >> 16) & 255) + amount);
	const g = clamp(((n >> 8) & 255) + amount);
	const b = clamp((n & 255) + amount);
	return `rgb(${r},${g},${b})`;
}

/** Paint a w x h canvas. The helper hands the 2D context to `draw(ctx, rnd)`. */
export function paintCanvas(w, h, seed, draw) {
	const canvas = document.createElement('canvas');
	canvas.width = w;
	canvas.height = h;
	const ctx = canvas.getContext('2d');
	ctx.imageSmoothingEnabled = false;
	draw(ctx, rng(seed), w, h);
	return canvas;
}

export function makeTexture(device, canvas, { repeat = true, name = 'tex' } = {}) {
	const t = new Texture(device, {
		name, width: canvas.width, height: canvas.height,
		format: PIXELFORMAT_RGBA8, mipmaps: false, flipY: true,
	});
	t.addressU = repeat ? ADDRESS_REPEAT : ADDRESS_CLAMP_TO_EDGE;
	t.addressV = repeat ? ADDRESS_REPEAT : ADDRESS_CLAMP_TO_EDGE;
	t.magFilter = FILTER_NEAREST;
	t.minFilter = FILTER_NEAREST;
	t.setSource(canvas);
	return t;
}

/** Texture built from a draw function on a `size` square. */
export function makeTex(device, size, seed, draw, opts = {}) {
	return makeTexture(device, paintCanvas(size, size, seed, draw), opts);
}

/** Text/sign texture (clamped) drawn with a bold monospace face. */
export function makeTextTexture(device, { text, w = 128, h = 64, bg = '#111', fg = '#eee', font = null, border = null, seed = 1 }) {
	const canvas = paintCanvas(w, h, seed, (ctx, rnd) => {
		ctx.fillStyle = bg;
		ctx.fillRect(0, 0, w, h);
		// grime speckle
		for (let i = 0; i < 70; i++) {
			ctx.fillStyle = `rgba(0,0,0,${0.05 + rnd() * 0.12})`;
			ctx.fillRect(Math.floor(rnd() * w), Math.floor(rnd() * h), 1 + Math.floor(rnd() * 3), 1 + Math.floor(rnd() * 2));
		}
		if (border) {
			ctx.strokeStyle = border;
			ctx.lineWidth = Math.max(2, Math.round(h * 0.06));
			ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);
		}
		const lines = String(text).split('\n');
		const fs = font || Math.floor((h * 0.62) / lines.length);
		ctx.font = `bold ${fs}px "Courier New", monospace`;
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.fillStyle = fg;
		lines.forEach((line, i) => {
			const y = h / 2 + (i - (lines.length - 1) / 2) * fs * 0.95;
			ctx.fillText(line, w / 2, y + 1);
		});
	});
	return { texture: makeTexture(device, canvas, { repeat: false }), canvas };
}

/** Draw bold LED text onto an existing canvas and re-upload it. */
export function drawSignCanvas(canvas, text, { bg = '#0b0c0c', fg = '#e8b23a', border = '#3b2f1c', sub = null } = {}) {
	const ctx = canvas.getContext('2d');
	const { width: w, height: h } = canvas;
	ctx.imageSmoothingEnabled = false;
	ctx.fillStyle = bg;
	ctx.fillRect(0, 0, w, h);
	if (border) {
		ctx.strokeStyle = border;
		ctx.lineWidth = 4;
		ctx.strokeRect(2, 2, w - 4, h - 4);
	}
	ctx.fillStyle = fg;
	ctx.textAlign = 'center';
	ctx.textBaseline = 'middle';
	const fs = sub ? Math.floor(h * 0.5) : Math.floor(h * 0.68);
	ctx.font = `bold ${fs}px "Courier New", monospace`;
	ctx.fillText(text, w / 2, sub ? h * 0.42 : h * 0.53);
	if (sub) {
		ctx.font = `bold ${Math.floor(h * 0.2)}px "Courier New", monospace`;
		ctx.fillStyle = fg;
		ctx.fillText(sub, w / 2, h * 0.8);
	}
}

function textMat(device, opts, { unlit = true, emissiveBoost = 0 } = {}) {
	const { texture } = makeTextTexture(device, opts);
	const m = new StandardMaterial();
	m.diffuse = new Color(1, 1, 1);
	m.diffuseMap = texture;
	m.useLighting = !unlit;
	if (emissiveBoost) {
		m.emissive = new Color(emissiveBoost, emissiveBoost, emissiveBoost);
		m.emissiveMap = texture;
	}
	m.useFog = true;
	m.update();
	return { material: m, texture };
}

/* ==========================================================================
   Individual texture painters. Canvas y=0 is the TOP of a wall.
   ========================================================================== */
function drawMetalWall(ctx, rnd) {
	ctx.fillStyle = '#58646b';
	ctx.fillRect(0, 0, 64, 64);
	// brushed vertical grain
	for (let x = 0; x < 64; x += 2) {
		ctx.fillStyle = shade('#58646b', Math.floor(rnd() * 18) - 9);
		ctx.fillRect(x, 0, 2, 64);
	}
	// panel seams
	ctx.fillStyle = '#2b3338';
	ctx.fillRect(0, 0, 2, 64);
	ctx.fillRect(32, 0, 2, 64);
	ctx.fillRect(0, 30, 64, 2);
	ctx.fillStyle = '#7d8b91';
	ctx.fillRect(2, 0, 1, 64);
	ctx.fillRect(34, 0, 1, 64);
	ctx.fillRect(0, 32, 64, 1);
	// rivets
	for (const [rx, ry] of [[8, 8], [26, 8], [40, 8], [58, 8], [8, 24], [58, 24], [8, 40], [26, 40], [40, 40], [58, 40], [8, 56], [58, 56]]) {
		ctx.fillStyle = '#242b2f';
		ctx.fillRect(rx, ry, 2, 2);
		ctx.fillStyle = '#96a3a8';
		ctx.fillRect(rx, ry, 1, 1);
	}
	// rust and grime
	for (let i = 0; i < 18; i++) {
		const x = Math.floor(rnd() * 62), y = Math.floor(rnd() * 60);
		ctx.fillStyle = rnd() > 0.5 ? 'rgba(94,56,30,0.35)' : 'rgba(15,18,20,0.35)';
		ctx.fillRect(x, y, 1 + Math.floor(rnd() * 3), 2 + Math.floor(rnd() * 8));
	}
	ctx.fillStyle = 'rgba(20,22,20,0.35)';
	ctx.fillRect(0, 58, 64, 6);
}

function drawDoorSteel(ctx, rnd) {
	ctx.fillStyle = '#6f7c82';
	ctx.fillRect(0, 0, 64, 64);
	for (let y = 0; y < 64; y++) {
		ctx.fillStyle = shade('#6f7c82', Math.floor(rnd() * 16) - 8);
		ctx.fillRect(0, y, 64, 1);
	}
	// inset panel lines
	ctx.strokeStyle = '#3f4a50';
	ctx.lineWidth = 2;
	ctx.strokeRect(7, 6, 50, 52);
	ctx.strokeStyle = '#8d999e';
	ctx.lineWidth = 1;
	ctx.strokeRect(9, 8, 46, 48);
	// edge seams
	ctx.fillStyle = '#2a3034';
	ctx.fillRect(0, 0, 2, 64);
	ctx.fillRect(62, 0, 2, 64);
	// scratches
	for (let i = 0; i < 10; i++) {
		const x = Math.floor(rnd() * 50) + 6, y = Math.floor(rnd() * 52) + 6;
		ctx.fillStyle = 'rgba(30,36,40,0.5)';
		ctx.fillRect(x, y, 4 + Math.floor(rnd() * 8), 1);
	}
	// old blood smear and rust
	ctx.fillStyle = 'rgba(105,20,22,0.55)';
	ctx.fillRect(18, 14, 9, 5);
	ctx.fillRect(22, 19, 4, 11);
	ctx.fillRect(34, 44, 6, 3);
	ctx.fillStyle = 'rgba(110,64,32,0.4)';
	ctx.fillRect(50, 50, 6, 10);
	ctx.fillStyle = 'rgba(15,15,16,0.4)';
	ctx.fillRect(0, 57, 64, 7);
}

function drawDoorPlain(ctx, rnd) {
	// brushed horizontal steel for the sliding door leaves (the slabs are cut
	// into several pieces around the window, so the grain has to be uniform)
	ctx.fillStyle = '#66747b';
	ctx.fillRect(0, 0, 64, 64);
	for (let y = 0; y < 64; y++) {
		ctx.fillStyle = shade('#66747b', Math.floor(rnd() * 18) - 9);
		ctx.fillRect(0, y, 64, 1);
	}
	for (let i = 0; i < 14; i++) {
		const x = Math.floor(rnd() * 44), y = Math.floor(rnd() * 62);
		ctx.fillStyle = rnd() > 0.4 ? 'rgba(32,38,42,0.45)' : 'rgba(170,182,188,0.3)';
		ctx.fillRect(x, y, 8 + Math.floor(rnd() * 16), 1);
	}
	// grime gathering along the bottom, rust flecks
	ctx.fillStyle = 'rgba(18,20,20,0.32)';
	for (let y = 54; y < 64; y++) {
		ctx.fillStyle = `rgba(18,20,20,${0.1 + (y - 54) * 0.045})`;
		ctx.fillRect(0, y, 64, 1);
	}
	for (let i = 0; i < 10; i++) {
		ctx.fillStyle = 'rgba(104,62,32,0.4)';
		ctx.fillRect(Math.floor(rnd() * 60), 44 + Math.floor(rnd() * 18), 2 + Math.floor(rnd() * 3), 2 + Math.floor(rnd() * 4));
	}
	ctx.fillStyle = 'rgba(20,24,27,0.45)';
	ctx.fillRect(0, 0, 2, 64);
	ctx.fillRect(62, 0, 2, 64);
}

function drawElevFloor(ctx, rnd) {
	ctx.fillStyle = '#2c2e33';
	ctx.fillRect(0, 0, 64, 64);
	for (let y = 0; y < 64; y += 8) {
		for (let x = 0; x < 64; x += 8) {
			const odd = ((x + y) / 8) % 2 === 1;
			ctx.fillStyle = odd ? '#34373d' : '#26282d';
			ctx.fillRect(x, y, 8, 8);
			ctx.fillStyle = 'rgba(0,0,0,0.35)';
			ctx.fillRect(x, y, 8, 1);
			ctx.fillRect(x, y, 1, 8);
		}
	}
	for (let i = 0; i < 90; i++) {
		ctx.fillStyle = rnd() > 0.5 ? 'rgba(160,165,170,0.16)' : 'rgba(0,0,0,0.28)';
		ctx.fillRect(Math.floor(rnd() * 64), Math.floor(rnd() * 64), 1, 1);
	}
	ctx.fillStyle = 'rgba(96,22,20,0.45)';
	ctx.fillRect(40, 44, 7, 5);
	ctx.fillRect(43, 49, 3, 7);
}

function drawCeilPanel(ctx, rnd) {
	ctx.fillStyle = '#4d5459';
	ctx.fillRect(0, 0, 64, 64);
	for (let i = 0; i < 70; i++) {
		ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.18)';
		ctx.fillRect(Math.floor(rnd() * 64), Math.floor(rnd() * 64), 1 + Math.floor(rnd() * 2), 1);
	}
	ctx.fillStyle = '#242a2e';
	ctx.fillRect(0, 0, 64, 2);
	ctx.fillRect(0, 0, 2, 64);
	ctx.fillStyle = '#687278';
	ctx.fillRect(2, 2, 62, 1);
	ctx.fillRect(2, 2, 1, 62);
	ctx.fillStyle = 'rgba(20,18,14,0.35)';
	ctx.fillRect(40, 38, 14, 10);
}

function drawConcrete(ctx, rnd, base = '#5a5d62') {
	ctx.fillStyle = base;
	ctx.fillRect(0, 0, 64, 64);
	for (let i = 0; i < 140; i++) {
		ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.13)';
		const s = 1 + Math.floor(rnd() * 4);
		ctx.fillRect(Math.floor(rnd() * 64), Math.floor(rnd() * 64), s, 1 + Math.floor(rnd() * 2));
	}
	ctx.fillStyle = 'rgba(0,0,0,0.25)';
	ctx.fillRect(0, 0, 1, 64);
	ctx.fillRect(0, 63, 64, 1);
	// cracks
	ctx.strokeStyle = 'rgba(18,18,20,0.55)';
	ctx.lineWidth = 1;
	for (let c = 0; c < 2; c++) {
		let x = 10 + rnd() * 44, y = rnd() * 20;
		ctx.beginPath();
		ctx.moveTo(x, y);
		for (let k = 0; k < 6; k++) {
			x += (rnd() - 0.5) * 10;
			y += 5 + rnd() * 5;
			ctx.lineTo(x, y);
		}
		ctx.stroke();
	}
	// drip stains
	for (let i = 0; i < 5; i++) {
		const x = Math.floor(rnd() * 60);
		ctx.fillStyle = 'rgba(20,22,24,0.22)';
		ctx.fillRect(x, Math.floor(rnd() * 20), 1 + Math.floor(rnd() * 3), 14 + Math.floor(rnd() * 24));
	}
}

function drawHazard(ctx, rnd) {
	ctx.fillStyle = '#c7a138';
	ctx.fillRect(0, 0, 64, 64);
	ctx.fillStyle = '#19181a';
	for (let y = 0; y < 64; y++) {
		for (let x = 0; x < 64; x++) {
			if (((x + y) % 24) < 10) ctx.fillRect(x, y, 1, 1);
		}
	}
	ctx.fillStyle = 'rgba(0,0,0,0.25)';
	ctx.fillRect(0, 50, 64, 14);
	for (let i = 0; i < 30; i++) {
		ctx.fillRect(Math.floor(rnd() * 62), Math.floor(rnd() * 62), 2, 1);
	}
}

/* ---- corridor themes ---------------------------------------------------- */
function drawHospitalWall(ctx, rnd) {
	// upper: sickly plaster
	ctx.fillStyle = '#7d907f';
	ctx.fillRect(0, 0, 64, 40);
	for (let i = 0; i < 60; i++) {
		ctx.fillStyle = rnd() > 0.5 ? 'rgba(50,66,52,0.18)' : 'rgba(214,210,170,0.12)';
		ctx.fillRect(Math.floor(rnd() * 64), Math.floor(rnd() * 38), 2 + Math.floor(rnd() * 6), 1 + Math.floor(rnd() * 3));
	}
	for (let i = 0; i < 4; i++) {
		const x = 6 + Math.floor(rnd() * 52);
		ctx.fillStyle = 'rgba(45,50,36,0.28)';
		ctx.fillRect(x, 8 + Math.floor(rnd() * 10), 2, 14 + Math.floor(rnd() * 12));
	}
	// dado rail
	ctx.fillStyle = '#d3d4bd';
	ctx.fillRect(0, 39, 64, 2);
	ctx.fillStyle = '#4e5d52';
	ctx.fillRect(0, 41, 64, 1);
	// lower: small square tiles
	ctx.fillStyle = '#a9b8a4';
	ctx.fillRect(0, 42, 64, 22);
	ctx.fillStyle = '#5a6b60';
	for (let x = 0; x < 64; x += 8) ctx.fillRect(x, 42, 1, 22);
	for (let y = 42; y < 64; y += 8) ctx.fillRect(0, y, 64, 1);
	for (let y = 42; y < 64; y += 8) {
		for (let x = 0; x < 64; x += 8) {
			if (rnd() > 0.62) {
				ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,240,0.22)' : 'rgba(40,66,52,0.3)';
				ctx.fillRect(x + 1, y + 1, 6, 6);
			}
		}
	}
	ctx.fillStyle = 'rgba(25,30,25,0.4)';
	ctx.fillRect(0, 60, 64, 4);
	ctx.fillStyle = 'rgba(95,20,20,0.45)';
	ctx.fillRect(42, 46, 5, 8);
	ctx.fillRect(44, 54, 2, 6);
}

function drawHospitalFloor(ctx, rnd) {
	ctx.fillStyle = '#57736a';
	ctx.fillRect(0, 0, 64, 64);
	for (let y = 0; y < 64; y += 16) {
		for (let x = 0; x < 64; x += 16) {
			if (((x + y) / 16) % 2 === 0) {
				ctx.fillStyle = '#3e544d';
				ctx.fillRect(x, y, 16, 16);
			}
		}
	}
	for (let i = 0; i < 130; i++) {
		ctx.fillStyle = rnd() > 0.45 ? 'rgba(190,205,188,0.16)' : 'rgba(14,24,20,0.3)';
		ctx.fillRect(Math.floor(rnd() * 64), Math.floor(rnd() * 64), 1 + Math.floor(rnd() * 2), 1);
	}
	ctx.fillStyle = 'rgba(12,18,16,0.35)';
	ctx.fillRect(0, 0, 64, 1);
	ctx.fillRect(0, 0, 1, 64);
	ctx.fillStyle = 'rgba(20,14,12,0.32)';
	ctx.fillRect(18, 38, 14, 8);
	ctx.fillRect(22, 46, 7, 6);
}

function drawHospitalCeil(ctx, rnd) {
	ctx.fillStyle = '#77817a';
	ctx.fillRect(0, 0, 64, 64);
	ctx.fillStyle = '#3b443f';
	ctx.fillRect(0, 0, 64, 2);
	ctx.fillRect(0, 32, 64, 2);
	ctx.fillRect(0, 0, 2, 64);
	ctx.fillRect(32, 0, 2, 64);
	for (let i = 0; i < 50; i++) {
		ctx.fillStyle = 'rgba(40,40,30,0.16)';
		ctx.fillRect(Math.floor(rnd() * 64), Math.floor(rnd() * 64), 1 + Math.floor(rnd() * 7), 1 + Math.floor(rnd() * 3));
	}
	ctx.fillStyle = 'rgba(60,50,30,0.35)';
	ctx.fillRect(38, 6, 18, 18);
	ctx.fillRect(42, 14, 10, 18);
}

function drawApartWall(ctx, rnd) {
	// upper: faded mustard damask wallpaper
	ctx.fillStyle = '#8b6a31';
	ctx.fillRect(0, 0, 64, 42);
	for (let gy = 0; gy < 42; gy += 8) {
		for (let gx = 0; gx < 64; gx += 16) {
			const ox = ((gy / 8) % 2) * 8;
			const x = (gx + ox) % 64;
			ctx.fillStyle = '#a4803c';
			ctx.fillRect(x + 7, gy + 1, 2, 6);
			ctx.fillRect(x + 5, gy + 3, 6, 2);
			ctx.fillStyle = '#6a4e24';
			ctx.fillRect(x + 8, gy + 3, 1, 2);
			ctx.fillRect(x + 2, gy + 6, 2, 1);
			ctx.fillRect(x + 12, gy + 6, 2, 1);
		}
	}
	for (let i = 0; i < 26; i++) {
		ctx.fillStyle = 'rgba(30,22,12,0.22)';
		ctx.fillRect(Math.floor(rnd() * 64), Math.floor(rnd() * 40), 1 + Math.floor(rnd() * 4), 2 + Math.floor(rnd() * 8));
	}
	// picture rail
	ctx.fillStyle = '#3a2615';
	ctx.fillRect(0, 40, 64, 3);
	ctx.fillStyle = '#6c4a25';
	ctx.fillRect(0, 41, 64, 1);
	// lower: dark wood wainscot
	ctx.fillStyle = '#4b2f1c';
	ctx.fillRect(0, 43, 64, 21);
	for (let x = 0; x < 64; x += 16) {
		ctx.fillStyle = '#2c1a0f';
		ctx.fillRect(x, 43, 2, 21);
		ctx.fillStyle = '#5f3f26';
		ctx.fillRect(x + 2, 45, 12, 1);
		ctx.fillRect(x + 2, 58, 12, 1);
	}
	for (let i = 0; i < 20; i++) {
		ctx.fillStyle = 'rgba(0,0,0,0.25)';
		ctx.fillRect(Math.floor(rnd() * 64), 43 + Math.floor(rnd() * 20), 1, 3 + Math.floor(rnd() * 6));
	}
	ctx.fillStyle = 'rgba(0,0,0,0.4)';
	ctx.fillRect(0, 61, 64, 3);
}

function drawApartFloor(ctx, rnd) {
	ctx.fillStyle = '#532127';
	ctx.fillRect(0, 0, 64, 64);
	// worn carpet diamonds
	for (let y = 0; y < 64; y += 16) {
		for (let x = 0; x < 64; x += 16) {
			ctx.fillStyle = (x / 16 + y / 16) % 2 === 0 ? '#7a2e31' : '#32141b';
			ctx.fillRect(x + 6, y + 3, 4, 10);
			ctx.fillRect(x + 3, y + 6, 10, 4);
			ctx.fillStyle = '#94483c';
			ctx.fillRect(x + 7, y + 7, 2, 2);
		}
	}
	for (let i = 0; i < 150; i++) {
		ctx.fillStyle = rnd() > 0.5 ? 'rgba(190,130,100,0.13)' : 'rgba(0,0,0,0.3)';
		ctx.fillRect(Math.floor(rnd() * 64), Math.floor(rnd() * 64), 1, 1 + Math.floor(rnd() * 2));
	}
	ctx.fillStyle = 'rgba(10,6,6,0.35)';
	ctx.fillRect(0, 0, 64, 1);
}

function drawApartCeil(ctx, rnd) {
	ctx.fillStyle = '#6f614b';
	ctx.fillRect(0, 0, 64, 64);
	for (let i = 0; i < 80; i++) {
		ctx.fillStyle = rnd() > 0.5 ? 'rgba(210,190,150,0.08)' : 'rgba(30,22,12,0.18)';
		ctx.fillRect(Math.floor(rnd() * 64), Math.floor(rnd() * 64), 1 + Math.floor(rnd() * 5), 1 + Math.floor(rnd() * 3));
	}
	ctx.strokeStyle = 'rgba(30,22,14,0.5)';
	ctx.lineWidth = 1;
	ctx.beginPath();
	ctx.moveTo(8, 6); ctx.lineTo(22, 18); ctx.lineTo(18, 30); ctx.lineTo(30, 42);
	ctx.stroke();
	ctx.fillStyle = 'rgba(48,36,20,0.4)';
	ctx.fillRect(40, 34, 18, 16);
	ctx.fillRect(44, 28, 12, 8);
}

function drawParkWall(ctx, rnd) {
	drawConcrete(ctx, rnd, '#5b6066');
	// painted yellow band + hazard blocks
	ctx.fillStyle = '#c6a23a';
	ctx.fillRect(0, 26, 64, 5);
	ctx.fillStyle = '#8f7426';
	ctx.fillRect(0, 30, 64, 1);
	for (let x = 0; x < 64; x += 16) {
		ctx.fillStyle = '#1b1a1c';
		ctx.fillRect(x + 2, 33, 8, 6);
	}
	ctx.fillStyle = 'rgba(0,0,0,0.3)';
	ctx.fillRect(0, 58, 64, 6);
	ctx.fillStyle = 'rgba(120,70,34,0.35)';
	ctx.fillRect(12, 36, 3, 14);
}

function drawParkFloor(ctx, rnd) {
	drawConcrete(ctx, rnd, '#3c4045');
	for (let i = 0; i < 46; i++) {
		ctx.fillStyle = 'rgba(12,14,16,0.35)';
		ctx.fillRect(Math.floor(rnd() * 58), Math.floor(rnd() * 58), 2 + Math.floor(rnd() * 5), 2 + Math.floor(rnd() * 3));
	}
	// patch of worn parking line
	ctx.fillStyle = 'rgba(196,180,120,0.5)';
	ctx.fillRect(0, 30, 26, 3);
	ctx.fillStyle = 'rgba(20,22,25,0.5)';
	ctx.fillRect(4, 30, 8, 3);
}

function drawParkCeil(ctx, rnd) {
	drawConcrete(ctx, rnd, '#3f434a');
	ctx.fillStyle = 'rgba(14,16,18,0.55)';
	ctx.fillRect(18, 0, 7, 64);
	ctx.fillStyle = 'rgba(90,96,104,0.35)';
	ctx.fillRect(19, 0, 2, 64);
	ctx.fillStyle = 'rgba(14,16,18,0.45)';
	ctx.fillRect(0, 20, 64, 3);
}

function drawSchoolWall(ctx, rnd) {
	// upper: cream plaster
	ctx.fillStyle = '#a39a7e';
	ctx.fillRect(0, 0, 64, 40);
	for (let i = 0; i < 50; i++) {
		ctx.fillStyle = rnd() > 0.5 ? 'rgba(60,54,36,0.16)' : 'rgba(228,220,190,0.14)';
		ctx.fillRect(Math.floor(rnd() * 64), Math.floor(rnd() * 38), 2 + Math.floor(rnd() * 7), 1 + Math.floor(rnd() * 3));
	}
	for (let i = 0; i < 4; i++) {
		const x = 4 + Math.floor(rnd() * 54);
		ctx.fillStyle = 'rgba(44,36,22,0.3)';
		ctx.fillRect(x, 4 + Math.floor(rnd() * 6), 2, 12 + Math.floor(rnd() * 18));
	}
	ctx.fillStyle = '#2a3c3c';
	ctx.fillRect(0, 39, 64, 3);
	ctx.fillStyle = '#547272';
	ctx.fillRect(0, 39, 64, 1);
	// lower: teal wainscot panels
	ctx.fillStyle = '#3b6a6a';
	ctx.fillRect(0, 42, 64, 22);
	for (let x = 0; x < 64; x += 16) {
		ctx.fillStyle = '#274848';
		ctx.fillRect(x, 42, 2, 22);
		ctx.fillStyle = '#528585';
		ctx.fillRect(x + 2, 44, 12, 1);
		ctx.fillRect(x + 2, 59, 12, 1);
		ctx.fillStyle = '#335c5c';
		ctx.fillRect(x + 4, 47, 9, 10);
	}
	for (let i = 0; i < 16; i++) {
		ctx.fillStyle = 'rgba(0,0,0,0.22)';
		ctx.fillRect(Math.floor(rnd() * 64), 42 + Math.floor(rnd() * 20), 2 + Math.floor(rnd() * 4), 1);
	}
	ctx.fillStyle = 'rgba(0,0,0,0.4)';
	ctx.fillRect(0, 61, 64, 3);
}

function drawSchoolFloor(ctx, rnd) {
	for (let y = 0; y < 64; y += 16) {
		for (let x = 0; x < 64; x += 16) {
			ctx.fillStyle = (x / 16 + y / 16) % 2 === 0 ? '#7d8079' : '#2e3236';
			ctx.fillRect(x, y, 16, 16);
			ctx.fillStyle = 'rgba(0,0,0,0.25)';
			ctx.fillRect(x, y, 16, 1);
			ctx.fillRect(x, y, 1, 16);
		}
	}
	for (let i = 0; i < 110; i++) {
		ctx.fillStyle = rnd() > 0.5 ? 'rgba(200,200,190,0.14)' : 'rgba(0,0,0,0.28)';
		ctx.fillRect(Math.floor(rnd() * 64), Math.floor(rnd() * 64), 1 + Math.floor(rnd() * 2), 1);
	}
	// scuff marks
	ctx.fillStyle = 'rgba(14,14,16,0.5)';
	ctx.fillRect(26, 30, 14, 2);
	ctx.fillRect(36, 42, 12, 2);
	ctx.fillRect(12, 50, 16, 1);
}

function drawSchoolCeil(ctx, rnd) {
	ctx.fillStyle = '#8a8c82';
	ctx.fillRect(0, 0, 64, 64);
	ctx.fillStyle = '#4b4e49';
	ctx.fillRect(0, 0, 64, 2);
	ctx.fillRect(0, 32, 64, 2);
	ctx.fillRect(0, 0, 2, 64);
	ctx.fillRect(32, 0, 2, 64);
	for (let i = 0; i < 50; i++) {
		ctx.fillStyle = 'rgba(40,42,36,0.18)';
		ctx.fillRect(Math.floor(rnd() * 64), Math.floor(rnd() * 64), 1, 1);
	}
	ctx.fillStyle = 'rgba(86,66,34,0.35)';
	ctx.fillRect(36, 4, 24, 22);
	ctx.fillStyle = 'rgba(120,92,42,0.22)';
	ctx.fillRect(40, 10, 16, 12);
}

function drawMetroWall(ctx, rnd) {
	// dirty white subway tile
	ctx.fillStyle = '#8f9992';
	ctx.fillRect(0, 0, 64, 64);
	for (let y = 0; y < 64; y += 8) {
		const off = ((y / 8) % 2) * 8;
		for (let x = -8; x < 64; x += 16) {
			const v = Math.floor(rnd() * 16) - 8;
			ctx.fillStyle = shade('#97a19a', v);
			ctx.fillRect((x + off + 64) % 64, y + 1, 15, 7);
			if ((x + off + 64) % 64 > 56) ctx.fillRect(0, y + 1, 2, 7);
		}
	}
	ctx.fillStyle = '#4f5b55';
	for (let y = 8; y < 64; y += 8) ctx.fillRect(0, y, 64, 1);
	// dark green band with a brass line
	ctx.fillStyle = '#2c5449';
	ctx.fillRect(0, 20, 64, 10);
	ctx.fillStyle = '#b08d3e';
	ctx.fillRect(0, 20, 64, 1);
	ctx.fillRect(0, 29, 64, 1);
	ctx.fillStyle = '#5e1c1c';
	ctx.fillRect(18, 23, 6, 4);
	ctx.fillStyle = 'rgba(16,18,16,0.4)';
	ctx.fillRect(0, 56, 64, 8);
	for (let i = 0; i < 7; i++) {
		ctx.fillStyle = 'rgba(30,30,20,0.25)';
		ctx.fillRect(Math.floor(rnd() * 60), 34 + Math.floor(rnd() * 8), 2, 10 + Math.floor(rnd() * 12));
	}
}

function drawMetroFloor(ctx, rnd) {
	drawConcrete(ctx, rnd, '#484b4e');
	// puddle gloss & grime
	for (let i = 0; i < 5; i++) {
		const x = Math.floor(rnd() * 46), y = Math.floor(rnd() * 46);
		ctx.fillStyle = 'rgba(130,150,150,0.16)';
		ctx.fillRect(x, y, 8 + Math.floor(rnd() * 10), 4 + Math.floor(rnd() * 6));
		ctx.fillStyle = 'rgba(0,0,0,0.35)';
		ctx.fillRect(x, y + 5, 8 + Math.floor(rnd() * 8), 2);
	}
	ctx.fillStyle = 'rgba(100,22,20,0.4)';
	ctx.fillRect(14, 22, 8, 4);
}

function drawMetroCeil(ctx, rnd) {
	drawConcrete(ctx, rnd, '#2f3236');
	ctx.fillStyle = '#17191c';
	ctx.fillRect(10, 0, 5, 64);
	ctx.fillRect(46, 0, 3, 64);
	ctx.fillStyle = '#5a6068';
	ctx.fillRect(11, 0, 1, 64);
	ctx.fillStyle = '#4a3d2a';
	ctx.fillRect(24, 0, 2, 64);
}

function drawFogCard(ctx, rnd) {
	// soft noisy cloud: white RGB with a patchy alpha the material blends down
	ctx.clearRect(0, 0, 64, 64);
	const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
	g.addColorStop(0, 'rgba(255,255,255,0.85)');
	g.addColorStop(0.55, 'rgba(255,255,255,0.4)');
	g.addColorStop(1, 'rgba(255,255,255,0)');
	ctx.fillStyle = g;
	ctx.fillRect(0, 0, 64, 64);
	for (let i = 0; i < 26; i++) {
		const x = 8 + Math.floor(rnd() * 48), y = 10 + Math.floor(rnd() * 44), r = 3 + Math.floor(rnd() * 7);
		const g2 = ctx.createRadialGradient(x, y, 0, x, y, r);
		g2.addColorStop(0, `rgba(255,255,255,${0.16 + rnd() * 0.22})`);
		g2.addColorStop(1, 'rgba(255,255,255,0)');
		ctx.fillStyle = g2;
		ctx.fillRect(x - r, y - r, r * 2, r * 2);
	}
}

function drawBloodSplat(ctx, rnd) {
	ctx.clearRect(0, 0, 64, 64);
	ctx.fillStyle = '#5e0c11';
	// main splat
	ctx.beginPath();
	ctx.ellipse(28, 24, 13, 9, 0.3, 0, Math.PI * 2);
	ctx.fill();
	ctx.fillStyle = '#7b0f15';
	ctx.beginPath();
	ctx.ellipse(26, 22, 8, 5, 0.2, 0, Math.PI * 2);
	ctx.fill();
	ctx.fillStyle = '#560a10';
	for (const [x, y, w, h] of [[10, 14, 4, 3], [42, 12, 5, 4], [46, 30, 4, 3], [12, 34, 4, 3], [38, 38, 3, 3]]) {
		ctx.fillRect(x, y, w, h);
	}
	// drips
	for (const [x, y0, len, w] of [[20, 28, 22, 3], [29, 30, 30, 4], [36, 28, 16, 2]]) {
		ctx.fillRect(x, y0, w, len);
		ctx.fillRect(x + 1, y0 + len, w - 1, 3);
	}
	// floor spatter
	ctx.fillRect(22, 46, 14, 4);
	ctx.fillRect(26, 50, 5, 8);
}

function drawPanel(ctx, rnd) {
	ctx.fillStyle = '#22272b';
	ctx.fillRect(0, 0, 32, 32);
	ctx.strokeStyle = '#4e585e';
	ctx.lineWidth = 1;
	ctx.strokeRect(1.5, 1.5, 29, 29);
	for (let r = 0; r < 4; r++) {
		for (let c = 0; c < 2; c++) {
			const x = 6 + c * 12, y = 5 + r * 7;
			ctx.fillStyle = '#5c666c';
			ctx.fillRect(x, y, 6, 5);
			ctx.fillStyle = (r === 1 && c === 1) ? '#d2a53a' : '#161a1d';
			ctx.fillRect(x + 1, y + 1, 4, 3);
		}
	}
}

function drawWood(ctx, rnd) {
	ctx.fillStyle = '#6d4426';
	ctx.fillRect(0, 0, 64, 64);
	for (let y = 0; y < 64; y += 2) {
		ctx.fillStyle = shade('#6d4426', Math.floor(rnd() * 22) - 11);
		ctx.fillRect(0, y, 64, 1);
	}
	for (let i = 0; i < 8; i++) {
		ctx.fillStyle = 'rgba(30,18,10,0.35)';
		ctx.fillRect(Math.floor(rnd() * 48), Math.floor(rnd() * 60), 10 + Math.floor(rnd() * 14), 1);
	}
	ctx.fillStyle = 'rgba(20,12,8,0.45)';
	ctx.fillRect(0, 0, 2, 64);
	ctx.fillRect(62, 0, 2, 64);
	ctx.fillRect(0, 0, 64, 2);
	ctx.fillRect(0, 62, 64, 2);
	// two inset panels
	ctx.strokeStyle = '#3b2414';
	ctx.lineWidth = 2;
	ctx.strokeRect(9, 8, 46, 20);
	ctx.strokeRect(9, 36, 46, 20);
	ctx.strokeStyle = '#8a5b34';
	ctx.lineWidth = 1;
	ctx.strokeRect(11, 10, 42, 16);
	ctx.strokeRect(11, 38, 42, 16);
}

/* ==========================================================================
   Materials
   ========================================================================== */
function std(opts = {}) {
	const m = new StandardMaterial();
	const {
		color = [1, 1, 1], map = null, tiling = null, unlit = false, fog = true,
		emissive = null, emissiveMap = null, opacity = 1, opacityMap = null, blend = false,
		depthWrite = true, cull = null, alphaTest = 0, gloss = 0, metalness = 0, name = '',
	} = opts;
	m.name = name;
	if (unlit) {
		m.useLighting = false;
		m.diffuse = new Color(color[0], color[1], color[2]);
	} else {
		m.diffuse = new Color(color[0], color[1], color[2]);
		if (emissive) {
			m.emissive = new Color(emissive[0], emissive[1], emissive[2]);
			m.emissiveIntensity = 1;
			if (emissiveMap) m.emissiveMap = emissiveMap;
		}
		m.gloss = gloss;
		m.metalness = metalness;
		m.useMetalness = metalness > 0;
	}
	if (map) m.diffuseMap = map;
	if (opacityMap) {
		m.opacityMap = opacityMap;
		m.opacityMapChannel = 'a';
	}
	if (tiling) m.diffuseMapTiling = new Vec2(tiling[0], tiling[1]);
	m.useFog = fog;
	if (opacity < 1) m.opacity = opacity;
	if (blend) {
		m.blendType = BLEND_NORMAL;
		m.depthWrite = depthWrite;
	}
	if (cull === 'none') m.cull = CULLFACE_NONE;
	if (alphaTest > 0) m.alphaTest = alphaTest;
	m.update();
	return m;
}

export function createMaterials(device) {
	const mat = {};
	const add = (name, opts) => { mat[name] = std({ ...opts, name }); return mat[name]; };

	/* ---- shared textures ---- */
	const metalWallTex = makeTex(device, 64, 11, drawMetalWall, { name: 'metalWall' });
	const doorTex = makeTex(device, 64, 13, drawDoorSteel, { name: 'door' });
	const doorPlainTex = makeTex(device, 64, 14, drawDoorPlain, { name: 'doorPlain' });
	const elevFloorTex = makeTex(device, 64, 17, drawElevFloor, { name: 'elevFloor' });
	const ceilTex = makeTex(device, 64, 19, drawCeilPanel, { name: 'ceil' });
	const concreteTex = makeTex(device, 64, 23, (c, r) => drawConcrete(c, r, '#5a5d62'), { name: 'concrete' });
	const concreteDarkTex = makeTex(device, 64, 29, (c, r) => drawConcrete(c, r, '#383b41'), { name: 'concreteDark' });
	const hazardTex = makeTex(device, 64, 31, drawHazard, { name: 'hazard' });
	const woodTex = makeTex(device, 64, 37, drawWood, { name: 'wood' });
	const panelTex = makeTex(device, 32, 41, drawPanel, { name: 'panel' });
	const fogCardTex = makeTex(device, 64, 43, drawFogCard, { name: 'fogCard', repeat: false });
	const bloodTex = makeTex(device, 64, 47, drawBloodSplat, { name: 'blood', repeat: false });

	/* ---- elevator / shared materials ---- */
	add('metalWall', { map: metalWallTex, color: [0.95, 0.98, 1.0] });
	add('metalWallLit', { map: metalWallTex, tiling: [3, 1], color: [0.95, 0.98, 1.0] });
	add('metalTrim', { color: [0.16, 0.19, 0.22] });
	add('darkMetal', { color: [0.13, 0.14, 0.16] });
	add('darkBrown', { color: [0.21, 0.13, 0.08] });
	add('metalLight', { color: [0.52, 0.58, 0.62] });
	add('metalDark', { color: [0.11, 0.13, 0.15] });
	add('doorSteel', { map: doorTex, color: [0.96, 0.98, 1.0] });
	add('doorPlain', { map: doorPlainTex, color: [0.96, 0.98, 1.0] });
	add('elevFloor', { map: elevFloorTex, tiling: [2.4, 2.2], color: [0.92, 0.92, 0.95] });
	add('elevCeil', { map: ceilTex, tiling: [2.4, 2.2], color: [0.85, 0.88, 0.92] });
	add('panel', { map: panelTex, color: [1, 1, 1] });
	add('concrete', { map: concreteTex, color: [0.95, 0.95, 0.98] });
	add('concreteDark', { map: concreteDarkTex, color: [0.95, 0.95, 1.0] });
	add('hazard', { map: hazardTex, color: [1, 1, 1] });
	add('wood', { map: woodTex, color: [1, 1, 1] });
	add('rubber', { color: [0.08, 0.08, 0.09] });
	add('glass', { unlit: true, color: [0.5, 0.72, 0.68], opacity: 0.14, blend: true, depthWrite: false });
	add('glassStreak', { unlit: true, color: [0.8, 0.95, 0.9], opacity: 0.09, blend: true, depthWrite: false });
	add('void', { unlit: true, color: [0.015, 0.018, 0.022], fog: false });
	add('fogCard', {
		unlit: true, color: [0.55, 0.62, 0.6], map: fogCardTex, opacityMap: fogCardTex,
		opacity: 0.55, blend: true, depthWrite: false,
	});
	add('bloodDecal', {
		map: bloodTex, opacityMap: bloodTex, color: [0.95, 0.85, 0.85], alphaTest: 0.35, fog: true,
	});
	add('lampWarm', { unlit: true, color: [1.0, 0.72, 0.38] });
	add('lampCool', { unlit: true, color: [0.78, 0.92, 1.0] });
	add('lampGreen', { unlit: true, color: [0.72, 0.95, 0.82] });
	add('lampRed', { unlit: true, color: [1.0, 0.2, 0.15] });
	add('lampAmber', { unlit: true, color: [1.0, 0.62, 0.16] });
	add('lampOff', { unlit: true, color: [0.22, 0.24, 0.25] });
	add('bedSheet', { color: [0.78, 0.78, 0.72] });
	add('sheetBlood', { color: [0.42, 0.1, 0.11] });
	add('white', { color: [0.86, 0.85, 0.8] });
	add('cream', { color: [0.72, 0.68, 0.55] });
	add('redPaint', { color: [0.62, 0.16, 0.15] });
	add('greenPaint', { color: [0.22, 0.45, 0.34] });
	add('bluePaint', { color: [0.22, 0.34, 0.5] });
	add('yellowPaint', { color: [0.78, 0.62, 0.2] });
	add('orangePaint', { color: [0.78, 0.4, 0.14] });
	add('brass', { color: [0.72, 0.58, 0.27], gloss: 0.35 });
	add('lockerTeal', { color: [0.24, 0.4, 0.45] });
	add('lockerBlue', { color: [0.25, 0.34, 0.5] });
	add('lockerGreen', { color: [0.3, 0.42, 0.32] });
	add('skinArm', { color: [0.75, 0.62, 0.52] });

	/* ---- corridor themes ---- */
	const themeDraw = {
		hospital: { wall: [63, 51, drawHospitalWall], floor: [64, 52, drawHospitalFloor], ceil: [64, 53, drawHospitalCeil], tint: [0.92, 1.0, 0.95] },
		apartments: { wall: [64, 55, drawApartWall], floor: [64, 56, drawApartFloor], ceil: [64, 57, drawApartCeil], tint: [1.0, 0.94, 0.86] },
		parking: { wall: [64, 61, drawParkWall], floor: [64, 62, drawParkFloor], ceil: [64, 63, drawParkCeil], tint: [0.92, 0.96, 1.0] },
		school: { wall: [64, 65, drawSchoolWall], floor: [64, 66, drawSchoolFloor], ceil: [64, 67, drawSchoolCeil], tint: [0.94, 0.97, 1.0] },
		metro: { wall: [64, 71, drawMetroWall], floor: [64, 72, drawMetroFloor], ceil: [64, 73, drawMetroCeil], tint: [0.98, 0.94, 0.88] },
	};
	mat.themes = {};
	for (const [id, d] of Object.entries(themeDraw)) {
		const wallT = makeTex(device, d.wall[0], d.wall[1], d.wall[2], { name: `${id}_wall` });
		const floorT = makeTex(device, d.floor[0], d.floor[1], d.floor[2], { name: `${id}_floor` });
		const ceilT = makeTex(device, d.ceil[0], d.ceil[1], d.ceil[2], { name: `${id}_ceil` });
		mat.themes[id] = {
			wall: std({ map: wallT, color: d.tint, name: `${id}_wall` }),
			floor: std({ map: floorT, color: d.tint, name: `${id}_floor` }),
			ceil: std({ map: ceilT, color: d.tint, name: `${id}_ceil` }),
		};
	}

	/* ---- sign textures ---- */
	const signs = {};
	const signDefs = {
		quiet: { text: 'QUIET', w: 128, h: 48, bg: '#d8d3c0', fg: '#2f5d4a', border: '#2f5d4a', seed: 3 },
		ward: { text: 'WARD B', w: 128, h: 48, bg: '#2f5d4a', fg: '#ddd8c4', border: '#d8d3c0', seed: 4 },
		aptNum: { text: '4A', w: 64, h: 32, bg: '#d3c69c', fg: '#3a2a19', border: '#6b593a', seed: 15 },
		apt: { text: 'MAPLE APTS', w: 192, h: 48, bg: '#3a2415', fg: '#c8a55d', border: '#8a6a31', seed: 5 },
		p3: { text: 'P3', w: 96, h: 96, bg: '#c6a23a', fg: '#1b1a1c', border: '#1b1a1c', seed: 6 },
		exit: { text: 'EXIT', w: 128, h: 48, bg: '#173a2b', fg: '#8fe0a8', border: '#0e241b', seed: 7 },
		school: { text: 'BLACKWOOD', w: 192, h: 48, bg: '#2d4a4a', fg: '#e2d8b8', border: '#a39a7e', seed: 8 },
		class3b: { text: 'ROOM 3B', w: 128, h: 48, bg: '#d5cdb2', fg: '#263c3c', border: '#263c3c', seed: 9 },
		metro: { text: 'LINE 9', w: 128, h: 48, bg: '#243b36', fg: '#e0d3a4', border: '#b08d3e', seed: 10 },
		danger: { text: 'DANGER', w: 128, h: 48, bg: '#c6a23a', fg: '#19181a', border: '#19181a', seed: 11 },
		noexit: { text: 'NO EXIT', w: 128, h: 48, bg: '#18161a', fg: '#c23a30', border: '#5e1c1c', seed: 12 },
		floorT: { text: 'B1', w: 128, h: 64, bg: '#0c0f10', fg: '#e8b23a', border: '#3b2f1c', seed: 13 },
	};
	for (const [key, def] of Object.entries(signDefs)) {
		const built = textMat(device, def, { unlit: true });
		signs[key] = built;
		mat[`sign_${key}`] = built.material;
	}
	mat._signs = signs;
	mat._textures = { metalWallTex, doorTex, elevFloorTex, ceilTex, concreteTex, concreteDarkTex, hazardTex, woodTex, panelTex, fogCardTex, bloodTex };
	mat._std = std;
	mat._makeTex = makeTex;
	return mat;
}

export { std as makeStdMaterial };
