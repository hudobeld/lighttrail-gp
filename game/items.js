// items.js — the 8 item types, position-weighted comeback rolls, and the
// one-line "intent" each item shows in the HUD panel before you fire it, so an
// item always reads before it hits. One job: define items and who gets what.
// Effects themselves are applied by main.js, which owns the world state.

export const ITEM_DEFS = {
  boost:   { icon: '»',  label: 'TURBO',   color: '#ffb03d', intent: 'Instant boost — fire on a straight' },
  shield:  { icon: '◉',  label: 'SHIELD',  color: '#37e0ff', intent: 'Bubble blocks one hit' },
  slick:   { icon: '●',  label: 'SLICK',   color: '#b8c4d8', intent: 'Drops oil behind you — spins chasers' },
  rocket:  { icon: '➤',  label: 'ROCKET',  color: '#ff4757', intent: 'Homes to the kart ahead — spins it' },
  magnet:  { icon: '∩',  label: 'MAGNET',  color: '#ff6b81', intent: 'Drags the kart ahead back toward you' },
  star:    { icon: '★',  label: 'STAR',    color: '#ffe45e', intent: 'Invincible + fast — contact spins rivals' },
  shrink:  { icon: '▼',  label: 'SHRINK',  color: '#9a6bff', intent: 'Shrinks every kart ahead of you' },
  eraser:  { icon: '⌫',  label: 'ERASER',  color: '#7dffce', intent: 'Wipes rival light trails off the track' },
};

export const ITEM_KEYS = Object.keys(ITEM_DEFS);

// Comeback weighting: the further back you are, the stronger the roll. Leaders
// get defensive tools, the tail gets race-changers — that is the comeback engine.
const ROLL_TABLES = [
  // positions 1–4 (front): defend
  [['slick', 30], ['shield', 28], ['boost', 22], ['eraser', 12], ['magnet', 8]],
  // positions 5–12 (midfield): mixed
  [['boost', 24], ['rocket', 20], ['shield', 16], ['slick', 14], ['magnet', 12], ['eraser', 8], ['shrink', 6]],
  // positions 13–19 (chasing): attack
  [['rocket', 26], ['boost', 22], ['star', 14], ['shrink', 14], ['magnet', 14], ['eraser', 10]],
  // positions 20–25 (tail): rescue package
  [['star', 28], ['rocket', 24], ['shrink', 20], ['boost', 18], ['magnet', 10]],
];

export function rollItemForPosition(position, fieldSize, rng) {
  const frac = position / Math.max(1, fieldSize);
  const table = frac <= 0.16 ? ROLL_TABLES[0]
    : frac <= 0.48 ? ROLL_TABLES[1]
    : frac <= 0.76 ? ROLL_TABLES[2] : ROLL_TABLES[3];
  let total = 0;
  for (const [, w] of table) total += w;
  let roll = (rng ? rng() : Math.random()) * total;
  for (const [key, w] of table) {
    roll -= w;
    if (roll <= 0) return key;
  }
  return table[0][0];
}

// HUD intent line: what this item will do, and to whom, right now.
export function describeItemIntent(itemKey, aheadName, aheadGapM) {
  if (!itemKey) return 'Drive through a ? box to grab an item';
  const def = ITEM_DEFS[itemKey];
  // Target name + gap already sit on the AHEAD line below, so the intent
  // stays a short two-line promise that never overflows its panel.
  void aheadName; void aheadGapM;
  return def.intent;
}

// Cup points for a finishing position (25 karts): steep at the front.
export function cupPointsFor(position) {
  const table = [25, 20, 16, 13, 11, 10, 9, 8, 7, 6, 5, 5, 4, 4, 3, 3, 2, 2, 2, 1, 1, 1, 1, 1, 1];
  return table[Math.min(position - 1, table.length - 1)] || 1;
}
