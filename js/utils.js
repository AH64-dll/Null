// The `window.rng !== rng` guard is the recursion backstop: game.js is a
// classic script, so top-level declarations become window properties and
// `window.rng` can BE this function (main.js:66's install guard replaces it,
// but if anything ever re-points window.rng at this function, calling it
// must not recurse forever — fall back to Math.random instead).
export function rng() { return window.rng && window.rng !== rng ? window.rng() : Math.random(); }
export function rand(min, max) { return rng() * (max - min) + min; }
export function randInt(min, max) { return Math.floor(rand(min, max + 1)); }
export function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
export function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
export function lerp(a, b, t) { return a + (b - a) * t; }

// Diminishing-returns curve for player.value in combat-facing reads.
// Raw value still climbs unbounded for score/flavor; only power under the
// hood follows this law so the early-game snowball is capped.
export function effectiveValue(v) {
  return v <= 100 ? v : 100 + (v - 100) * 0.5;
}
