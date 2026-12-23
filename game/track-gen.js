// track-gen.js — seeded procedural circuits: 12 named tracks from 12 seeds.
// One job: turn a seed into a closed centreline with tangents, normals, a racing
// line, item-box rows, boost pads and one infield shortcut. Pure and deterministic:
// the same seed always builds the same track (checked headlessly before shipping).

export const TRACK_CATALOG = [
  { seed: 101, name: 'NEON HARBOUR',  theme: 0 },
  { seed: 202, name: 'EMBER RIDGE',   theme: 1 },
  { seed: 303, name: 'AURORA FIELDS', theme: 2 },
  { seed: 404, name: 'VELVET CANYON', theme: 3 },
  { seed: 505, name: 'PRISM LAGOON',  theme: 4 },
  { seed: 606, name: 'MIDNIGHT DUNES', theme: 5 },
  { seed: 707, name: 'CRYSTAL PASS',  theme: 0 },
  { seed: 808, name: 'SOLAR TERRACE', theme: 1 },
  { seed: 909, name: 'MISTY PINES',   theme: 2 },
  { seed: 1111, name: 'RUBY SWITCHBACK', theme: 3 },
  { seed: 1212, name: 'TIDAL LOOP',    theme: 4 },
  { seed: 1313, name: 'STARLIGHT SUMMIT', theme: 5 },
];

export const THEMES = [
  { ground: '#17351f', ground2: '#1d4428', asphalt: '#2b3040', edge: '#f4f6ff', kerb: '#e63b4e', accent: '#37e0ff', decor: '#2e6b3e' },
  { ground: '#4a2c17', ground2: '#5a371d', asphalt: '#33303a', edge: '#fff3e0', kerb: '#ff8a3d', accent: '#ffd23d', decor: '#7a4a22' },
  { ground: '#12283a', ground2: '#17344c', asphalt: '#272d42', edge: '#e8fbff', kerb: '#37e0a0', accent: '#7dffce', decor: '#1e4a63' },
  { ground: '#3a1730', ground2: '#4a1e3e', asphalt: '#2e2a3d', edge: '#ffe9f6', kerb: '#ff4fa3', accent: '#ff9ad5', decor: '#5c2850' },
  { ground: '#0f3440', ground2: '#144454', asphalt: '#26313f', edge: '#e6fbff', kerb: '#2fd4ff', accent: '#ffe45e', decor: '#1b5a6e' },
  { ground: '#2c2340', ground2: '#382c52', asphalt: '#2a2a38', edge: '#f2ecff', kerb: '#9a6bff', accent: '#ffb03d', decor: '#463a6e' },
];

// Small fast seeded RNG (mulberry32) so tracks are reproducible from their seed alone.
export function seededRng(seed) {
  let a = seed >>> 0;
  return function nextRandom() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SAMPLES = 480;          // centreline points per lap
export const TRACK_WIDTH = 176;

// Build one circuit: radial control points -> closed Catmull-Rom spline -> samples
// with tangent/normal/curvature, plus gameplay furniture placed by lap fraction.
export function generateTrack(seed, name, themeIndex) {
  const rng = seededRng(seed);
  const controlCount = 12 + Math.floor(rng() * 4);        // 12–15 corners
  const radii = [];
  for (let i = 0; i < controlCount; i++) radii.push(0.60 + rng() * 0.64);
  // One light smoothing pass: corners stay committed bends, not kinks, and the
  // radial layout can never self-intersect however wild the radii get.
  const copy = radii.slice();
  for (let i = 0; i < controlCount; i++) {
    radii[i] = copy[(i - 1 + controlCount) % controlCount] * 0.18 + copy[i] * 0.64
      + copy[(i + 1) % controlCount] * 0.18;
  }
  const squash = 0.60 + rng() * 0.16;
  const control = radii.map((r, i) => {
    const a = (i / controlCount) * Math.PI * 2;
    return { x: Math.cos(a) * 1020 * r, y: Math.sin(a) * 1020 * r * squash };
  });

  const points = [];
  for (let s = 0; s < SAMPLES; s++) {
    const t = (s / SAMPLES) * controlCount;
    const i = Math.floor(t) % controlCount;
    const f = t - Math.floor(t);
    const p0 = control[(i - 1 + controlCount) % controlCount];
    const p1 = control[i];
    const p2 = control[(i + 1) % controlCount];
    const p3 = control[(i + 2) % controlCount];
    points.push({
      x: catmull(p0.x, p1.x, p2.x, p3.x, f),
      y: catmull(p0.y, p1.y, p2.y, p3.y, f),
    });
  }
  // Tangents, normals, curvature, cumulative length.
  let length = 0;
  for (let s = 0; s < SAMPLES; s++) {
    const prev = points[(s - 1 + SAMPLES) % SAMPLES];
    const next = points[(s + 1) % SAMPLES];
    const p = points[s];
    const dx = next.x - prev.x, dy = next.y - prev.y;
    const m = Math.hypot(dx, dy) || 1;
    p.tx = dx / m; p.ty = dy / m;          // tangent (direction of travel)
    p.nx = -p.ty; p.ny = p.tx;             // left normal
    const ahead = points[(s + 14) % SAMPLES];
    p.curve = angleDiff(Math.atan2(ahead.y - p.y, ahead.x - p.x), Math.atan2(p.ty, p.tx));
    length += Math.hypot(next.x - p.x, next.y - p.y);
    p.dist = length;
  }

  // Racing line: swing wide before a corner, clip the apex inside it.
  for (let s = 0; s < SAMPLES; s++) {
    const look = points[(s + 26) % SAMPLES];
    const here = points[s];
    here.line = clamp(-look.curve * 260 - here.curve * 110, -58, 58);
  }

  // Item-box rows: 5 rows per lap, 4 boxes across the road.
  const itemRows = [0.10, 0.30, 0.50, 0.70, 0.88].map((frac) => {
    const idx = Math.floor(frac * SAMPLES);
    const p = points[idx];
    return [-54, -18, 18, 54].map((off) => ({
      x: p.x + p.nx * off, y: p.y + p.ny * off, idx, active: true, timer: 0,
    }));
  }).flat();

  // Boost pads on two straights (chevrons painted on the asphalt).
  const boostPads = [0.20, 0.60].map((frac) => {
    const idx = Math.floor(frac * SAMPLES);
    const p = points[idx];
    return { x: p.x, y: p.y, idx, angle: Math.atan2(p.ty, p.tx) };
  });

  // One shortcut: a narrow chord cutting a bend. Risky, off the racing line,
  // but it skips ~1/6 of a lap for a driver who spots the gap in the kerbs.
  const cutFrom = Math.floor(0.36 * SAMPLES);
  const cutTo = Math.floor(0.52 * SAMPLES);
  const shortcut = {
    ax: points[cutFrom].x, ay: points[cutFrom].y,
    bx: points[cutTo].x, by: points[cutTo].y,
    fromIdx: cutFrom, toIdx: cutTo, width: 74,
  };

  // Count distinct bends: contiguous runs of high curvature, not raw samples.
  let turns = 0, inBend = false;
  for (let s = 0; s < SAMPLES; s++) {
    const bending = Math.abs(points[s].curve) > 0.14;
    if (bending && !inBend) turns++;
    inBend = bending;
  }

  return {
    seed, name, theme: THEMES[themeIndex % THEMES.length], themeIndex,
    points, samples: SAMPLES, width: TRACK_WIDTH, length,
    itemRows, boostPads, shortcut, turns,
    bounds: trackBounds(points),
  };
}

function catmull(p0, p1, p2, p3, f) {
  const f2 = f * f, f3 = f2 * f;
  return 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2 + (-p0 + 3 * p1 - 3 * p2 + p3) * f3);
}

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

export function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function trackBounds(points) {
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  for (const p of points) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  return { minX: minX - 260, minY: minY - 260, maxX: maxX + 260, maxY: maxY + 260 };
}

// Nearest centreline sample to a world position (global scan; 480 points is cheap
// and immune to the index confusion a shortcut jump would cause a windowed scan).
export function nearestOnTrack(track, x, y) {
  let best = 0, bestD = Infinity;
  for (let i = 0; i < track.samples; i++) {
    const p = track.points[i];
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bestD) { bestD = d; best = i; }
  }
  const p = track.points[best];
  const lateral = (x - p.x) * p.nx + (y - p.y) * p.ny;
  return { idx: best, lateral, dist: Math.sqrt(bestD) };
}

// Distance from a point to the shortcut chord, for surface checks.
export function shortcutDistance(track, x, y) {
  const s = track.shortcut;
  const dx = s.bx - s.ax, dy = s.by - s.ay;
  const len2 = dx * dx + dy * dy || 1;
  const t = clamp(((x - s.ax) * dx + (y - s.ay) * dy) / len2, 0, 1);
  const px = s.ax + dx * t, py = s.ay + dy * t;
  return { dist: Math.hypot(x - px, y - py), t };
}

// A point on the racing line `ahead` samples past `idx`, shifted by `lane` px.
export function racingLinePoint(track, idx, ahead, lane) {
  const p = track.points[((idx + ahead) % track.samples + track.samples) % track.samples];
  const off = p.line + (lane || 0);
  return { x: p.x + p.nx * off, y: p.y + p.ny * off, curve: p.curve, angle: Math.atan2(p.ty, p.tx) };
}

// Grid slot: rows behind the start line, five karts abreast.
export function gridSlot(track, slot) {
  const row = Math.floor(slot / 5), col = slot % 5;
  const idx = ((track.samples - 6 - row * 7) % track.samples + track.samples) % track.samples;
  const p = track.points[idx];
  const off = (col - 2) * 36;
  return {
    x: p.x + p.nx * off, y: p.y + p.ny * off,
    angle: Math.atan2(p.ty, p.tx), idx,
  };
}
