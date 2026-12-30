/* Seeded, deterministic random numbers (mulberry32). The whole game derives
   its randomness from the post's `seed` config value, so a given seed always
   produces the same floors, people, monsters and corridors. */
export function createRng(seed) {
	let s = (Number(seed) >>> 0) || 1;
	return () => {
		s = (s + 0x6d2b79f5) >>> 0;
		let t = Math.imul(s ^ (s >>> 15), 1 | s);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export function rngInt(rng, min, max) {
	return min + Math.floor(rng() * (max - min + 1));
}

export function rngPick(rng, list) {
	return list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
}

/** Pick `count` entries, avoiding duplicates while the pool allows it. */
export function rngPickMany(rng, list, count) {
	const pool = list.slice();
	const out = [];
	for (let i = 0; i < count; i++) {
		if (!pool.length) pool.push(...list);
		const idx = Math.floor(rng() * pool.length);
		out.push(pool.splice(idx, 1)[0]);
	}
	return out;
}

/** A small integer hash used for per-floor decoration choices. */
export function hashInt(a, b) {
	let h = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca6b)) >>> 0;
	h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d) >>> 0;
	h ^= h >>> 12;
	return h >>> 0;
}
