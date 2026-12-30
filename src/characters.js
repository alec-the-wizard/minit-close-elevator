/* ==========================================================================
   Character factory + rigid-part PS1 animation.

   Geometry comes from src/assets/models.js (exported from Blender by
   blender/build_models.py). Each character is six rigid parts -- body, head,
   two arms, two legs -- painted with vertex colours from one fixed palette,
   and animated here in code. Animation time is quantised to ~14 fps, which is
   what gives the stilted, vintage-PS1 motion.
   ========================================================================== */
import {
	Entity, MeshInstance, Geometry, Mesh, StandardMaterial, Color,
} from 'playcanvas';
import { CHARACTERS, PALETTE } from './assets/models.js';

const PALETTE_RGB = Object.values(PALETTE).map((hex) => {
	const n = parseInt(hex.slice(1), 16);
	return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
});

export const SURVIVOR_KEYS = ['survivor_office', 'survivor_nurse', 'survivor_grandma', 'survivor_kid'];
export const MONSTER_KEYS = ['monster_walker', 'monster_ghoul', 'monster_brute'];

/* Per-model posture tuning for the scripted animation below. */
const POSE = {
	survivor_office: { shoulder: 0.06, stride: 0.58, armSwing: 0.5, pack: false },
	survivor_nurse: { shoulder: 0.06, stride: 0.55, armSwing: 0.48, pack: false },
	survivor_grandma: { shoulder: 0.09, stride: 0.38, armSwing: 0.3, pack: true },
	survivor_kid: { shoulder: 0.07, stride: 0.62, armSwing: 0.62, pack: false },
	monster_walker: { hunch: 0.34, look: -0.2, armLift: -1.36, armOut: 0.17, armAsym: 0.14, stride: 0.42, freq: 1.0, lurch: 0.09, tilt: 0.14 },
	monster_ghoul: { hunch: 0.22, look: -0.08, armLift: -1.44, armOut: 0.1, armAsym: 0.08, stride: 0.34, freq: 0.86, lurch: 0.08, tilt: 0.2 },
	monster_brute: { hunch: 0.13, look: 0.06, armLift: -0.94, armOut: 0.33, armAsym: 0.1, stride: 0.34, freq: 0.7, lurch: 0.11, tilt: 0.07 },
};

export function createCharacterLibrary(device) {
	// One material for every character: lighting on, fog on, vertex colours.
	const material = new StandardMaterial();
	material.name = 'characterVertexColor';
	material.diffuse = new Color(1, 1, 1);
	material.diffuseVertexColor = true;
	material.diffuseVertexColorChannel = 'rgb';
	material.vertexColorGamma = true;
	material.gloss = 0;
	material.useFog = true;
	material.update();

	const meshCache = {};

	function buildPartMesh(part) {
		const { v, c, i } = part;
		const triCount = i.length / 3;
		const positions = new Float32Array(triCount * 9);
		const normals = new Float32Array(triCount * 9);
		const colors = new Uint8Array(triCount * 12);   // RGBA8, read by Mesh.setColors32
		const indices = new Uint16Array(triCount * 3);
		let o = 0;
		for (let t = 0; t < triCount; t++) {
			const ia = i[t * 3] * 3, ib = i[t * 3 + 1] * 3, ic = i[t * 3 + 2] * 3;
			const ax = v[ia], ay = v[ia + 1], az = v[ia + 2];
			const bx = v[ib], by = v[ib + 1], bz = v[ib + 2];
			const cx = v[ic], cy = v[ic + 1], cz = v[ic + 2];
			// flat face normal
			const ux = bx - ax, uy = by - ay, uz = bz - az;
			const wx = cx - ax, wy = cy - ay, wz = cz - az;
			let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
			const len = Math.hypot(nx, ny, nz) || 1;
			nx /= len; ny /= len; nz /= len;
			const tri = [[ax, ay, az, c[i[t * 3]]], [bx, by, bz, c[i[t * 3 + 1]]], [cx, cy, cz, c[i[t * 3 + 2]]]];
			for (let k = 0; k < 3; k++) {
				const [px, py, pz, pi] = tri[k];
				positions[o] = px; positions[o + 1] = py; positions[o + 2] = pz;
				normals[o] = nx; normals[o + 1] = ny; normals[o + 2] = nz;
				const col = PALETTE_RGB[pi] || [1, 0, 1];
				const co = (o / 3) * 4;
				colors[co] = Math.round(col[0] * 255);
				colors[co + 1] = Math.round(col[1] * 255);
				colors[co + 2] = Math.round(col[2] * 255);
				colors[co + 3] = 255;
				indices[o / 3] = o / 3;
				o += 3;
			}
		}
		const geo = new Geometry();
		geo.positions = positions;
		geo.normals = normals;
		geo.colors = colors;
		geo.indices = indices;
		const mesh = Mesh.fromGeometry(device, geo);
		// The cache below owns one reference, so destroying every entity that
		// uses this mesh never frees the shared vertex buffers.
		mesh.incRefCount();
		return mesh;
	}

	function getMeshes(key) {
		if (meshCache[key]) return meshCache[key];
		const def = CHARACTERS[key];
		const meshes = {};
		for (const part of def.parts) meshes[part.n] = buildPartMesh(part);
		meshCache[key] = meshes;
		return meshes;
	}

	/**
	 * Spawn a character. The returned handle exposes `entity` (add it to a
	 * parent yourself), `mode`/`speed`, and `update(time)`.
	 */
	function spawn(key, { parent = null, mode = 'walk', speed = 1, phase = 0 } = {}) {
		const def = CHARACTERS[key];
		const meshes = getMeshes(key);
		const root = new Entity(`char_${key}`);
		const parts = {};
		const basePos = {};
		for (const part of def.parts) {
			const e = new Entity(part.n);
			e.addComponent('render', {
				meshInstances: [new MeshInstance(meshes[part.n], material, e)],
				castShadows: false,
				receiveShadows: false,
			});
			e.setLocalPosition(part.o[0], part.o[1], part.o[2]);
			const parentEntity = part.p >= 0 ? parts[def.parts[part.p].n] : root;
			parentEntity.addChild(e);
			parts[part.n] = e;
			basePos[part.n] = [part.o[0], part.o[1], part.o[2]];
		}
		if (parent) parent.addChild(root);

		const c = {
			key, kind: def.kind, name: def.name, height: def.height, root, entity: root, parts, basePos,
			mode, speed, phase, pose: POSE[key],
			update(time) {
				animate(this, Math.floor(time * 14) / 14);
			},
		};
		// initial pose
		animate(c, 0);
		return c;
	}

	function resetPose(c) {
		for (const name of ['body', 'head', 'armL', 'armR', 'legL', 'legR']) {
			const p = c.basePos[name];
			const e = c.parts[name];
			e.setLocalPosition(p[0], p[1], p[2]);
			e.setLocalEulerAngles(0, 0, 0);
		}
	}

	function animate(c, t) {
		resetPose(c);
		const { body, head, armL, armR, legL, legR } = c.parts;
		const bp = c.basePos.body;
		const ph = c.phase;
		const mode = c.mode;
		if (c.kind === 'survivor') {
			const P = c.pose;
			if (mode === 'walk' || mode === 'enter') {
				const k = mode === 'enter' ? 0.55 : 1;
				const p = t * 8.4 * c.speed + ph;
				const s = Math.sin(p);
				legL.setLocalEulerAngles(-s * P.stride * k, 0, 0);
				legR.setLocalEulerAngles(s * P.stride * k, 0, 0);
				armL.setLocalEulerAngles(s * P.armSwing * k, 0, P.shoulder);
				armR.setLocalEulerAngles(-s * P.armSwing * k, 0, -P.shoulder);
				body.setLocalPosition(bp[0], bp[1] + Math.abs(Math.cos(p)) * 0.035 * k, bp[2]);
				body.setLocalEulerAngles(0.07 * k, s * 0.06 * k, s * 0.03 * k);
				head.setLocalEulerAngles(-0.04, -s * 0.05, 0);
			} else if (mode === 'idle') {
				// standing inside the elevator, watching the corridor nervously
				const s = Math.sin(t * 2.2 + ph), s2 = Math.sin(t * 1.1 + ph * 2.3);
				body.setLocalPosition(bp[0], bp[1] + s2 * 0.008, bp[2]);
				body.setLocalEulerAngles(0.04 + s * 0.015, s2 * 0.04, s2 * 0.025);
				head.setLocalEulerAngles(-0.02 + s2 * 0.03, s * 0.32, s * 0.05);
				armL.setLocalEulerAngles(-0.18 + s * 0.05, 0, P.shoulder + 0.02);
				armR.setLocalEulerAngles(P.pack ? -0.35 : -0.18 - s * 0.05, 0, -P.shoulder - 0.02);
				legL.setLocalEulerAngles(0, 0, 0.02);
				legR.setLocalEulerAngles(0, 0, -0.02);
			} else if (mode === 'sad') {
				// left behind: head drops, arms hang
				const s = Math.sin(t * 1.6 + ph);
				body.setLocalEulerAngles(0.12, 0, s * 0.02);
				head.setLocalEulerAngles(0.3, s * 0.1, 0.08);
				armL.setLocalEulerAngles(0.05, 0, 0.04);
				armR.setLocalEulerAngles(0.05, 0, -0.04);
			} else if (mode === 'cheer') {
				const s = Math.sin(t * 11 + ph);
				body.setLocalPosition(bp[0], bp[1] + Math.abs(s) * 0.07, bp[2]);
				armL.setLocalEulerAngles(-2.6, 0, 0.35 + s * 0.15);
				armR.setLocalEulerAngles(-2.6, 0, -0.35 - s * 0.15);
				head.setLocalEulerAngles(-0.25, 0, 0);
			}
			return;
		}

		// ---- monsters ----
		const P = c.pose;
		const q = t * 7.2 * (P.freq || 1) * c.speed + ph;
		if (mode === 'walk') {
			const s = Math.sin(q), l = Math.sin(q * 0.5);
			legL.setLocalEulerAngles(-s * P.stride, 0, 0);
			legR.setLocalEulerAngles(s * P.stride - 0.04, 0, 0);
			body.setLocalPosition(bp[0], bp[1] + Math.abs(Math.cos(q)) * 0.03, bp[2]);
			body.setLocalEulerAngles(P.hunch + l * 0.04, l * 0.14, l * P.lurch);
			head.setLocalEulerAngles(P.look + s * 0.05, -l * 0.2, P.tilt + l * 0.06);
			armL.setLocalEulerAngles(P.armLift + s * P.armAsym, 0, P.armOut + l * 0.06);
			armR.setLocalEulerAngles(P.armLift + P.armAsym * 0.6 - s * P.armAsym, 0, -P.armOut + l * 0.05);
		} else if (mode === 'lurk' || mode === 'stand') {
			// pressed near the glass, swaying and reaching
			const s = Math.sin(t * 2.6 + ph), l = Math.sin(t * 1.3 + ph * 1.7);
			body.setLocalPosition(bp[0], bp[1] + l * 0.015, bp[2]);
			body.setLocalEulerAngles(P.hunch + 0.06 + s * 0.04, l * 0.1, l * 0.07);
			head.setLocalEulerAngles(P.look + 0.05, s * 0.25, P.tilt + s * 0.14);
			armL.setLocalEulerAngles(P.armLift - 0.18 + s * 0.08, 0, P.armOut - 0.02);
			armR.setLocalEulerAngles(P.armLift - 0.1 - s * 0.08, 0, -P.armOut + 0.02);
			if (mode === 'lurk' && c.kind === 'monster_ghoul') {
				armR.setLocalEulerAngles(P.armLift - 0.35 + s * 0.2, 0, -0.14);
			}
		} else if (mode === 'bang') {
			// hammering on the closed door
			const p = t * 17 + ph;
			const a = Math.max(0, Math.sin(p)), b = Math.max(0, Math.sin(p + Math.PI));
			body.setLocalEulerAngles(P.hunch + 0.12 + (a + b) * 0.05, 0, Math.sin(p * 0.5) * 0.06);
			head.setLocalEulerAngles(P.look + 0.1, 0, P.tilt + Math.sin(p) * 0.1);
			armL.setLocalEulerAngles(P.armLift - 0.05 - a * 0.55, 0, P.armOut);
			armR.setLocalEulerAngles(P.armLift - 0.05 - b * 0.55, 0, -P.armOut);
			legL.setLocalEulerAngles(-0.12, 0, 0);
			legR.setLocalEulerAngles(0.12, 0, 0);
		} else if (mode === 'attack') {
			// lunging into the cabin
			const p = t * 20 + ph;
			body.setLocalPosition(bp[0], bp[1] + Math.abs(Math.sin(p)) * 0.04, bp[2]);
			body.setLocalEulerAngles(P.hunch + 0.38 + Math.sin(p) * 0.12, 0, Math.sin(p * 0.5) * 0.12);
			head.setLocalEulerAngles(P.look + 0.25, Math.sin(p * 0.7) * 0.3, P.tilt + Math.sin(p) * 0.2);
			armL.setLocalEulerAngles(-1.9 + Math.sin(p) * 0.5, 0, 0.35);
			armR.setLocalEulerAngles(-1.9 - Math.sin(p) * 0.5, 0, -0.35);
			legL.setLocalEulerAngles(-0.45, 0, 0);
			legR.setLocalEulerAngles(0.4, 0, 0);
		} else if (mode === 'frozen') {
			// tutorial still: keep the last pose, just breathe slightly
			const s = Math.sin(t * 1.8 + ph);
			body.setLocalEulerAngles(P.hunch + 0.02, s * 0.03, 0.02);
			head.setLocalEulerAngles(P.look, 0, P.tilt + s * 0.03);
			armL.setLocalEulerAngles(P.armLift + 0.04, 0, P.armOut);
			armR.setLocalEulerAngles(P.armLift - 0.06, 0, -P.armOut);
		}
	}

	return { spawn, material };
}
