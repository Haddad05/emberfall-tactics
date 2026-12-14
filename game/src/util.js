// util.js — deterministic RNG, math helpers and tile hashing for EMBERFALL TACTICS.
// Everything visual that must look "hand-placed" (grass tufts, ash drifts, cracks)
// is derived from hash2(x, y) so a map renders identically on every visit and in
// every screenshot, with no stored art assets at all.

/** mulberry32: tiny seedable PRNG; the same seed always replays the same battle. */
export function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return function rng() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer hash of a tile coordinate, 0..1 — stable decoration placement. */
export function hash2(x, y, salt = 0) {
  let h = Math.imul(x + 374761393, 668265263) ^ Math.imul(y + 2246822519, 3266489917) ^ Math.imul(salt + 1, 974634777);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const manhattan = (ax, ay, bx, by) => Math.abs(ax - bx) + Math.abs(ay - by);
export const key = (x, y) => x + ',' + y;

/** Ease-out cubic for unit movement and UI slides. */
export const easeOut = (t) => 1 - Math.pow(1 - t, 3);
/** Ease-in-out for attack lunges. */
export const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

/** Pick a weighted entry: [[value, weight], ...] with rng in [0,1). */
export function pickWeighted(rng, entries) {
  let total = 0;
  for (const [, w] of entries) total += w;
  let roll = rng() * total;
  for (const [v, w] of entries) { roll -= w; if (roll <= 0) return v; }
  return entries[entries.length - 1][0];
}

/** Format a signed modifier the way tactics players expect: +3 / -2 / ±0. */
export const signed = (n) => (n > 0 ? '+' + n : n < 0 ? '' + n : '±0');
