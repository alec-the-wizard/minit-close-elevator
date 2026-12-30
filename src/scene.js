/* ==========================================================================
   Close the Elevator -- the whole 3D world and its simulation.

   Nothing in here knows about the Minit SDK. The scene reports what happens
   through callbacks (hooks) and exposes a tiny API (startTutorial, startRun,
   pressClose, state); main.js turns that into HUD, tutorial hints, audio and
   the final reportResult().

   Layout (PlayCanvas coordinates): the camera sits inside the elevator at
   (0, 1.58, 1.05) looking down -Z. The elevator door is on the plane z=-1.5
   and the corridor runs from there to z=-25 into the fog. Flanking glass
   windows on both sides of the door -- plus long windows on the side walls --
   look out onto the shaft lobby, where a small set of monsters waits at every
   floor and slides past while the lift descends.
   ========================================================================== */
import {
	AppBase, AppOptions, createGraphicsDevice, Entity, Color, StandardMaterial,
	Mesh, MeshInstance, Geometry,
	RenderComponentSystem, CameraComponentSystem, LightComponentSystem,
	FILLMODE_FILL_WINDOW, RESOLUTION_FIXED, FOG_LINEAR,
} from 'playcanvas';
import { createMaterials, paintCanvas, makeTexture } from './textures.js';
import { createCharacterLibrary, SURVIVOR_KEYS, MONSTER_KEYS } from './characters.js';
import { createRng, rngInt, rngPickMany, hashInt } from './rng.js';

/* ---- geometry constants -------------------------------------------------- */
const EYE_Y = 1.58;
const CAM_Z = 1.05;
const DOOR_Z = -1.5;             // inner face of the door wall
const PANEL_Z = -1.575;          // door panels slide just behind the wall
const IN_Z = DOOR_Z + 0.22;      // a body counts as inside once its centre is here
const STOP_Z = DOOR_Z - 0.62;    // where blocked monsters stop and hammer
const CORRIDOR_LEN = 23.5;
const CEIL_Y = 2.72;
const FLOOR_H = 4.6;             // vertical distance between shaft landings
const HALF_W = 1.58;
const DOOR_HALF = 0.53;
const CLOSE_TIME = 0.42;
const OPEN_TIME = 0.4;
const DESCEND_TIME = 1.15;
const TUTORIAL_HOLD = 0.55;
const RUN_SECONDS = 60;
const TARGET_SAVED = 10;
const SPAWN_Z_PEOPLE = -17.5;
const SPAWN_Z_MONSTER = -19.5;

/* Ten places to stand inside the cabin, two columns of five between the
   camera and the door. Kept clear of the camera itself so nobody clips
   through the first-person view. */
const INSIDE_SPOTS = [];
for (let row = 0; row < 5; row++) {
	for (const side of [-1, 1]) {
		INSIDE_SPOTS.push([side * (0.84 + (row % 2) * 0.03), -0.82 + row * 0.37]);
	}
}

/* ---- the five corridors -------------------------------------------------- */
const THEMES = {
	hospital: {
		name: "St. Jude's Ward",
		fog: { color: [0.06, 0.105, 0.088], start: 3.3, end: 14.8 },
		ambient: [0.3, 0.36, 0.33],
		fogCard: [0.36, 0.52, 0.46],
		lights: [
			{ pos: [0, 2.3, -3.4], color: [0.72, 0.96, 0.83], intensity: 1.95, range: 8.5, flicker: 0.08 },
			{ pos: [0, 2.3, -8.6], color: [0.64, 0.92, 0.8], intensity: 1.75, range: 9.0, flicker: 0.55 },
			{ pos: [0, 2.3, -14.2], color: [0.7, 0.94, 0.82], intensity: 1.45, range: 8.5, flicker: 0.06 },
		],
	},
	apartments: {
		name: 'Maple Apartments',
		fog: { color: [0.075, 0.045, 0.032], start: 3.2, end: 14.4 },
		ambient: [0.34, 0.27, 0.22],
		fogCard: [0.44, 0.31, 0.21],
		lights: [
			{ pos: [0, 2.25, -3.0], color: [1.0, 0.64, 0.34], intensity: 2.0, range: 8.0, flicker: 0.34 },
			{ pos: [0, 2.25, -8.4], color: [1.0, 0.68, 0.38], intensity: 1.8, range: 8.5, flicker: 0.06 },
			{ pos: [0, 2.25, -13.6], color: [0.95, 0.6, 0.3], intensity: 1.5, range: 8.5, flicker: 0.15 },
		],
	},
	parking: {
		name: 'Parking P3',
		fog: { color: [0.038, 0.048, 0.065], start: 3.8, end: 15.4 },
		ambient: [0.28, 0.31, 0.37],
		fogCard: [0.24, 0.28, 0.36],
		lights: [
			{ pos: [0, 2.3, -3.8], color: [0.72, 0.84, 1.0], intensity: 1.95, range: 9.0, flicker: 0.06 },
			{ pos: [0, 2.3, -9.6], color: [0.7, 0.82, 1.0], intensity: 1.75, range: 9.0, flicker: 0.45 },
			{ pos: [-0.6, 2.2, -14.4], color: [1.0, 0.28, 0.2], intensity: 1.5, range: 8.0, flicker: 0.14 },
		],
	},
	school: {
		name: 'Blackwood Elementary',
		fog: { color: [0.038, 0.058, 0.085], start: 3.4, end: 14.9 },
		ambient: [0.3, 0.33, 0.38],
		fogCard: [0.26, 0.33, 0.42],
		lights: [
			{ pos: [0, 2.3, -3.6], color: [0.78, 0.9, 1.0], intensity: 1.95, range: 8.5, flicker: 0.08 },
			{ pos: [0, 2.3, -8.6], color: [0.72, 0.86, 1.0], intensity: 1.75, range: 9.0, flicker: 0.5 },
			{ pos: [0, 2.3, -14.2], color: [0.78, 0.9, 1.0], intensity: 1.45, range: 8.5, flicker: 0.06 },
		],
	},
	metro: {
		name: 'Metro Line 9',
		fog: { color: [0.07, 0.045, 0.04], start: 3.3, end: 14.6 },
		ambient: [0.31, 0.28, 0.28],
		fogCard: [0.42, 0.32, 0.25],
		lights: [
			{ pos: [0, 2.25, -3.6], color: [1.0, 0.8, 0.52], intensity: 1.95, range: 8.5, flicker: 0.36 },
			{ pos: [0, 2.25, -9.0], color: [0.96, 0.78, 0.52], intensity: 1.75, range: 9.0, flicker: 0.06 },
			{ pos: [0.5, 2.2, -14.2], color: [1.0, 0.42, 0.28], intensity: 1.45, range: 8.5, flicker: 0.15 },
		],
	},
};
const THEME_IDS = ['hospital', 'apartments', 'parking', 'school', 'metro'];
const TUTORIAL_THEME = 'apartments';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const deg = (rad) => rad * 57.29578;

export async function createScene(canvas, { seed = 1337, hooks = {} } = {}) {
	const emit = (name, ...args) => { if (hooks[name]) hooks[name](...args); };

	/* ---- PlayCanvas boot -------------------------------------------------- */
	const device = await createGraphicsDevice(canvas, {
		deviceTypes: ['webgl2'],
		antialias: false,
		alpha: false,
		powerPreference: 'high-performance',
	});
	const options = new AppOptions();
	options.graphicsDevice = device;
	options.componentSystems = [RenderComponentSystem, CameraComponentSystem, LightComponentSystem];
	options.resourceHandlers = [];
	const app = new AppBase(canvas);
	app.init(options);
	app.setCanvasFillMode(FILLMODE_FILL_WINDOW);
	app.setCanvasResolution(RESOLUTION_FIXED, 256, 400);
	app.scene.fog.type = FOG_LINEAR;
	app.scene.fog.color = new Color(0.04, 0.05, 0.06);
	app.scene.fog.start = 3.5;
	app.scene.fog.end = 15;
	app.scene.ambientLight = new Color(0.3, 0.32, 0.34);

	const camera = new Entity('camera');
	camera.addComponent('camera', {
		clearColor: new Color(0.02, 0.025, 0.03),
		fov: 85,
		nearClip: 0.05,
		farClip: 70,
	});
	camera.setPosition(0, EYE_Y, CAM_Z);
	camera.setEulerAngles(-3.2, 0, 0);
	app.root.addChild(camera);

	/* ---- lights: one in the cabin, three along the active corridor -------- */
	const elevLight = new Entity('elevLight');
	elevLight.addComponent('light', {
		type: 'omni', color: new Color(0.82, 0.95, 0.86), intensity: 1.75, range: 12.5, castShadows: false,
	});
	elevLight.setPosition(0, 2.45, 0.0);
	app.root.addChild(elevLight);
	const ELEV_LIGHT = { color: [0.82, 0.95, 0.86], intensity: 1.75 };

	const corridorLights = [];
	for (let i = 0; i < 3; i++) {
		const l = new Entity(`corridorLight${i}`);
		l.addComponent('light', { type: 'omni', color: new Color(1, 1, 1), intensity: 1.5, range: 8.5, castShadows: false });
		l.setPosition(0, 2.3, -3.5 - i * 5.5);
		app.root.addChild(l);
		corridorLights.push({ entity: l, base: { color: [1, 1, 1], intensity: 1.5, range: 8.5, flicker: 0 } });
	}

	/* ---- materials, characters, shared meshes ----------------------------- */
	const mats = createMaterials(device);
	const charLib = createCharacterLibrary(device);

	const quadCache = new Map();
	function quad(w, h, u = 1, v = 1) {
		const key = `${w.toFixed(3)}|${h.toFixed(3)}|${u}|${v}`;
		let mesh = quadCache.get(key);
		if (mesh) return mesh;
		const hw = w / 2, hh = h / 2;
		const geo = new Geometry();
		geo.positions = new Float32Array([-hw, -hh, 0, hw, -hh, 0, hw, hh, 0, -hw, hh, 0]);
		geo.normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
		geo.uvs = new Float32Array([0, 0, u, 0, u, v, 0, v]);
		geo.indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
		mesh = Mesh.fromGeometry(device, geo);
		mesh.incRefCount();                 // cache keeps the shared buffers alive
		quadCache.set(key, mesh);
		return mesh;
	}
	function addQuad(parent, name, mesh, material, pos, euler = [0, 0, 0]) {
		const e = new Entity(name);
		e.addComponent('render', {
			meshInstances: [new MeshInstance(mesh, material, e)], castShadows: false, receiveShadows: false,
		});
		e.setLocalPosition(pos[0], pos[1], pos[2]);
		e.setLocalEulerAngles(euler[0], euler[1], euler[2]);
		parent.addChild(e);
		return e;
	}
	function quadE(parent, name, material, w, h, u, v, pos, euler) {
		return addQuad(parent, name, quad(w, h, u, v), material, pos, euler);
	}
	function addBox(parent, name, pos, size, material, euler) {
		const e = new Entity(name);
		e.addComponent('render', { type: 'box', material, castShadows: false, receiveShadows: false });
		e.setLocalPosition(pos[0], pos[1], pos[2]);
		e.setLocalScale(size[0], size[1], size[2]);
		if (euler) e.setLocalEulerAngles(euler[0], euler[1], euler[2]);
		parent.addChild(e);
		return e;
	}
	function addCyl(parent, name, pos, diameter, height, material, euler) {
		const e = new Entity(name);
		e.addComponent('render', { type: 'cylinder', material, castShadows: false, receiveShadows: false });
		e.setLocalPosition(pos[0], pos[1], pos[2]);
		e.setLocalScale(diameter, height, diameter);
		if (euler) e.setLocalEulerAngles(euler[0], euler[1], euler[2]);
		parent.addChild(e);
		return e;
	}
	function addCone(parent, name, pos, diameter, height, material, euler) {
		const e = new Entity(name);
		e.addComponent('render', { type: 'cone', material, castShadows: false, receiveShadows: false });
		e.setLocalPosition(pos[0], pos[1], pos[2]);
		e.setLocalScale(diameter, height, diameter);
		if (euler) e.setLocalEulerAngles(euler[0], euler[1], euler[2]);
		parent.addChild(e);
		return e;
	}
	function addSphere(parent, name, pos, diameter, material) {
		const e = new Entity(name);
		e.addComponent('render', { type: 'sphere', material, castShadows: false, receiveShadows: false });
		e.setLocalPosition(pos[0], pos[1], pos[2]);
		e.setLocalScale(diameter, diameter, diameter);
		parent.addChild(e);
		return e;
	}
	function addWallSign(parent, material, side, x, y, z, w, h) {
		// side = -1 on the left wall (facing +X), +1 on the right wall (facing -X)
		return addQuad(parent, 'sign', quad(w, h, 1, 1), material, [side * (Math.abs(x) - 0.012), y, z], [0, side > 0 ? -90 : 90, 0]);
	}
	function addFloorDecal(parent, material, x, z, size, yaw = 0) {
		return addQuad(parent, 'decal', quad(size, size, 1, 1), material, [x, 0.012, z], [-90, yaw, 0]);
	}
	function addBlood(parent, x, y, z, w, h, yaw = 0, tilt = 0) {
		return addQuad(parent, 'blood', quad(w, h, 1, 1), mats.bloodDecal, [x, y, z], [tilt, yaw, 0]);
	}

	/* ======================================================================
	   ELEVATOR CABIN
	   ====================================================================== */
	const cabin = new Entity('cabin');
	app.root.addChild(cabin);
	const wallMat = mats.metalWall;

	function cabinWall(name, x, y, z, w, h, euler, u = null) {
		return quadE(cabin, name, wallMat, w, h, u ?? w / 1.35, 1, [x, y, z], euler);
	}
	// floor & ceiling
	quadE(cabin, 'floor', mats.elevFloor, HALF_W * 2, 3.14, 2.4, 2.3, [0, 0, 0.04], [-90, 0, 0]);
	quadE(cabin, 'ceil', mats.elevCeil, HALF_W * 2, 3.14, 2.4, 2.3, [0, CEIL_Y, 0.04], [90, 0, 0]);
	// back wall (behind the camera)
	quadE(cabin, 'backWall', wallMat, HALF_W * 2, CEIL_Y, 2.4, 1, [0, CEIL_Y / 2, 1.6], [0, 180, 0]);
	// skirting
	addBox(cabin, 'skirtF', [0, 0.06, -1.47], [HALF_W * 2, 0.12, 0.06], mats.metalTrim);
	addBox(cabin, 'skirtL', [-1.55, 0.06, 0.05], [0.06, 0.12, 3.1], mats.metalTrim);
	addBox(cabin, 'skirtR', [1.55, 0.06, 0.05], [0.06, 0.12, 3.1], mats.metalTrim);

	/* Front wall (z = DOOR_Z) with a 1.06 m doorway and two flanking windows.
	   Wall pieces are quads so the metal texture keeps its panel proportions. */
	const FZ = DOOR_Z;
	const DOOR_TOP = 2.12;
	const WIN = { x0: 1.10, x1: 1.48, y0: 0.82, y1: 2.28 };
	for (const side of [-1, 1]) {
		// header strip above the door
		cabinWall(`header`, 0, (DOOR_TOP + CEIL_Y) / 2, FZ, DOOR_HALF * 2, CEIL_Y - DOOR_TOP, [0, 0, 0], 0.8);
		// strip between door and window, full height (hides the parked door panel)
		const innerX = side * (DOOR_HALF + WIN.x0) / 2;
		cabinWall(`pierIn`, innerX, CEIL_Y / 2, FZ, WIN.x0 - DOOR_HALF, CEIL_Y, [0, 0, 0], 0.42);
		// outer strip beside the window
		cabinWall(`pierOut`, side * (WIN.x1 + HALF_W) / 2, CEIL_Y / 2, FZ, HALF_W - WIN.x1, CEIL_Y, [0, 0, 0], 0.1);
		// below and above the window
		cabinWall(`winBelow`, side * (WIN.x0 + WIN.x1) / 2, WIN.y0 / 2, FZ, WIN.x1 - WIN.x0, WIN.y0, [0, 0, 0], 0.4);
		cabinWall(`winAbove`, side * (WIN.x0 + WIN.x1) / 2, (WIN.y1 + CEIL_Y) / 2, FZ, WIN.x1 - WIN.x0, CEIL_Y - WIN.y1, [0, 0, 0], 0.4);
		// actual pane (slightly outside the wall plane)
		quadE(cabin, 'glassF', mats.glass, WIN.x1 - WIN.x0, WIN.y1 - WIN.y0, 1, 1,
			[side * (WIN.x0 + WIN.x1) / 2, (WIN.y0 + WIN.y1) / 2, FZ - 0.03], [0, 0, 0]);
		// streaks of light on the glass
		quadE(cabin, 'streakF', mats.glassStreak, 0.08, 0.9, 1, 1,
			[side * (WIN.x0 + WIN.x1) / 2 - 0.06, 1.6, FZ - 0.02], [0, 0, 18 * side]);
		// window frame
		const fx = side * (WIN.x0 + WIN.x1) / 2, fw = WIN.x1 - WIN.x0, fh = WIN.y1 - WIN.y0;
		addBox(cabin, 'winFrameT', [fx, WIN.y1 - 0.02, FZ - 0.01], [fw + 0.08, 0.06, 0.1], mats.metalLight);
		addBox(cabin, 'winFrameB', [fx, WIN.y0 + 0.02, FZ - 0.01], [fw + 0.08, 0.06, 0.1], mats.metalLight);
		addBox(cabin, 'winFrameL', [side * (WIN.x0 - 0.01), (WIN.y0 + WIN.y1) / 2, FZ - 0.01], [0.06, fh + 0.06, 0.1], mats.metalLight);
		addBox(cabin, 'winFrameR', [side * (WIN.x1 + 0.01), (WIN.y0 + WIN.y1) / 2, FZ - 0.01], [0.06, fh + 0.06, 0.1], mats.metalLight);
		addBox(cabin, 'winBar', [fx, 1.5, FZ - 0.01], [fw, 0.035, 0.07], mats.metalLight);

		// side wall with a long window (z from -1.3 to 0.3, y 0.82..2.28)
		const SX = side * HALF_W;
		const SZ0 = -1.3, SZ1 = 0.3;
		const wy0 = 0.82, wy1 = 2.28;
		const zMid = (SZ0 + SZ1) / 2, wLen = SZ1 - SZ0;
		// below window
		cabinWall(`sideBelow`, SX, wy0 / 2, zMid, wLen, wy0, [0, side > 0 ? -90 : 90, 0], 1.2);
		// above window
		cabinWall(`sideAbove`, SX, (wy1 + CEIL_Y) / 2, zMid, wLen, CEIL_Y - wy1, [0, side > 0 ? -90 : 90, 0], 1.2);
		// front segment between front wall and window
		cabinWall(`sideFront`, SX, CEIL_Y / 2, (FZ + SZ0) / 2, SZ0 - FZ, CEIL_Y, [0, side > 0 ? -90 : 90, 0], 0.2);
		// rear segment behind the window
		cabinWall(`sideRear`, SX, CEIL_Y / 2, (SZ1 + 1.6) / 2, 1.6 - SZ1, CEIL_Y, [0, side > 0 ? -90 : 90, 0], 0.8);
		// side glass
		quadE(cabin, 'glassS', mats.glass, wLen, wy1 - wy0, 1, 1,
			[side * (HALF_W + 0.03), (wy0 + wy1) / 2, zMid], [0, side > 0 ? -90 : 90, 0]);
		quadE(cabin, 'streakS', mats.glassStreak, 0.1, 1.0, 1, 1,
			[side * (HALF_W + 0.02), 1.65, zMid - 0.2], [0, side > 0 ? -90 : 90, 22]);
		addBox(cabin, 'sFrameT', [SX - side * 0.01, wy1 - 0.02, zMid], [0.1, 0.06, wLen + 0.08], mats.metalLight);
		addBox(cabin, 'sFrameB', [SX - side * 0.01, wy0 + 0.02, zMid], [0.1, 0.06, wLen + 0.08], mats.metalLight);
		addBox(cabin, 'sFrameF', [SX - side * 0.01, (wy0 + wy1) / 2, SZ0 - 0.02], [0.1, wy1 - wy0 + 0.06, 0.06], mats.metalLight);
		addBox(cabin, 'sFrameR', [SX - side * 0.01, (wy0 + wy1) / 2, SZ1 + 0.02], [0.1, wy1 - wy0 + 0.06, 0.06], mats.metalLight);
		addBox(cabin, 'sBar', [SX - side * 0.01, 1.5, zMid], [0.07, 0.035, wLen], mats.metalLight);
		// grab rail under the side window
		addCyl(cabin, 'rail', [side * (HALF_W - 0.09), 0.74, zMid + 0.25], 0.045, 2.1, mats.metalLight, [90, 0, 0]);
		addBox(cabin, 'railM1', [side * (HALF_W - 0.04), 0.74, zMid - 0.55], [0.1, 0.05, 0.05], mats.metalTrim);
		addBox(cabin, 'railM2', [side * (HALF_W - 0.04), 0.74, zMid + 1.05], [0.1, 0.05, 0.05], mats.metalTrim);
	}

	// door jamb + lintel frames
	addBox(cabin, 'jambL', [-DOOR_HALF - 0.035, DOOR_TOP / 2, DOOR_Z - 0.02], [0.07, DOOR_TOP, 0.16], mats.metalLight);
	addBox(cabin, 'jambR', [DOOR_HALF + 0.035, DOOR_TOP / 2, DOOR_Z - 0.02], [0.07, DOOR_TOP, 0.16], mats.metalLight);
	addBox(cabin, 'lintel', [0, DOOR_TOP + 0.035, DOOR_Z - 0.02], [DOOR_HALF * 2 + 0.14, 0.07, 0.16], mats.metalLight);
	// dark threshold strip
	addBox(cabin, 'threshold', [0, 0.012, DOOR_Z - 0.04], [DOOR_HALF * 2, 0.024, 0.2], mats.metalTrim);
	// corridor floor continues from the threshold
	// button panel on the right pier
	addQuad(cabin, 'btnPanel', quad(0.17, 0.34, 1, 1), mats.panel, [0.83, 1.32, DOOR_Z + 0.01], [0, 0, 0]);
	// button panel on the left pier: a scratched warning plate
	addQuad(cabin, 'warnPlate', quad(0.26, 0.2, 1, 1), mats.sign_danger, [-0.83, 1.55, DOOR_Z + 0.01], [0, 0, 0]);

	// floor indicator above the door (dynamic canvas texture)
	const indicatorCanvas = paintCanvas(128, 48, 5, (ctx) => {
		ctx.fillStyle = '#081010'; ctx.fillRect(0, 0, 128, 48);
	});
	const indicatorTex = makeTexture(device, indicatorCanvas, { repeat: false, name: 'indicator' });
	const indicatorMat = new StandardMaterial();
	indicatorMat.useLighting = false;
	indicatorMat.diffuse = new Color(1, 1, 1);
	indicatorMat.diffuseMap = indicatorTex;
	indicatorMat.useFog = true;
	indicatorMat.update();
	addBox(cabin, 'indicatorFrame', [0, 2.4, DOOR_Z + 0.012], [0.8, 0.3, 0.05], mats.metalTrim);
	addQuad(cabin, 'indicator', quad(0.7, 0.24, 1, 1), indicatorMat, [0, 2.4, DOOR_Z + 0.045], [0, 0, 0]);
	function setIndicator(label) {
		const ctx = indicatorCanvas.getContext('2d');
		ctx.fillStyle = '#07100f'; ctx.fillRect(0, 0, 128, 48);
		ctx.fillStyle = '#d8a23a';
		ctx.font = 'bold 34px "Courier New", monospace';
		ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
		ctx.fillText(`▼ ${label}`, 64, 26);
		// LED scanlines
		ctx.fillStyle = 'rgba(0,0,0,0.28)';
		for (let y = 0; y < 48; y += 3) ctx.fillRect(0, y, 128, 1);
		indicatorTex.setSource(indicatorCanvas);
	}

	// ceiling light
	addBox(cabin, 'ceilLampFrame', [0, CEIL_Y - 0.035, -0.1], [1.04, 0.05, 0.62], mats.metalTrim);
	addBox(cabin, 'ceilLamp', [0, CEIL_Y - 0.065, -0.1], [0.9, 0.035, 0.48], mats.lampGreen);

	// sliding door panels
	const doorL = addBox(cabin, 'doorL', [-0.2675, DOOR_TOP / 2, PANEL_Z], [0.55, DOOR_TOP, 0.06], mats.doorSteel);
	const doorR = addBox(cabin, 'doorR', [0.2675, DOOR_TOP / 2, PANEL_Z], [0.55, DOOR_TOP, 0.06], mats.doorSteel);
	function setDoorOpen(open) {
		const off = 0.2675 + 0.5375 * open;
		doorL.setLocalPosition(-off, DOOR_TOP / 2, PANEL_Z);
		doorR.setLocalPosition(off, DOOR_TOP / 2, PANEL_Z);
	}
	setDoorOpen(0);

	/* ======================================================================
	   CORRIDORS
	   ====================================================================== */
	const corridors = {};
	const fogCardsByTheme = {};
	for (const id of THEME_IDS) {
		const g = new Entity(`corridor_${id}`);
		g.enabled = false;
		app.root.addChild(g);
		corridors[id] = g;
		fogCardsByTheme[id] = [];
	}

	const MID_Z = DOOR_Z - CORRIDOR_LEN / 2;

	/* The corridor walls start a little way in front of the elevator (at
	   VEST_Z), leaving a short open vestibule on each side of the doorway.
	   That gap is what the flanking windows look into: the waiting monsters
	   stand in it, in front of the lobby's back wall. From inside the cabin
	   the doorway only reveals the corridor proper, which still reads as a
	   single enclosed tube. */
	const VEST_Z = -3.0;
	const WALL_LEN = VEST_Z - (DOOR_Z - CORRIDOR_LEN);
	const WALL_MID_Z = (VEST_Z + DOOR_Z - CORRIDOR_LEN) / 2;

	function buildShell(g, id) {
		const tm = mats.themes[id];
		quadE(g, 'floor', tm.floor, 2.8, CORRIDOR_LEN, 2, 15, [0, 0.004, MID_Z], [-90, 0, 0]);
		quadE(g, 'ceil', tm.ceil, 2.8, WALL_LEN, 2, 14, [0, CEIL_Y, WALL_MID_Z], [90, 0, 0]);
		quadE(g, 'wallL', tm.wall, WALL_LEN, CEIL_Y, 14, 1, [-1.4, CEIL_Y / 2, WALL_MID_Z], [0, 90, 0]);
		quadE(g, 'wallR', tm.wall, WALL_LEN, CEIL_Y, 14, 1, [1.4, CEIL_Y / 2, WALL_MID_Z], [0, -90, 0]);
		quadE(g, 'end', mats.void, 3.4, 3.4, 1, 1, [0, 1.5, DOOR_Z - CORRIDOR_LEN - 0.1], [0, 0, 0]);
		addBox(g, 'baseL', [-1.37, 0.065, WALL_MID_Z], [0.06, 0.13, WALL_LEN], mats.rubber);
		addBox(g, 'baseR', [1.37, 0.065, WALL_MID_Z], [0.06, 0.13, WALL_LEN], mats.rubber);
		// fog banks near the far end
		const cards = [
			[-9.2, 0.25, 2.25, 1.5, 0.8], [-10.6, -0.15, 3.0, 3.2, 1.35], [-13.4, 0.18, 3.1, 3.3, 1.35],
			[-16.2, -0.05, 3.2, 3.4, 1.4], [-18.6, 0.1, 3.2, 3.4, 1.4],
		];
		for (const [z, x, w, h, y] of cards) {
			const e = quadE(g, 'fogCard', mats.fogCard, w, h, 1, 1, [x, y, z], [0, 0, 0]);
			fogCardsByTheme[id].push({ e, x, y, z, phase: z * 1.7 });
		}
	}

	/* ---- shared prop helpers ---------------------------------------------- */
	function addDoor(g, side, z, opts = {}) {
		const { slab = mats.white, frame = mats.metalLight, width = 0.92, height = 2.04, windowMat = null,
			knob = mats.brass, signMat = null, signY = 2.36, tilt = 0, panels = 0, kick = false } = opts;
		const fx = side * (1.4 - 0.055);
		addBox(g, 'dFrameL', [fx, height / 2, z - width / 2 - 0.055], [0.1, height + 0.1, 0.1], frame);
		addBox(g, 'dFrameR', [fx, height / 2, z + width / 2 + 0.055], [0.1, height + 0.1, 0.1], frame);
		addBox(g, 'dFrameT', [fx, height + 0.06, z], [0.11, 0.1, width + 0.22], frame);
		addBox(g, 'dSlab', [side * (1.4 - 0.028), height / 2 + 0.01, z], [0.065, height, width], slab, [tilt, 0, 0]);
		addBox(g, 'dKnob', [side * (1.4 - 0.085), 1.02, z - width * 0.36], [0.06, 0.08, 0.07], knob);
		if (panels) {
			for (const pz of [-width * 0.22, width * 0.22]) {
				for (const py of [0.52, 1.55]) {
					addBox(g, 'dPanel', [side * (1.4 - 0.068), py, z + pz], [0.02, panels, width * 0.32], mats.metalTrim);
				}
			}
		}
		if (windowMat) addBox(g, 'dWindow', [side * 1.365, 1.56, z], [0.03, 0.4, width * 0.46], windowMat);
		if (kick) addBox(g, 'dKick', [side * (1.4 - 0.072), 0.12, z], [0.03, 0.22, width - 0.04], mats.metalLight);
		if (signMat) addQuad(g, 'dSign', quad(width * 0.72, 0.24, 1, 1), signMat, [side * 1.39, signY, z], [0, side > 0 ? -90 : 90, 0]);
	}
	function addFluorescent(g, z, x, y, len, mat, frameMat = mats.metalTrim) {
		addBox(g, 'tubeFrame', [x, y, z], [len + 0.12, 0.05, 0.32], frameMat);
		addBox(g, 'tube', [x, y - 0.035, z], [len, 0.035, 0.2], mat);
	}
	function addSconce(g, side, z, y = 1.95) {
		addBox(g, 'sconceBase', [side * 1.37, y, z], [0.06, 0.26, 0.12], mats.darkMetal);
		addBox(g, 'sconceGlass', [side * 1.3, y + 0.02, z], [0.1, 0.17, 0.11], mats.lampWarm);
		addBox(g, 'sconceCap', [side * 1.31, y + 0.13, z], [0.14, 0.045, 0.15], mats.metalTrim);
		addBox(g, 'sconceCap2', [side * 1.31, y - 0.09, z], [0.14, 0.04, 0.15], mats.metalTrim);
	}
	function addPillar(g, x, z, mat = mats.concrete, hazardBand = true) {
		addBox(g, 'pillar', [x, CEIL_Y / 2, z], [0.42, CEIL_Y, 0.44], mat);
		if (hazardBand) {
			addBox(g, 'pillarBand', [x, 0.52, z], [0.46, 0.44, 0.48], mats.hazard);
			addBox(g, 'pillarCap', [x, 2.6, z], [0.5, 0.14, 0.52], mats.metalTrim);
		}
	}

	/* ---- hospital ---------------------------------------------------------- */
	{
		const g = corridors.hospital;
		buildShell(g, 'hospital');
		addFluorescent(g, -3.3, 0, 2.65, 1.0, mats.lampGreen);
		addFluorescent(g, -8.5, 0.08, 2.65, 1.0, mats.lampOff);
		addFluorescent(g, -14.0, -0.06, 2.65, 1.0, mats.lampGreen);
		// doors
		addDoor(g, -1, -5.7, { slab: mats.white, frame: mats.metalLight, windowMat: mats.lampOff, signMat: mats.sign_ward, kick: true });
		addDoor(g, 1, -11.4, { slab: mats.greenPaint, frame: mats.metalLight, windowMat: mats.lampOff, signMat: mats.sign_quiet, kick: true });
		// green cross on the left wall
		addWallSign(g, mats.sign_quiet, -1, 1.39, 1.85, -3.75, 0.78, 0.3);
		addBox(g, 'crossV', [-1.385, 1.42, -4.72], [0.03, 0.26, 0.09], mats.greenPaint);
		addBox(g, 'crossH', [-1.385, 1.42, -4.72], [0.03, 0.09, 0.26], mats.greenPaint);
		addBox(g, 'crossVw', [-1.365, 1.42, -4.72], [0.03, 0.19, 0.055], mats.white);
		addBox(g, 'crossHw', [-1.365, 1.42, -4.72], [0.03, 0.055, 0.19], mats.white);
		// gurney on the left
		const gx = -0.98, gz = -4.25;
		addBox(g, 'gurneyFrame', [gx, 0.66, gz], [0.72, 0.08, 1.95], mats.metalLight);
		addBox(g, 'gurneyBed', [gx, 0.77, gz], [0.7, 0.14, 1.88], mats.bedSheet);
		addBox(g, 'gurneyStain', [gx, 0.845, gz - 0.25], [0.71, 0.02, 0.72], mats.sheetBlood);
		addBox(g, 'gurneyPillow', [gx, 0.87, gz - 0.72], [0.52, 0.1, 0.32], mats.white);
		addBox(g, 'gurneyRail', [gx - 0.37, 0.92, gz], [0.04, 0.06, 1.5], mats.metalLight);
		addBox(g, 'gurneyRail2', [gx + 0.37, 0.92, gz], [0.04, 0.06, 1.5], mats.metalLight);
		for (const lz of [-0.82, 0.82]) {
			for (const lx of [-0.3, 0.3]) {
				addCyl(g, 'gurneyLeg', [gx + lx, 0.34, gz + lz], 0.05, 0.6, mats.metalLight);
				addCyl(g, 'gurneyWheel', [gx + lx, 0.06, gz + lz], 0.11, 0.05, mats.rubber, [0, 0, 90]);
			}
		}
		// IV drip stand on the right
		const ix = 1.06, iz = -6.9;
		addCyl(g, 'ivPole', [ix, 0.88, iz], 0.035, 1.76, mats.metalLight);
		addCyl(g, 'ivBase', [ix, 0.03, iz], 0.36, 0.05, mats.metalTrim);
		addBox(g, 'ivHook', [ix - 0.1, 1.72, iz], [0.24, 0.025, 0.025], mats.metalLight);
		addBox(g, 'ivBag', [ix - 0.19, 1.52, iz], [0.035, 0.26, 0.15], mats.bedSheet);
		addBox(g, 'ivBagBlood', [ix - 0.19, 1.44, iz], [0.037, 0.1, 0.12], mats.sheetBlood);
		// wall rails
		addCyl(g, 'wallRailR', [1.32, 0.98, -3.9], 0.04, 2.6, mats.metalLight, [90, 0, 0]);
		addCyl(g, 'wallRailL', [-1.32, 0.98, -8.0], 0.04, 2.8, mats.metalLight, [90, 0, 0]);
		addCyl(g, 'wallRailR2', [1.32, 0.98, -8.0], 0.04, 2.6, mats.metalLight, [90, 0, 0]);
		// grime & blood
		addBlood(g, 1.385, 1.2, -3.9, 1.0, 1.0, -90);
		addFloorDecal(g, mats.bloodDecal, -0.2, -5.4, 1.15, 25);
		addFloorDecal(g, mats.bloodDecal, 0.35, -9.6, 1.3, -40);
		addWallSign(g, mats.sign_quiet, 1, 1.39, 1.9, -8.6, 0.7, 0.27);
	}

	/* ---- apartments -------------------------------------------------------- */
	{
		const g = corridors.apartments;
		buildShell(g, 'apartments');
		// warm sconces
		addSconce(g, -1, -3.5); addSconce(g, 1, -8.3); addSconce(g, -1, -13.5);
		// apartment doors
		addDoor(g, 1, -5.2, { slab: mats.wood, frame: mats.darkBrown, knob: mats.brass, signY: 2.3, tilt: 0 });
		addDoor(g, -1, -4.35, { slab: mats.wood, frame: mats.metalTrim, knob: mats.brass, signY: 2.3 });
		addDoor(g, -1, -10.0, { slab: mats.wood, frame: mats.metalTrim, knob: mats.brass, signY: 2.3, tilt: 0.02 });
		addDoor(g, 1, -11.6, { slab: mats.wood, frame: mats.metalTrim, knob: mats.brass, signY: 2.3 });
		// door number plates (small light squares on the wall beside the doors)
		for (const [side, z] of [[1, -4.55], [-1, -3.77], [-1, -9.35], [1, -10.95]]) {
			addQuad(g, 'aptNum', quad(0.2, 0.11, 1, 1), mats.sign_aptNum, [side * 1.39, 1.62, z], [0, side > 0 ? -90 : 90, 0]);
		}
		// hall table, lamp and dead plant on the right
		const tx = 1.02, tz = -3.88;
		addBox(g, 'tableTop', [tx, 0.78, tz], [0.56, 0.06, 0.86], mats.wood);
		for (const [lx, lz] of [[-0.22, -0.36], [0.22, -0.36], [-0.22, 0.36], [0.22, 0.36]]) {
			addBox(g, 'tableLeg', [tx + lx, 0.38, tz + lz], [0.05, 0.76, 0.05], mats.metalTrim);
		}
		addBox(g, 'drawer', [tx, 0.66, tz + 0.1], [0.5, 0.18, 0.55], mats.metalTrim);
		addBox(g, 'drawerKnob', [tx - 0.26, 0.66, tz + 0.1], [0.03, 0.04, 0.12], mats.brass);
		// small lamp on the table
		addCyl(g, 'tableLampBase', [tx + 0.02, 0.84, tz - 0.22], 0.14, 0.1, mats.brass);
		addCyl(g, 'tableLampStem', [tx + 0.02, 0.98, tz - 0.22], 0.035, 0.24, mats.brass);
		addCone(g, 'tableLampShade', [tx + 0.02, 1.15, tz - 0.22], 0.34, 0.24, mats.cream);
		// vase with dead twigs
		addCyl(g, 'vase', [tx - 0.1, 0.91, tz + 0.24], 0.13, 0.2, mats.bluePaint);
		addBox(g, 'twig1', [tx - 0.08, 1.12, tz + 0.24], [0.03, 0.32, 0.03], mats.darkBrown, [0, 0, 14]);
		addBox(g, 'twig2', [tx - 0.13, 1.08, tz + 0.26], [0.03, 0.26, 0.03], mats.metalTrim, [10, 0, -24]);
		// radiator on the left
		for (let i = 0; i < 9; i++) {
			addCyl(g, 'radiator', [-1.28, 0.42, -6.2 + i * 0.13], 0.065, 0.62, mats.metalLight);
		}
		addBox(g, 'radPipeT', [-1.28, 0.75, -5.68], [0.06, 0.05, 1.25], mats.metalLight);
		addBox(g, 'radPipeB', [-1.28, 0.1, -5.68], [0.06, 0.05, 1.25], mats.metalLight);
		// crooked picture frames
		addBox(g, 'frame1', [-1.35, 1.62, -7.7], [0.06, 0.56, 0.74], mats.darkMetal, [9, 0, 0]);
		addBox(g, 'frame1Art', [-1.31, 1.62, -7.7], [0.02, 0.42, 0.6], mats.greenPaint, [9, 0, 0]);
		addBox(g, 'frame2', [1.35, 1.72, -6.9], [0.06, 0.46, 0.66], mats.metalTrim, [-7, 0, 0]);
		addBox(g, 'frame2Art', [1.31, 1.72, -6.9], [0.02, 0.34, 0.52], mats.cream, [-7, 0, 0]);
		addWallSign(g, mats.sign_apt, -1, 1.39, 2.44, -5.85, 1.15, 0.3);
		// blood
		addBlood(g, 1.385, 1.35, -4.1, 0.85, 0.85, -90);
		addFloorDecal(g, mats.bloodDecal, 0.15, -6.8, 1.2, 70);
		addFloorDecal(g, mats.bloodDecal, -0.4, -11.0, 1.4, 15);
	}

	/* ---- parking ----------------------------------------------------------- */
	{
		const g = corridors.parking;
		buildShell(g, 'parking');
		addPillar(g, -1.12, -4.9);
		addPillar(g, 1.12, -8.7);
		addPillar(g, -1.12, -13.2);
		// ceiling pipes
		addCyl(g, 'pipe1', [-0.92, 2.54, MID_Z], 0.13, CORRIDOR_LEN, mats.metalDark, [90, 0, 0]);
		addCyl(g, 'pipe2', [0.75, 2.56, MID_Z], 0.09, CORRIDOR_LEN, mats.metalLight, [90, 0, 0]);
		addCyl(g, 'pipe3', [0.55, 2.6, MID_Z], 0.055, CORRIDOR_LEN, mats.redPaint, [90, 0, 0]);
		for (const pz of [-4.2, -9.4, -14.6]) {
			addBox(g, 'pipeBracket', [0.15, 2.6, pz], [2.55, 0.07, 0.12], mats.metalTrim);
			addBox(g, 'pipeValve', [-0.92, 2.42, pz + 0.3], [0.2, 0.06, 0.06], mats.redPaint);
		}
		// hanging lamps
		addFluorescent(g, -3.7, 0, 2.64, 0.8, mats.lampCool, mats.metalTrim);
		addFluorescent(g, -9.5, 0, 2.64, 0.8, mats.lampOff, mats.metalTrim);
		addFluorescent(g, -14.4, -0.5, 2.64, 0.8, mats.lampRed, mats.metalTrim);
		// barrels on the right
		for (const [bx, bz, bm] of [[1.07, -3.6, mats.bluePaint], [0.9, -4.3, mats.redPaint]]) {
			addCyl(g, 'barrel', [bx, 0.37, bz], 0.48, 0.74, bm);
			addCyl(g, 'barrelRim', [bx, 0.62, bz], 0.5, 0.05, mats.metalTrim);
			addCyl(g, 'barrelRim2', [bx, 0.16, bz], 0.5, 0.05, mats.metalTrim);
			addCyl(g, 'barrelTop', [bx, 0.745, bz], 0.42, 0.02, mats.metalTrim);
		}
		// traffic cones
		for (const [cx, cz] of [[-0.86, -3.5], [-0.55, -6.1], [0.85, -5.95]]) {
			addBox(g, 'coneBase', [cx, 0.025, cz], [0.44, 0.05, 0.44], mats.orangePaint);
			addCone(g, 'cone', [cx, 0.31, cz], 0.36, 0.58, mats.orangePaint);
			addCyl(g, 'coneBand', [cx, 0.34, cz], 0.2, 0.08, mats.white);
		}
		// hazard strips + painted floor guide lines
		quadE(g, 'floorLineL', mats.yellowPaint, 0.09, 19, 1, 1, [-0.68, 0.013, -11.2], [-90, 0, 0]);
		quadE(g, 'floorLineR', mats.yellowPaint, 0.09, 19, 1, 1, [0.68, 0.013, -11.2], [-90, 0, 0]);
		quadE(g, 'hazBandL', mats.hazard, 6.0, 0.3, 3, 1, [-1.385, 0.36, -9.5], [0, 90, 0]);
		quadE(g, 'hazBandR', mats.hazard, 5.0, 0.3, 2.5, 1, [1.385, 0.36, -5.5], [0, -90, 0]);
		// signs + emergency lamp
		addWallSign(g, mats.sign_p3, 1, 1.39, 1.82, -3.6, 0.62, 0.62);
		addWallSign(g, mats.sign_danger, -1, 1.39, 1.95, -7.2, 0.78, 0.3);
		addWallSign(g, mats.sign_noexit, -1, 1.39, 1.95, -11.6, 0.78, 0.3);
		addBox(g, 'emLamp', [-1.34, 2.08, -10.4], [0.12, 0.16, 0.24], mats.lampRed);
		addBox(g, 'emLampBracket', [-1.375, 2.08, -10.4], [0.05, 0.24, 0.3], mats.metalTrim);
		// chain barrier along the right wall
		for (const cz of [-6.9, -8.2]) addCyl(g, 'bollard', [1.15, 0.34, cz], 0.09, 0.68, mats.metalLight);
		addBox(g, 'chain', [1.15, 0.55, -7.55], [0.035, 0.035, 1.3], mats.hazard);
		addFloorDecal(g, mats.bloodDecal, 0.2, -5.75, 1.25, 12);
		addBlood(g, 1.385, 1.1, -9.9, 0.9, 0.9, -90);
	}

	/* ---- school ------------------------------------------------------------ */
	{
		const g = corridors.school;
		buildShell(g, 'school');
		addFluorescent(g, -3.5, 0, 2.65, 1.05, mats.lampCool);
		addFluorescent(g, -8.4, 0.06, 2.65, 1.05, mats.lampOff);
		addFluorescent(g, -14.0, -0.05, 2.65, 1.05, mats.lampCool);
		// lockers on the left wall
		const lockerMats = [mats.lockerTeal, mats.lockerBlue, mats.lockerGreen, mats.lockerTeal, mats.lockerBlue];
		for (let i = 0; i < 5; i++) {
			const lz = -3.45 - i * 0.52;
			const lm = lockerMats[i];
			addBox(g, 'locker', [-1.26, 0.82, lz], [0.3, 1.6, 0.5], lm);
			addBox(g, 'lockerDoor', [-1.105, 0.82, lz], [0.03, 1.46, 0.42], lm);
			addBox(g, 'lockerHandle', [-1.08, 0.88, lz + 0.14], [0.04, 0.12, 0.04], mats.metalLight);
			for (let v = 0; v < 3; v++) addBox(g, 'lockerVent', [-1.085, 1.38 + v * 0.07, lz], [0.02, 0.025, 0.28], mats.metalTrim);
		}
		// one locker hanging open
		addBox(g, 'lockerOpen', [-1.0, 0.82, -6.02], [0.03, 1.4, 0.42], mats.lockerGreen, [0, 48, 0]);
		addBox(g, 'lockerFrame', [-1.26, 0.82, -6.02], [0.3, 1.6, 0.5], mats.metalTrim);
		// classroom doors
		addDoor(g, 1, -4.7, { slab: mats.wood, frame: mats.metalTrim, windowMat: mats.lampOff, signMat: mats.sign_class3b, signY: 2.34 });
		addDoor(g, -1, -10.4, { slab: mats.lockerTeal, frame: mats.metalTrim, windowMat: mats.lampOff, signMat: mats.sign_class3b, signY: 2.34 });
		addDoor(g, 1, -13.2, { slab: mats.wood, frame: mats.metalTrim, windowMat: mats.lampOff, signY: 2.34 });
		// bulletin board
		addBox(g, 'bulletin', [-1.37, 1.62, -7.7], [0.05, 0.92, 1.6], mats.metalTrim, [0, 0, 0.02]);
		addBox(g, 'cork', [-1.335, 1.62, -7.7], [0.03, 0.8, 1.48], mats.orangePaint, [0, 0, 0.02]);
		for (const [pz, py, pw, ph, pm, tz] of [
			[-7.25, 1.78, 0.3, 0.38, mats.white, 0.06], [-7.68, 1.72, 0.34, 0.3, mats.cream, -0.05],
			[-8.12, 1.8, 0.26, 0.34, mats.white, 0.03], [-7.45, 1.42, 0.32, 0.26, mats.white, 0.08],
			[-8.0, 1.42, 0.3, 0.28, mats.cream, -0.07],
		]) {
			addBox(g, 'paper', [-1.31, py, pz], [0.015, ph, pw], pm, [0, 0, tz]);
		}
		// toppled chair on the right
		addBox(g, 'chairSeat', [0.98, 0.32, -8.6], [0.42, 0.06, 0.44], mats.wood, [0, 20, 0]);
		addBox(g, 'chairBack', [1.16, 0.44, -8.72], [0.05, 0.5, 0.42], mats.wood, [0, 20, 28]);
		for (const [lx, lz] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) {
			addBox(g, 'chairLeg', [0.98 + lx, 0.16, -8.6 + lz], [0.04, 0.32, 0.04], mats.metalTrim);
		}
		// scattered books and papers
		addBox(g, 'book1', [-0.72, 0.035, -6.2], [0.32, 0.06, 0.42], mats.bluePaint, [0, 24, 0]);
		addBox(g, 'book2', [0.62, 0.035, -9.8], [0.3, 0.055, 0.4], mats.redPaint, [0, -38, 0]);
		addBox(g, 'book3', [-0.5, 0.035, -7.15], [0.28, 0.05, 0.36], mats.greenPaint, [0, 70, 0]);
		addFloorDecal(g, mats.white, 0.18, -6.9, 0.34, 20).setLocalScale(1, 1, 1);
		// signs + blood
		addWallSign(g, mats.sign_school, 1, 1.39, 2.36, -3.6, 1.1, 0.3);
		addWallSign(g, mats.sign_exit, 1, 1.39, 2.2, -8.7, 0.62, 0.24);
		addBlood(g, 1.385, 1.28, -6.1, 0.95, 0.95, -90);
		addFloorDecal(g, mats.bloodDecal, -0.1, -4.35, 1.3, -20);
		addFloorDecal(g, mats.bloodDecal, 0.25, -10.8, 1.4, 60);
	}

	/* ---- metro ------------------------------------------------------------- */
	{
		const g = corridors.metro;
		buildShell(g, 'metro');
		// steel columns
		for (const [cx, cz] of [[-1.15, -4.6], [1.15, -9.8], [-1.15, -15.1]]) {
			addBox(g, 'column', [cx, CEIL_Y / 2, cz], [0.24, CEIL_Y, 0.28], mats.metalLight);
			addBox(g, 'columnBand', [cx, 0.48, cz], [0.28, 0.5, 0.32], mats.hazard);
			addBox(g, 'columnCap', [cx, 2.6, cz], [0.4, 0.14, 0.44], mats.metalTrim);
			addBox(g, 'columnTop', [cx, 2.5, cz], [0.32, 0.08, 0.36], mats.metalTrim);
		}
		// ceiling ribs, pipes and cables
		for (const rz of [-3.0, -7.5, -12.0, -16.5]) addBox(g, 'rib', [0, 2.64, rz], [2.8, 0.16, 0.22], mats.metalTrim);
		addCyl(g, 'mPipe1', [-0.95, 2.48, MID_Z], 0.15, CORRIDOR_LEN, mats.metalLight, [90, 0, 0]);
		addCyl(g, 'mPipe2', [0.62, 2.55, MID_Z], 0.08, CORRIDOR_LEN, mats.metalTrim, [90, 0, 0]);
		addBox(g, 'cable1', [0.15, 2.56, MID_Z], [0.03, 0.03, CORRIDOR_LEN], mats.rubber);
		addBox(g, 'cable2', [0.25, 2.53, MID_Z], [0.025, 0.025, CORRIDOR_LEN], mats.rubber);
		// hanging cage lamps
		for (const [lx, ly, lz] of [[0, 2.36, -3.6], [0, 2.36, -9.0], [0.4, 2.36, -14.2]]) {
			addCyl(g, 'lampRod', [lx, 2.58, lz], 0.03, 0.34, mats.metalTrim);
			addCone(g, 'lampShade', [lx, 2.42, lz], 0.4, 0.18, mats.metalTrim);
			addSphere(g, 'lampBulb', [lx, 2.3, lz], 0.17, (lz < -12 ? mats.lampAmber : mats.lampAmber));
		}
		// bench on the right
		const bx = 1.06, bz = -3.95;
		addBox(g, 'benchSeat', [bx, 0.47, bz], [0.44, 0.07, 1.65], mats.wood);
		addBox(g, 'benchBack', [bx + 0.19, 0.82, bz], [0.06, 0.42, 1.65], mats.wood);
		for (const lz of [-0.7, 0.7]) {
			addBox(g, 'benchLegF', [bx - 0.16, 0.23, bz + lz], [0.06, 0.46, 0.08], mats.metalTrim);
			addBox(g, 'benchLegB', [bx + 0.17, 0.5, bz + lz], [0.06, 0.96, 0.08], mats.metalTrim);
		}
		// trash bin on the left
		addCyl(g, 'bin', [-1.04, 0.32, -3.6], 0.4, 0.62, mats.metalTrim);
		addCyl(g, 'binLid', [-1.04, 0.65, -3.6], 0.44, 0.05, mats.metalLight);
		// center floor grating
		quadE(g, 'grate', mats.metalTrim, 0.62, 18.5, 1, 1, [0, 0.011, -11.6], [-90, 0, 0]);
		for (let gz = -3.0; gz > -20; gz -= 1.1) addBox(g, 'grateBar', [0, 0.015, gz], [0.62, 0.02, 0.05], mats.metalLight);
		// yellow safety line along the walls
		quadE(g, 'safetyL', mats.yellowPaint, 0.1, 19, 1, 1, [-0.82, 0.013, -11.4], [-90, 0, 0]);
		quadE(g, 'safetyR', mats.yellowPaint, 0.1, 19, 1, 1, [0.82, 0.013, -11.4], [-90, 0, 0]);
		// signal lamp + signs
		addBox(g, 'signalBox', [-1.34, 2.02, -5.5], [0.12, 0.3, 0.24], mats.metalTrim);
		addBox(g, 'signalLamp', [-1.27, 2.02, -5.5], [0.06, 0.16, 0.16], mats.lampRed);
		addWallSign(g, mats.sign_metro, 1, 1.39, 2.18, -3.6, 0.82, 0.3);
		addWallSign(g, mats.sign_noexit, -1, 1.39, 1.95, -7.9, 0.8, 0.3);
		addWallSign(g, mats.sign_metro, 1, 1.39, 2.0, -11.5, 0.7, 0.26);
		// puddles and blood
		addFloorDecal(g, mats.glassStreak, -0.3, -7.3, 1.5, -25);
		addFloorDecal(g, mats.glassStreak, 0.45, -12.2, 1.8, 40);
		addFloorDecal(g, mats.bloodDecal, 0.3, -4.8, 1.15, 35);
		addBlood(g, -1.385, 1.25, -6.6, 0.95, 0.95, 90);
	}

	/* ======================================================================
	   SHAFT LANDINGS (lobby outside the windows)
	   ====================================================================== */
	function createLanding() {
		const group = new Entity('landing');
		app.root.addChild(group);
		// floor slab & ceiling
		addBox(group, 'lobbyFloor', [0, -0.16, -1.2], [9.2, 0.3, 6.2], mats.concreteDark);
		quadE(group, 'lobbyCeil', mats.concreteDark, 9.2, 6.2, 4, 3, [0, 3.0, -1.2], [90, 0, 0]);
		// back wall (z=-4.3) with a gap where the corridor passes through
		quadE(group, 'backL', mats.concrete, 3.1, 3.05, 1.5, 1.5, [-2.95, 1.5, -4.3], [0, 0, 0]);
		quadE(group, 'backR', mats.concrete, 3.1, 3.05, 1.5, 1.5, [2.95, 1.5, -4.3], [0, 0, 0]);
		// side walls at x = +-4.55
		quadE(group, 'sideL', mats.concrete, 6.3, 3.05, 3, 1.5, [-4.55, 1.5, -1.15], [0, 90, 0]);
		quadE(group, 'sideR', mats.concrete, 6.3, 3.05, 3, 1.5, [4.55, 1.5, -1.15], [0, -90, 0]);
		// hazard skirting along the back wall corners
		quadE(group, 'lobbyHazL', mats.hazard, 2.6, 0.32, 2.4, 1, [-2.95, 0.3, -4.24], [0, 0, 0]);
		quadE(group, 'lobbyHazR', mats.hazard, 2.6, 0.32, 2.4, 1, [2.95, 0.3, -4.24], [0, 0, 0]);
		// red cage lamps in the corners
		for (const [lx, lz] of [[-3.7, -4.22], [3.7, -4.22]]) {
			addBox(group, 'lobbyLamp', [lx, 2.45, lz], [0.26, 0.18, 0.1], mats.lampRed);
			addBox(group, 'lobbyLampCap', [lx, 2.58, lz], [0.34, 0.06, 0.14], mats.metalTrim);
			addBox(group, 'lobbyLampArm', [lx, 2.72, lz - 0.04], [0.08, 0.24, 0.08], mats.metalTrim);
		}
		// dripping pipework on the back wall corners
		addCyl(group, 'lobbyPipeL', [-3.9, 1.5, -4.2], 0.12, 3.0, mats.metalLight);
		addCyl(group, 'lobbyPipeR', [3.9, 1.5, -4.2], 0.12, 3.0, mats.metalLight);
		// big floor number plates (4 copies of one dynamic canvas)
		const canvas = paintCanvas(128, 64, 77, (ctx) => { ctx.fillStyle = '#1c2222'; ctx.fillRect(0, 0, 128, 64); });
		const tex = makeTexture(device, canvas, { repeat: false, name: 'landingSign' });
		const signMat = new StandardMaterial();
		signMat.useLighting = false;
		signMat.diffuse = new Color(1, 1, 1);
		signMat.diffuseMap = tex;
		signMat.useFog = true;
		signMat.update();
		addQuad(group, 'signBackL', quad(0.98, 0.52, 1, 1), signMat, [-2.72, 1.78, -4.26], [0, 0, 0]);
		addQuad(group, 'signBackR', quad(0.98, 0.52, 1, 1), signMat, [2.72, 1.78, -4.26], [0, 0, 0]);
		addQuad(group, 'signSideL', quad(0.98, 0.52, 1, 1), signMat, [-4.51, 1.78, -3.1], [0, 90, 0]);
		addQuad(group, 'signSideR', quad(0.98, 0.52, 1, 1), signMat, [4.51, 1.78, -3.1], [0, -90, 0]);
		return { group, canvas, tex, decor: [], label: null };
	}
	const landings = [createLanding(), createLanding()];
	let curLanding = landings[0];
	let nextLanding = landings[1];
	nextLanding.group.enabled = false;
	nextLanding.group.setPosition(0, FLOOR_H, 0);

	function floorLabelFor(index) { return index === 0 ? 'T' : `B${index}`; }

	function populateLanding(landing, floorIndex) {
		const label = floorLabelFor(floorIndex);
		if (landing.label !== label) {
			landing.label = label;
			const ctx = landing.canvas.getContext('2d');
			ctx.fillStyle = '#1b2222';
			ctx.fillRect(0, 0, 128, 64);
			ctx.fillStyle = '#0c1011';
			ctx.fillRect(0, 0, 128, 4); ctx.fillRect(0, 60, 128, 4);
			ctx.fillRect(0, 0, 4, 64); ctx.fillRect(124, 0, 4, 64);
			// chipped paint speckle
			ctx.fillStyle = 'rgba(0,0,0,0.25)';
			for (let i = 0; i < 40; i++) {
				const x = (i * 37 + floorIndex * 13) % 124, y = (i * 53 + 7) % 56;
				ctx.fillRect(x, y + 4, 2 + (i % 3), 1);
			}
			ctx.fillStyle = '#d9d2b6';
			ctx.font = 'bold 44px "Courier New", monospace';
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			ctx.fillText(label, 64, 35);
			ctx.fillStyle = 'rgba(217,210,182,0.35)';
			ctx.fillRect(24, 54, 80, 2);
			landing.tex.setSource(landing.canvas);
		}
		// decor monsters lurking outside the glass, deterministic per floor
		for (const d of landing.decor) { if (d.char.entity.parent) d.char.entity.destroy(); }
		landing.decor = [];
		const r = createRng(hashInt(seed, floorIndex * 97 + 13));
		const keys = rngPickMany(r, MONSTER_KEYS, 2);
		const slots = [
			{ x: -1.8, z: -2.68, yaw: deg(Math.atan2(1.8, 2.68 + CAM_Z)), key: keys[0], always: true },
			{ x: 1.8, z: -2.68, yaw: -deg(Math.atan2(1.8, 2.68 + CAM_Z)), key: keys[1], always: false },
		];
		for (const s of slots) {
			if (!s.always && r() > 0.78) continue;
			const char = charLib.spawn(s.key, { parent: landing.group, mode: 'lurk', phase: r() * 6 });
			// Local space: the landing group itself slides up and down the shaft.
			char.entity.setLocalPosition(s.x, 0.0, s.z);
			char.entity.setLocalEulerAngles(0, s.yaw, 0);
			landing.decor.push({ char, x: s.x, z: s.z, yaw: s.yaw });
		}
	}

	/* ======================================================================
	   GAME STATE
	   ====================================================================== */
	const runRng = createRng(seed);
	// Cosmetic randomness (animation phases) lives on its own stream so the
	// tutorial's example actors never shift what a given seed produces in the run.
	const fxRng = createRng(hashInt(seed, 4242));
	const state = {
		saved: 0, floorLabel: 'B1', remaining: RUN_SECONDS, tutorial: false,
		phase: 'boot', doorState: 'closed', closeEnabled: false, locked: true,
		running: false, paused: false, frozen: false, ending: null,
	};
	const sim = {
		time: 0, floorIndex: 1, prevTheme: null, theme: TUTORIAL_THEME,
		doorOpen: 0, openT: 0, closeT: 0, holdT: 0, holdDur: 0.3, closeStartOpen: 1,
		closeReason: null, holdFor: null, descentT: 0, floorTime: 0,
		shake: 0, hitFlash: 0, pendingRunStart: false, tutorialStage: 'idle',
		floorSaved: 0, floorLost: false, losses: 0, floorsCleared: 0, finished: false,
	};
	let actors = [];           // every spawned corridor / inside character
	let spawnQueue = [];
	const spotTaken = new Array(INSIDE_SPOTS.length).fill(null);
	let activeFogCards = [];

	function startFloor() {
		// pick the corridor
		let themeId;
		if (state.tutorial) {
			themeId = TUTORIAL_THEME;
		} else {
			let idx = Math.floor(runRng() * THEME_IDS.length);
			const prevIdx = THEME_IDS.indexOf(sim.prevTheme);
			if (idx === prevIdx) idx = (idx + 1 + Math.floor(runRng() * (THEME_IDS.length - 1))) % THEME_IDS.length;
			themeId = THEME_IDS[idx];
			sim.prevTheme = themeId;
		}
		applyTheme(themeId);
		sim.floorTime = 0;
		sim.floorSaved = 0;
		sim.floorLost = false;
		sim.doorOpen = 0;
		setDoorOpen(0);
		sim.openT = 0;
		state.phase = 'opening';
		state.doorState = 'opening';
		state.closeEnabled = false;
		state.locked = state.tutorial;      // tutorial locks the button until two people are in
		state.floorLabel = floorLabelFor(sim.floorIndex);
		setIndicator(state.floorLabel);
		spawnQueue = buildSchedule();
		emit('onFloor', state.floorLabel, THEMES[themeId].name);
	}

	function buildSchedule() {
		const q = [];
		if (state.tutorial) {
			q.push({ t: 0.3, kind: 'survivor', key: 'survivor_office', lane: -0.22, speed: 3.0 });
			q.push({ t: 0.78, kind: 'survivor', key: 'survivor_nurse', lane: 0.22, speed: 3.0 });
			q.sort((a, b) => a.t - b.t);
			return q;
		}
		const nPeople = rngInt(runRng, 1, 3);
		const peopleKeys = rngPickMany(runRng, SURVIVOR_KEYS, nPeople);
		let lastPersonT = 0.15;
		for (let i = 0; i < nPeople; i++) {
			const t = 0.12 + i * (0.38 + runRng() * 0.1);
			lastPersonT = t;
			q.push({
				t, kind: 'survivor', key: peopleKeys[i], lane: (i % 2 === 0 ? -0.24 : 0.24) + (runRng() - 0.5) * 0.08,
				speed: 2.95 + runRng() * 0.35,
			});
		}
		// monsters follow once everybody has left the fog
		const extra = sim.floorIndex >= 6 ? (runRng() < 0.45 ? 2 : 1) : sim.floorIndex >= 3 ? (runRng() < 0.5 ? 2 : 1) : 1;
		const monsterKeys = rngPickMany(runRng, MONSTER_KEYS, extra);
		let t = lastPersonT + 0.55 + runRng() * 0.25;
		for (let i = 0; i < extra; i++) {
			q.push({
				t, kind: 'monster', key: monsterKeys[i], lane: (i % 2 === 0 ? 0.26 : -0.26),
				speed: 2.0 + Math.min(0.35, sim.floorIndex * 0.03) + runRng() * 0.4,
			});
			t += 0.55 + runRng() * 0.35;
		}
		q.sort((a, b) => a.t - b.t);
		return q;
	}

	function applyTheme(themeId) {
		sim.theme = themeId;
		const T = THEMES[themeId];
		app.scene.fog.color = new Color(T.fog.color[0], T.fog.color[1], T.fog.color[2]);
		app.scene.fog.start = T.fog.start;
		app.scene.fog.end = T.fog.end;
		app.scene.ambientLight = new Color(T.ambient[0], T.ambient[1], T.ambient[2]);
		for (let i = 0; i < 3; i++) {
			const L = corridorLights[i];
			const c = T.lights[i];
			L.entity.setPosition(c.pos[0], c.pos[1], c.pos[2]);
			L.entity.light.color = new Color(c.color[0], c.color[1], c.color[2]);
			L.entity.light.intensity = c.intensity;
			L.entity.light.range = c.range;
			L.base = { color: c.color, intensity: c.intensity, range: c.range, flicker: c.flicker, seed: i * 3.1 + 1.7 };
		}
		mats.fogCard.diffuse = new Color(T.fogCard[0], T.fogCard[1], T.fogCard[2]);
		mats.fogCard.update();
		for (const id of THEME_IDS) corridors[id].enabled = (id === themeId);
		activeFogCards = fogCardsByTheme[themeId];
	}

	/* ---- actors ----------------------------------------------------------- */
	function spawnActor(spec, zOverride = null) {
		const isMonster = spec.kind === 'monster';
		const z = zOverride ?? (isMonster ? SPAWN_Z_MONSTER : SPAWN_Z_PEOPLE);
		const a = {
			key: spec.key, kind: spec.kind, state: 'corridor',
			x: spec.lane, z, lane: spec.lane, yaw: 0, speed: spec.speed,
			lungeSpeed: spec.speed * 1.55, stopZ: STOP_Z, char: null, spotIdx: -1, spot: null,
			enterT: 0, fromX: 0, fromZ: 0, attackT: 0, attackFromX: 0, attackFromZ: 0,
			bangSfxAt: 0, sfxPlayed: false, alive: true,
		};
		a.char = charLib.spawn(spec.key, { parent: app.root, mode: 'walk', speed: isMonster ? spec.speed / 2.3 : spec.speed / 3.05, phase: fxRng() * 6 });
		a.char.entity.setPosition(a.x, 0, a.z);
		a.char.entity.setEulerAngles(0, 0, 0);
		actors.push(a);
		return a;
	}

	function freeSpotIndex() {
		for (let i = 0; i < spotTaken.length; i++) if (!spotTaken[i]) return i;
		return -1;
	}

	function despawnActor(a, destroyEntity = true) {
		a.alive = false;
		if (destroyEntity && a.char && a.char.entity) {
			if (a.char.entity.parent) a.char.entity.destroy();
		}
	}

	function clearCorridorActors() {
		for (const a of actors) {
			if (a.state !== 'inside' && a.state !== 'entering') despawnActor(a);
		}
		actors = actors.filter((a) => a.alive);
	}

	function clearAllActors() {
		for (const a of actors) despawnActor(a);
		actors = [];
		spotTaken.fill(null);
	}

	function loseSurvivor() {
		// the survivor closest to the door is taken
		const candidates = actors
			.filter((a) => (a.state === 'inside' || a.state === 'entering') && a.spotIdx >= 0)
			.sort((p, q) => p.spotIdx - q.spotIdx);
		if (!candidates.length) return false;
		const victim = candidates[0];
		spotTaken[victim.spotIdx] = null;
		despawnActor(victim);
		actors = actors.filter((a) => a.alive);
		state.saved = Math.max(0, state.saved - 1);
		emit('onSaved', state.saved, -1);
		return true;
	}

	function actorReachedDoor(a) {
		if (a.kind === 'survivor') {
			if (state.ending || state.saved >= TARGET_SAVED) {
				a.state = 'left'; a.char.mode = 'sad';
				return;
			}
			const spotIdx = freeSpotIndex();
			if (spotIdx < 0) return;
			spotTaken[spotIdx] = a;
			a.spotIdx = spotIdx;
			a.spot = INSIDE_SPOTS[spotIdx];
			a.state = 'entering';
			a.enterT = 0;
			a.fromX = a.x;
			a.fromZ = IN_Z;
			a.z = IN_Z;
			a.char.mode = 'enter';
			a.char.speed = 0.8;
			state.saved = Math.min(TARGET_SAVED, state.saved + 1);
			sim.floorSaved++;
			emit('onSaved', state.saved, +1);
			emit('onSfx', 'saved');
			if (!state.tutorial && state.saved >= TARGET_SAVED) {
				triggerWin();
			}
		} else {
			// a monster got in
			a.state = 'attacking';
			a.attackT = 0;
			a.attackFromX = a.x;
			a.attackFromZ = a.z;
			a.x = clamp(a.x, -0.3, 0.3);
			a.char.mode = 'attack';
			a.char.speed = 1.2;
			sim.floorLost = true;
			sim.losses++;
			const lost = loseSurvivor();
			emit('onFeedback', 'negative', lost ? 'Survivor Lost!' : 'Monster Inside!');
			emit('onSfx', 'lost');
			emit('onFx', 'hit');
			sim.hitFlash = 0.5;
			sim.shake = 0.13;
			if (state.frozen) state.frozen = false;
			startClosing('monster');
		}
	}

	function unlockTutorialMonster() {
		sim.tutorialStage = 'monster';
		state.frozen = true;              // time stops so the player can study it
		state.locked = false;
		const a = spawnActor({ kind: 'monster', key: 'monster_walker', lane: 0.0, speed: 2.3 }, -5.4);
		a.state = 'corridor';
		a.char.mode = 'frozen';
		a.char.speed = 1.0;
		a.char.entity.setPosition(a.x, 0, a.z);
		a.char.update(sim.time);
		emit('onSfx', 'growl');
		emit('onTutorialHint', true);
	}

	/* ---- door & floor flow ------------------------------------------------ */
	function startClosing(reason) {
		if (state.phase === 'closing' || state.phase === 'holding' || state.phase === 'descent' || state.phase === 'ended') {
			return false;
		}
		if (state.doorState !== 'open' && state.doorState !== 'opening') return false;
		sim.closeReason = reason;
		sim.closeStartOpen = sim.doorOpen;
		sim.closeT = 0;
		state.phase = 'closing';
		state.doorState = 'closing';
		state.closeEnabled = false;
		state.locked = true;
		spawnQueue = [];
		if (state.frozen) { state.frozen = false; emit('onTutorialHint', false); }
		emit('onSfx', 'doorClose');
		// Everything still in the corridor is locked out.
		let blockedIndex = 0;
		for (const a of actors) {
			if (a.state === 'corridor') {
				if (a.kind === 'survivor') {
					a.state = 'left';
					a.char.mode = 'sad';
				} else {
					a.state = 'lunge';
					a.char.mode = 'walk';
					a.char.speed = 1.1;
					a.stopZ = STOP_Z - blockedIndex * 0.62;
					a.lungeSpeed = state.tutorial ? 8.5 : Math.max(3.0, a.speed * 1.65);
					a.lane = clamp(a.lane, -0.3, 0.3);
					blockedIndex++;
				}
			} else if (a.state === 'left') {
				// already waiting outside
			}
		}
		return true;
	}

	function pressClose() {
		if (state.paused || sim.finished) return 'ignored';
		if (state.tutorial && state.locked) {
			emit('onSfx', 'locked');
			return 'locked';
		}
		if (state.ending || state.phase !== 'watching' || state.doorState !== 'open' || state.locked) return 'ignored';
		emit('onSfx', 'button');
		if (state.frozen) state.frozen = false;
		if (state.tutorial) emit('onTutorialHint', false);
		return startClosing('player') ? 'ok' : 'ignored';
	}

	function onDoorClosed() {
		state.doorState = 'closed';
		state.phase = 'holding';
		sim.holdT = 0;
		sim.holdDur = state.ending ? 0.6 : (state.tutorial ? TUTORIAL_HOLD : 0.3);
		emit('onSfx', 'slam');
		sim.shake = Math.max(sim.shake, 0.035);
		if (!state.tutorial && !state.ending && !sim.floorLost && sim.floorSaved > 0) {
			emit('onFeedback', 'positive', `+${sim.floorSaved} Saved!`);
			emit('onSfx', 'chime');
		}
	}

	function afterHold() {
		if (state.ending) {
			finishGame(state.ending);
			return;
		}
		if (state.tutorial) {
			// tutorial floor complete: clear the example passengers and start the run below
			emit('onTutorialDone');
			state.tutorial = false;
			clearAllActors();
			state.saved = 0;
			sim.floorSaved = 0;
			sim.floorLost = false;
			emit('onSaved', 0, 0);
			sim.pendingRunStart = true;
			beginDescent();
			return;
		}
		sim.floorsCleared++;
		beginDescent();
	}

	function beginDescent() {
		state.phase = 'descent';
		state.doorState = 'closed';
		state.closeEnabled = false;
		state.locked = true;
		sim.descentT = 0;
		if (state.frozen) { state.frozen = false; emit('onTutorialHint', false); }
		// corridor actors disappear with the floor they were on
		for (const a of actors) {
			if (a.state !== 'inside' && a.state !== 'entering') despawnActor(a);
		}
		actors = actors.filter((a) => a.alive);
		if (corridors[sim.theme]) corridors[sim.theme].enabled = false;
		// get the next landing ready one floor below
		populateLanding(nextLanding, sim.floorIndex + 1);
		nextLanding.group.setPosition(0, -FLOOR_H, 0);
		nextLanding.group.enabled = true;
		emit('onSfx', 'descent');
	}

	function arriveNextFloor() {
		curLanding.group.setPosition(0, FLOOR_H, 0);
		curLanding.group.enabled = false;
		const tmp = curLanding; curLanding = nextLanding; nextLanding = tmp;
		curLanding.group.setPosition(0, 0, 0);
		sim.floorIndex++;
		if (sim.pendingRunStart) {
			sim.pendingRunStart = false;
			state.running = true;
			state.remaining = RUN_SECONDS;
			// inside passengers from the previous floor left with it
			clearAllActors();
			state.saved = 0;
			emit('onSaved', 0, 0);
		}
		startFloor();
		emit('onSfx', 'ding');
	}

	function triggerWin() {
		if (state.ending) return;
		state.ending = 'win';
		spawnQueue = [];
		emit('onFeedback', 'positive', 'All 10 Saved!');
		emit('onSfx', 'win');
		emit('onFx', 'win');
		for (const a of actors) {
			if (a.state === 'inside') { a.char.mode = 'cheer'; a.yaw = 180; }
		}
		if (state.doorState === 'open' || state.doorState === 'opening') startClosing('win');
		else if (state.phase === 'holding') sim.holdDur = Math.max(sim.holdDur, sim.holdT + 0.6);
	}

	function triggerTimeUp() {
		if (state.ending || sim.finished) return;
		state.ending = 'timeup';
		spawnQueue = [];
		emit('onFeedback', 'negative', 'Time Up!');
		emit('onSfx', 'timeup');
		if (state.phase === 'descent') {
			finishGame('timeup');
		} else if (state.doorState === 'open' || state.doorState === 'opening') {
			startClosing('timeup');
		} else if (state.phase === 'holding') {
			sim.holdDur = Math.max(sim.holdDur, sim.holdT + 0.55);
		}
	}

	function finishGame(reason) {
		if (sim.finished) return;
		sim.finished = true;
		state.phase = 'ended';
		state.running = false;
		state.closeEnabled = false;
		state.locked = true;
		sim.ending = null;
		state.ending = null;
		emit('onGameOver', {
			saved: state.saved, reason, remaining: state.remaining,
			floorsCleared: sim.floorsCleared, losses: sim.losses,
		});
	}

	/* ---- starting --------------------------------------------------------- */
	function startTutorial() {
		clearAllActors();
		sim.floorIndex = 0;
		sim.prevTheme = TUTORIAL_THEME;
		sim.tutorialStage = 'entering';
		sim.losses = 0; sim.floorsCleared = 0;
		state.tutorial = true;
		state.running = false;
		state.remaining = RUN_SECONDS;
		state.saved = 0;
		state.frozen = false;
		state.ending = null;
		state.locked = true;
		populateLanding(curLanding, 0);
		curLanding.group.setPosition(0, 0, 0);
		curLanding.group.enabled = true;
		startFloor();
	}

	function startRun() {
		clearAllActors();
		sim.floorIndex = 1;
		state.tutorial = false;
		state.running = true;
		state.remaining = RUN_SECONDS;
		state.saved = 0;
		state.frozen = false;
		state.ending = null;
		state.locked = true;
		sim.pendingRunStart = false;
		populateLanding(curLanding, 1);
		curLanding.group.setPosition(0, 0, 0);
		curLanding.group.enabled = true;
		startFloor();
	}

	/* ---- per-frame simulation -------------------------------------------- */
	function placeActor(a) {
		a.char.entity.setPosition(a.x, 0, a.z);
		a.char.entity.setEulerAngles(0, a.yaw, 0);
		a.char.update(sim.time);
	}

	function updateActors(dt) {
		for (const a of actors) {
			if (!a.alive) continue;
			if (a.state === 'corridor') {
				a.z += a.speed * dt;
				a.x += clamp(a.lane - a.x, -2.4 * dt, 2.4 * dt);
				if (a.z >= IN_Z) {
					actorReachedDoor(a);
					if (!a.alive) continue;
					if (a.state === 'corridor') { a.z = IN_Z; } // safety
				}
				placeActor(a);
			} else if (a.state === 'lunge') {
				a.z += a.lungeSpeed * dt;
				a.x += clamp(a.lane - a.x, -4.0 * dt, 4.0 * dt);
				if (a.z >= a.stopZ) {
					a.z = a.stopZ;
					a.state = 'bang';
					a.char.mode = 'bang';
					a.bangSfxAt = sim.time + 0.25;
					emit('onSfx', 'bang');
				}
				placeActor(a);
			} else if (a.state === 'bang') {
				if (sim.time >= a.bangSfxAt) {
					a.bangSfxAt = sim.time + 0.38;
					emit('onSfx', 'bang');
				}
				placeActor(a);
			} else if (a.state === 'left') {
				placeActor(a);
			} else if (a.state === 'attacking') {
				a.attackT += dt / 0.5;
				const k = smooth(Math.min(1, a.attackT));
				a.x = lerp(a.attackFromX, 0.18, k);
				a.z = lerp(a.attackFromZ, -0.25, k);
				a.yaw = lerp(0, -12, k);
				placeActor(a);
			} else if (a.state === 'entering') {
				a.enterT += dt / 0.64;
				const k = smooth(Math.min(1, a.enterT));
				a.x = lerp(a.fromX, a.spot[0], k);
				a.z = lerp(a.fromZ, a.spot[1], k);
				a.yaw = 180 * k;
				if (a.enterT >= 1) {
					a.state = 'inside';
					a.x = a.spot[0]; a.z = a.spot[1]; a.yaw = 180;
					a.char.mode = state.ending === 'win' ? 'cheer' : 'idle';
				}
				placeActor(a);
			} else if (a.state === 'inside') {
				placeActor(a);
			}
		}
		// Tutorial: once both people have walked in and settled, freeze the
		// world with a monster standing in the corridor and arm the Close button.
		if (state.tutorial && sim.tutorialStage === 'entering' && state.saved >= 2 &&
			!actors.some((a) => a.alive && a.state === 'entering')) {
			unlockTutorialMonster();
		}
	}

	function flicker(time, strength, seed) {
		if (strength <= 0.001) return 1;
		const raw = Math.sin(time * 23.0 + seed) * 0.6 + Math.sin(time * 37.3 + seed * 1.7) * 0.4;
		const threshold = 1 - strength * 1.05;
		if (raw > threshold) return 0.28 + 0.3 * Math.abs(Math.sin(time * 61.0 + seed));
		return 1;
	}

	function updateDoor(dt) {
		if (state.phase === 'opening') {
			sim.openT += dt / OPEN_TIME;
			sim.doorOpen = smooth(Math.min(1, sim.openT));
			setDoorOpen(sim.doorOpen);
			if (sim.openT >= 1) {
				sim.doorOpen = 1; setDoorOpen(1);
				state.phase = 'watching';
				state.doorState = 'open';
				state.locked = state.tutorial && sim.tutorialStage === 'entering';
				state.closeEnabled = !state.locked && !state.ending;
			}
		} else if (state.phase === 'closing') {
			sim.closeT += dt / CLOSE_TIME;
			sim.doorOpen = sim.closeStartOpen * (1 - smooth(Math.min(1, sim.closeT)));
			setDoorOpen(sim.doorOpen);
			if (sim.closeT >= 1) {
				sim.doorOpen = 0; setDoorOpen(0);
				onDoorClosed();
			}
		} else if (state.phase === 'holding') {
			sim.holdT += dt;
			if (sim.holdT >= sim.holdDur) afterHold();
		} else if (state.phase === 'descent') {
			sim.descentT += dt / DESCEND_TIME;
			const k = smooth(Math.min(1, sim.descentT));
			const lift = k * FLOOR_H;
			curLanding.group.setPosition(0, lift, 0);
			nextLanding.group.setPosition(0, -FLOOR_H + lift, 0);
			if (sim.descentT >= 1) arriveNextFloor();
		}
	}

	function updateSim(dt) {
		sim.time += dt;
		if (state.running && !state.frozen && !sim.finished && !state.ending) {
			state.remaining = Math.max(0, state.remaining - dt);
			if (state.remaining <= 0) triggerTimeUp();
		}
		if (sim.hitFlash > 0) sim.hitFlash = Math.max(0, sim.hitFlash - dt);
		sim.shake *= Math.exp(-dt * 5.5);

		updateDoor(dt);

		if (!state.frozen) {
			// spawns
			if (state.doorState === 'open' && state.phase === 'watching' && !state.ending) {
				sim.floorTime += dt;
				while (spawnQueue.length && spawnQueue[0].t <= sim.floorTime) {
					spawnActor(spawnQueue.shift());
				}
			}
			updateActors(dt);
			// screaming/cheering actors keep animating even in holding
		} else {
			// frozen: still let the character pose stay put (no updates)
		}

		// rotating floor indicator is handled per-floor; here only lights + fog cards move
		const elevFlick = 0.92 + 0.08 * Math.sin(sim.time * 17.0) * Math.sin(sim.time * 5.3);
		elevLight.light.intensity = ELEV_LIGHT.intensity * elevFlick;
		if (sim.hitFlash > 0) {
			const p = sim.hitFlash / 0.5;
			elevLight.light.color = new Color(0.82 + 0.18 * p, 0.95 * (1 - 0.75 * p), 0.86 * (1 - 0.7 * p));
		} else {
			elevLight.light.color = new Color(ELEV_LIGHT.color[0], ELEV_LIGHT.color[1], ELEV_LIGHT.color[2]);
		}
		for (let i = 0; i < 3; i++) {
			const L = corridorLights[i];
			const b = L.base;
			L.entity.light.intensity = b.intensity * flicker(sim.time, b.flicker, b.seed);
		}
		for (let i = 0; i < activeFogCards.length; i++) {
			const c = activeFogCards[i];
			if (!c.e.parent || !c.e.parent.enabled) continue;
			c.e.setLocalPosition(c.x + Math.sin(sim.time * 0.33 + c.phase) * 0.22, c.y, c.z);
		}
		// landing decor sways gently
		for (const L of [curLanding, nextLanding]) {
			if (!L.group.enabled) continue;
			for (const d of L.decor) {
				d.char.update(sim.time + d.x * 0.7);
			}
		}
	}

	/* ---- camera ----------------------------------------------------------- */
	let viewW = 256, viewH = 400;
	function resize() {
		const cssW = Math.max(1, window.innerWidth), cssH = Math.max(1, window.innerHeight);
		const aspect = cssW / cssH;
		viewH = 384;
		viewW = Math.max(160, Math.min(640, Math.round((viewH * aspect) / 2) * 2));
		app.setCanvasResolution(RESOLUTION_FIXED, viewW, viewH);
		if (app.resizeCanvas) app.resizeCanvas(viewW, viewH);
		const hFov = 59 * Math.PI / 180;
		const vFov = 2 * Math.atan(Math.tan(hFov / 2) / aspect);
		camera.camera.fov = clamp(deg(vFov), 42, 104);
	}
	resize();
	window.addEventListener('resize', resize);

	function updateCamera() {
		const t = sim.time;
		let x = Math.sin(t * 0.7) * 0.006 + Math.sin(t * 1.9 + 1.0) * 0.002;
		let y = EYE_Y + Math.sin(t * 1.3) * 0.007;
		let z = CAM_Z;
		let pitch = -3.2 + Math.sin(t * 0.9) * 0.25;
		let roll = Math.sin(t * 0.6) * 0.35;
		if (state.phase === 'descent') {
			x += Math.sin(t * 31.0) * 0.008;
			y += Math.sin(t * 43.0) * 0.013;
			pitch += Math.sin(t * 27.0) * 0.35;
			roll += Math.sin(t * 19.0) * 0.5;
		}
		if (sim.shake > 0.001) {
			x += Math.sin(t * 67.0) * sim.shake;
			y += Math.sin(t * 83.0 + 1.0) * sim.shake;
			roll += Math.sin(t * 59.0) * sim.shake * 45;
			pitch += Math.sin(t * 47.0) * sim.shake * 28;
		}
		camera.setPosition(x, y, z);
		camera.setEulerAngles(pitch, 0, roll);
	}

	let lastTime = performance.now();
	app.on('update', () => {
		const now = performance.now();
		const rawDt = Math.min((now - lastTime) / 1000, 0.25);
		lastTime = now;
		if (!state.paused) {
			if (!state.frozen && !sim.finished) {
				updateSim(Math.min(rawDt, 0.05));
			}
			updateCamera();
		}
		// The Close button is only armed while the doors stand open and nothing
		// has ended the floor yet. main.js reads these three flags every frame.
		state.closeEnabled = !sim.finished && !state.ending && !state.locked &&
			state.phase === 'watching' && state.doorState === 'open';
		emit('onState', state);
	});
	// put everything in a clean first frame
	applyTheme(TUTORIAL_THEME);
	setIndicator('B1');

	if (import.meta.env && import.meta.env.DEV) {
		window.__cte = {
			state, sim, landings, spawnActor, applyTheme,
			get actors() { return actors; },
			get curLanding() { return curLanding; },
			get nextLanding() { return nextLanding; },
			get activeCorridor() { return corridors[sim.theme]; },
		};
	}

	return {
		app,
		state,
		startTutorial,
		startRun,
		pressClose,
		setPaused(paused) { state.paused = !!paused; lastTime = performance.now(); },
	};
}
