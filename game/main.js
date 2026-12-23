// main.js — LIGHTTRAIL GP game state and loop. One job: own the race (grid,
// countdown, laps, positions, items in flight, cup points), feed inputs to
// physics/AI, and stage the ?shot=1..4 screenshot scenes. Track maths lives in
// track-gen.js, handling in kart-physics.js, rivals in ai-racers.js, trails in
// light-trails.js, items in items.js, drawing in render-track.js + hud.js.
//
// The mechanic: drifting lays a glowing light trail that boosts ANY kart riding
// it — so every drift asks "boost myself, or pave the road for my chasers?"

import {
  TRACK_CATALOG, generateTrack, nearestOnTrack, shortcutDistance,
  gridSlot, clamp, angleDiff, seededRng,
} from './track-gen.js';
import { LightTrailField } from './light-trails.js';
import {
  createKart, stepKartPhysics, applyHit, bumpKarts, KART_COLORS, RIVAL_NAMES,
} from './kart-physics.js';
import { ITEM_DEFS, rollItemForPosition, cupPointsFor } from './items.js';
import { aiInput, effectiveSkill } from './ai-racers.js';
import {
  prerenderTrack, drawTrack, drawKart, drawItemBox, drawSlick, drawRocket,
} from './render-track.js';
import { drawRaceHud, drawTrackSelect, drawResults, drawCallout } from './hud.js';
import { KartSound } from './sound.js';

const VIEW_W = 1280, VIEW_H = 720;
const FIELD_SIZE = 25;              // you + 24 rivals
const LAP_TOTAL = 3;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const sound = new KartSound();

const params = new URLSearchParams(location.search);
const shotParam = params.get('shot');
const shotMode = shotParam !== null;

const G = {
  mode: 'select',                   // select | countdown | race | results
  catalogTracks: TRACK_CATALOG.map((c) => generateTrack(c.seed, c.name, c.theme)),
  selectedTrack: 0,
  track: null, prerender: null,
  karts: [], player: null,
  trails: new LightTrailField(),
  boxes: [], rockets: [], slicks: [], particles: [], callouts: [],
  lapTotal: LAP_TOTAL, raceTime: 0, countdown: 0, paused: false,
  message: '', messageTimer: 0, bigBanner: false,
  aheadName: null, behindName: null, gapAheadM: null, gapBehindM: null,
  cupPoints: new Array(FIELD_SIZE).fill(0),
  cupRaceIndex: 0, cupTracksDone: [], results: [], lastCupPoints: 0,
  cupStandings: [], time: 0, shake: 0, finishedCount: 0,
  camera: {
    x: 0, y: 0, zoom: 0.92,
    sees(x, y, margin) {
      const hw = VIEW_W / 2 / this.zoom + (margin || 0);
      const hh = VIEW_H / 2 / this.zoom + (margin || 0);
      return Math.abs(x - this.x) < hw && Math.abs(y - this.y) < hh;
    },
  },
};

// Build the 25-kart field once; races just reset them onto the grid.
function buildField() {
  G.karts = [createKart(0, 'YOU', '#ffe45e', true)];
  for (let i = 0; i < 24; i++) {
    G.karts.push(createKart(i + 1, RIVAL_NAMES[i], KART_COLORS[i], false));
  }
  G.player = G.karts[0];
}

// Reset every kart to its grid slot (player mid-pack, P13) and clear the world.
function setupRace(trackIndex) {
  const entry = TRACK_CATALOG[trackIndex];
  G.selectedTrack = trackIndex;
  G.track = generateTrack(entry.seed, entry.name, entry.theme);
  G.prerender = prerenderTrack(G.track);
  G.boxes = G.track.itemRows;
  G.rockets = []; G.slicks = []; G.particles = []; G.callouts = [];
  G.trails.clear();
  G.raceTime = 0; G.finishedCount = 0; G.paused = false;
  G.message = ''; G.messageTimer = 0;

  const slots = [];
  for (let s = 0; s < FIELD_SIZE; s++) slots.push(s);
  const playerSlot = 12;
  let rivalSlot = 0;
  for (const kart of G.karts) {
    const slot = kart.isPlayer ? playerSlot : slots[rivalSlot === playerSlot ? ++rivalSlot : rivalSlot++];
    const spot = gridSlot(G.track, slot);
    Object.assign(kart, {
      x: spot.x, y: spot.y, vx: 0, vy: 0, angle: spot.angle,
      drifting: false, driftCharge: 0, boostTimer: 0, spinTimer: 0,
      invulnTimer: 0, shieldTimer: 0, starTimer: 0, shrinkTimer: 0,
      magnetTimer: 0, item: null, itemCooldown: 0, trailBoost: false,
      progress: spot.idx - G.track.samples, lastIdx: spot.idx,
      lap: 1, position: slot + 1, finished: false, finishTime: 0,
      speedKmh: 0, forwardSpeed: 0, padClock: 0, rubberBand: 1,
    });
  }
  updateRankings();
  G.camera.x = G.player.x; G.camera.y = G.player.y; G.camera.zoom = 0.92;
  setStatus(`${G.track.name}: 25 karts on the grid, 3 laps. Drift to lay a light trail.`);
}

function startRace(trackIndex) {
  setupRace(trackIndex);
  G.mode = 'countdown';
  G.countdown = 3.55;
  G.bigBanner = false;
}

function setStatus(msg) { if (statusEl) statusEl.textContent = msg; }

function showMessage(msg, seconds) {
  G.message = msg;
  G.messageTimer = seconds || 2.2;
}

// --- Rankings: finished karts by time, the rest by race progress. Gaps in
// metres (6 px ≈ 1 m at kart scale) feed the HUD intent panel.
function updateRankings() {
  const sorted = G.karts.slice().sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  sorted.forEach((kart, i) => { kart.position = i + 1; });
  const p = G.player;
  const ahead = sorted[p.position - 2] || null;
  const behind = sorted[p.position] || null;
  const metresPerSample = (G.track.length / G.track.samples) / 6;
  G.aheadName = ahead ? ahead.name : null;
  G.behindName = behind ? behind.name : null;
  G.gapAheadM = ahead ? Math.max(0, (ahead.progress - p.progress) * metresPerSample) : null;
  G.gapBehindM = behind ? Math.max(0, (p.progress - behind.progress) * metresPerSample) : null;
  return sorted;
}

function kartAheadOf(kart) {
  let best = null, bestGap = Infinity;
  for (const other of G.karts) {
    if (other === kart || other.finished) continue;
    const gap = other.progress - kart.progress;
    if (gap > 0 && gap < bestGap) { bestGap = gap; best = other; }
  }
  return best;
}

// --- Items: apply the effect of whatever the kart is holding.
function useItem(kart) {
  if (!kart.item || kart.itemCooldown > 0 || kart.spinTimer > 0) return;
  const item = kart.item;
  kart.item = null;
  kart.itemCooldown = 0.6;
  const ahead = kartAheadOf(kart);
  switch (item) {
    case 'boost':
      kart.boostTimer = Math.max(kart.boostTimer, 1.5);
      spawnParticles(kart.x, kart.y, '#ffb03d', 16, 190);
      if (kart.isPlayer) sound.boost();
      break;
    case 'shield':
      kart.shieldTimer = 9;
      if (kart.isPlayer) showMessage('SHIELD UP', 1.4);
      break;
    case 'slick':
      G.slicks.push({
        x: kart.x - Math.cos(kart.angle) * 34,
        y: kart.y - Math.sin(kart.angle) * 34,
        owner: kart.id, age: 0, seed: Math.random() * 3,
      });
      break;
    case 'rocket':
      G.rockets.push({
        x: kart.x + Math.cos(kart.angle) * 30,
        y: kart.y + Math.sin(kart.angle) * 30,
        angle: kart.angle, speed: 430, owner: kart.id,
        target: ahead, life: 4.5,
      });
      if (kart.isPlayer) { sound.fire(); showMessage(ahead ? `ROCKET → ${ahead.name}!` : 'ROCKET AWAY!', 1.6); }
      break;
    case 'magnet':
      kart.magnetTimer = 3.2;
      if (kart.isPlayer) showMessage(ahead ? `MAGNET dragging ${ahead.name} back!` : 'MAGNET ON', 1.6);
      break;
    case 'star':
      kart.starTimer = 6;
      spawnParticles(kart.x, kart.y, '#ffe45e', 24, 230);
      if (kart.isPlayer) showMessage('★ STAR POWER!', 1.8);
      break;
    case 'shrink': {
      let hit = 0;
      for (const other of G.karts) {
        if (other !== kart && other.progress > kart.progress && !other.finished) {
          other.shrinkTimer = 5; hit++;
        }
      }
      if (kart.isPlayer) showMessage(`SHRINK! ${hit} karts ahead slowed`, 1.8);
      break;
    }
    case 'eraser': {
      const before = G.trails.points.length;
      G.trails.eraseRivalTrails(kart.id);
      if (kart.isPlayer) showMessage(`ERASER wiped ${before - G.trails.points.length} rival trail points`, 1.8);
      break;
    }
  }
}

function spawnParticles(x, y, color, count, speed) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const v = (0.3 + Math.random() * 0.7) * (speed || 160);
    G.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      life: 0.45 + Math.random() * 0.5, age: 0, color, size: 2.5 + Math.random() * 3.5,
    });
  }
}

// --- Input: arrows/WASD, drift Shift/Space, item E/Ctrl, R restart, P pause.
const keys = new Set();
let itemKeyLatch = false;
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  keys.add(k);
  sound.unlock();
  if (k === 'm') showMessage(sound.toggleMute() ? 'SOUND OFF' : 'SOUND ON', 1.2);
  if (shotMode) return;
  if (G.mode === 'select') {
    if (k === 'arrowright' || k === 'd') G.selectedTrack = (G.selectedTrack + 1) % 12;
    if (k === 'arrowleft' || k === 'a') G.selectedTrack = (G.selectedTrack + 11) % 12;
    if (k === 'arrowdown' || k === 's') G.selectedTrack = (G.selectedTrack + 4) % 12;
    if (k === 'arrowup' || k === 'w') G.selectedTrack = (G.selectedTrack + 8) % 12;
    if (k === 'enter') startRace(G.selectedTrack);
  } else if (G.mode === 'results') {
    if (k === 'enter') {
      const next = (G.selectedTrack + 1) % 12;
      startRace(next);
    }
    if (k === 'escape') G.mode = 'select';
    if (k === 'r') startRace(G.selectedTrack);
  } else {
    if (k === 'p') G.paused = !G.paused;
    if (k === 'r') startRace(G.selectedTrack);
    if (k === 'escape') G.mode = 'select';
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener('pointerdown', (e) => {
  sound.unlock();
  if (shotMode || G.mode !== 'select') return;
  const rect = canvas.getBoundingClientRect();
  const scale = Math.min(rect.width / VIEW_W, rect.height / VIEW_H);
  const lx = (e.clientX - rect.left - (rect.width - VIEW_W * scale) / 2) / scale;
  const ly = (e.clientY - rect.top - (rect.height - VIEW_H * scale) / 2) / scale;
  const cardW = 292, cardH = 148, gapX = 18, gapY = 14;
  const startX = (VIEW_W - 4 * cardW - 3 * gapX) / 2, startY = 140;
  for (let i = 0; i < 12; i++) {
    const x = startX + (i % 4) * (cardW + gapX);
    const y = startY + Math.floor(i / 4) * (cardH + gapY);
    if (lx >= x && lx <= x + cardW && ly >= y && ly <= y + cardH) {
      if (G.selectedTrack === i) startRace(i);
      else G.selectedTrack = i;
    }
  }
});

function playerInput() {
  const up = keys.has('arrowup') || keys.has('w');
  const down = keys.has('arrowdown') || keys.has('s');
  const left = keys.has('arrowleft') || keys.has('a');
  const right = keys.has('arrowright') || keys.has('d');
  const drift = keys.has('shift') || keys.has(' ');
  const item = keys.has('e') || keys.has('control');
  const use = item && !itemKeyLatch;
  itemKeyLatch = item;
  return {
    throttle: up ? 1 : down ? -1 : 0,
    steer: (right ? 1 : 0) - (left ? 1 : 0),
    drift, useItem: use,
  };
}

// --- Race simulation step.
function stepRace(dt) {
  G.raceTime += dt;
  const world = { track: G.track, trails: G.trails, slicks: G.slicks, player: G.player, raceTime: G.raceTime };

  for (const kart of G.karts) {
    if (kart.finished && !kart.isPlayer) {
      // Finished rivals cruise the racing line so the world stays alive.
      kart.item = null;
    }
    const input = kart.isPlayer ? playerInput() : aiInput(kart, world, dt);
    if (input.useItem) useItem(kart);

    // Surface under the kart: road, shortcut gravel, grass; trail strip?
    const near = nearestOnTrack(G.track, kart.x, kart.y);
    const cut = shortcutDistance(G.track, kart.x, kart.y);
    const onShortcut = cut.dist < G.track.shortcut.width / 2 + 4;
    const onRoad = Math.abs(near.lateral) < G.track.width / 2 + 6 || onShortcut;
    const trailColor = G.trails.ridingColorAt(kart.x, kart.y, kart.id);
    kart.trailColor = trailColor;

    const baseSkill = kart.skill;
    if (!kart.isPlayer) kart.skill = effectiveSkill(kart);
    stepKartPhysics(kart, input, dt, { onRoad, onTrail: trailColor !== null });
    kart.skill = baseSkill;

    // Lay paint while drifting — the whole game in one if-statement.
    kart.trailClock -= dt;
    if (kart.drifting && Math.abs(kart.forwardSpeed) > 145 && kart.trailClock <= 0) {
      kart.trailClock = 0.028;
      G.trails.lay(
        kart.x - Math.cos(kart.angle) * 16,
        kart.y - Math.sin(kart.angle) * 16,
        kart.angle, kart.color, kart.id,
      );
      if (kart.isPlayer && Math.random() < 0.5) {
        spawnParticles(kart.x, kart.y, kart.driftCharge > 0.66 ? '#ffe45e' : '#37e0ff', 1, 90);
      }
    }

    // Progress: unwrap centreline index; grass cannot gain places, the
    // shortcut legitimately jumps you forward.
    const nearAfter = nearestOnTrack(G.track, kart.x, kart.y);
    let delta = nearAfter.idx - kart.lastIdx;
    const n = G.track.samples;
    if (delta > n / 2) delta -= n;
    if (delta < -n / 2) delta += n;
    const cap = onShortcut ? 90 : onRoad ? 5 : 0;
    kart.progress += clamp(delta, -5, cap);
    kart.lastIdx = nearAfter.idx;
    const newLap = Math.floor(kart.progress / n) + 1;
    if (newLap > kart.lap) {
      kart.lap = newLap;
      if (kart.isPlayer && newLap === LAP_TOTAL) showMessage('FINAL LAP!', 2.4);
      if (kart.isPlayer && newLap > 1 && newLap < LAP_TOTAL) showMessage(`LAP ${newLap}`, 1.6);
    }
    if (!kart.finished && kart.progress >= LAP_TOTAL * n) {
      kart.finished = true;
      kart.finishTime = G.raceTime;
      G.finishedCount++;
      if (kart.isPlayer) finishRace();
    }

    // Boost pads.
    kart.padClock = Math.max(0, (kart.padClock || 0) - dt);
    if (kart.padClock <= 0) {
      for (const pad of G.track.boostPads) {
        if (Math.hypot(pad.x - kart.x, pad.y - kart.y) < 62) {
          kart.boostTimer = Math.max(kart.boostTimer, 1.1);
          kart.padClock = 2;
          spawnParticles(kart.x, kart.y, '#ffe45e', 10, 170);
          if (kart.isPlayer) sound.boost();
        }
      }
    }

    // Item boxes: grab one if your slot is empty; boxes respawn in 4 s.
    if (!kart.item) {
      for (const box of G.boxes) {
        if (box.active && Math.hypot(box.x - kart.x, box.y - kart.y) < 36) {
          box.active = false;
          box.timer = 4;
          kart.item = rollItemForPosition(kart.position, FIELD_SIZE);
          spawnParticles(box.x, box.y, ITEM_DEFS[kart.item].color, 14, 180);
          if (kart.isPlayer) {
            sound.pickup();
            showMessage(`Got ${ITEM_DEFS[kart.item].label}!`, 1.4);
          }
          break;
        }
      }
    }

    // Magnet: drag the kart ahead back toward you.
    if (kart.magnetTimer > 0) {
      const target = kartAheadOf(kart);
      if (target && Math.hypot(target.x - kart.x, target.y - kart.y) < 330) {
        target.vx += (kart.x - target.x) * dt * 2.6;
        target.vy += (kart.y - target.y) * dt * 2.6;
        kart.boostTimer = Math.max(kart.boostTimer, 0.25);
      }
    }
  }

  // Kart-to-kart bumps (star contact spins the other kart).
  for (let i = 0; i < G.karts.length; i++) {
    for (let j = i + 1; j < G.karts.length; j++) {
      const spun = bumpKarts(G.karts[i], G.karts[j]);
      if (spun) {
        spawnParticles(spun.x, spun.y, '#ffe45e', 18, 220);
        if (spun.isPlayer) { sound.hit(); G.shake = 0.35; }
      }
    }
  }

  // Rockets home to their target and spin it exactly once.
  for (const rocket of G.rockets) {
    rocket.life -= dt;
    rocket.speed = Math.min(620, rocket.speed + dt * 420);
    if (rocket.target && !rocket.target.finished) {
      const want = Math.atan2(rocket.target.y - rocket.y, rocket.target.x - rocket.x);
      rocket.angle += clamp(angleDiff(want, rocket.angle), -3.4 * dt, 3.4 * dt);
    }
    rocket.x += Math.cos(rocket.angle) * rocket.speed * dt;
    rocket.y += Math.sin(rocket.angle) * rocket.speed * dt;
    if (Math.random() < 0.8) spawnParticles(rocket.x, rocket.y, '#ffb03d', 1, 40);
    for (const kart of G.karts) {
      if (kart.id === rocket.owner || kart.finished) continue;
      if (Math.hypot(kart.x - rocket.x, kart.y - rocket.y) < 32) {
        const result = applyHit(kart, rocket);
        spawnParticles(kart.x, kart.y, '#ff4757', 22, 260);
        if (kart.isPlayer && result === 'spun') { sound.hit(); G.shake = 0.4; showMessage('HIT! You spun out', 1.8); }
        if (kart.isPlayer && result === 'shielded') showMessage('SHIELD blocked the rocket!', 1.8);
        rocket.life = 0;
        break;
      }
    }
  }
  G.rockets = G.rockets.filter((r) => r.life > 0);

  // Slicks spin whoever crosses them (owner gets a grace period).
  for (const slick of G.slicks) {
    slick.age += dt;
    for (const kart of G.karts) {
      if (kart.finished || (kart.id === slick.owner && slick.age < 1.2)) continue;
      if (Math.hypot(kart.x - slick.x, kart.y - slick.y) < 30) {
        const result = applyHit(kart, slick);
        if (result === 'spun') {
          spawnParticles(kart.x, kart.y, '#b8c4d8', 14, 180);
          if (kart.isPlayer) { sound.hit(); G.shake = 0.35; showMessage('SLICK! You spun out', 1.8); }
        }
      }
    }
  }
  G.slicks = G.slicks.filter((s) => s.age < 14);

  for (const box of G.boxes) {
    if (!box.active) {
      box.timer -= dt;
      if (box.timer <= 0) box.active = true;
    }
  }

  G.trails.update(dt);
  updateParticles(dt);
  updateRankings();
  if (G.messageTimer > 0) G.messageTimer -= dt;
  sound.engine(G.player.speedKmh, G.player.boostTimer > 0 || G.player.trailBoost);
}

function updateParticles(dt) {
  for (const p of G.particles) {
    p.age += dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= 0.92; p.vy *= 0.92;
  }
  G.particles = G.particles.filter((p) => p.age < p.life);
}

// Player crossed the line: freeze the order, award cup points, show results.
function finishRace() {
  const sorted = updateRankings();
  G.results = sorted.map((kart, i) => ({
    kart,
    position: i + 1,
    time: kart.finished ? kart.finishTime : G.raceTime + (LAP_TOTAL * G.track.samples - kart.progress) * 0.055,
    points: cupPointsFor(i + 1),
  }));
  for (const row of G.results) G.cupPoints[row.kart.id] += row.points;
  G.lastCupPoints = cupPointsFor(G.player.position);
  if (!G.cupTracksDone.includes(G.selectedTrack)) G.cupTracksDone.push(G.selectedTrack);
  G.cupRaceIndex++;
  G.cupStandings = G.karts
    .map((kart) => ({ kart, points: G.cupPoints[kart.id] }))
    .sort((a, b) => b.points - a.points);
  G.mode = 'results';
  sound.finish();
  spawnParticles(G.player.x, G.player.y, '#ffe45e', 60, 340);
  setStatus(`Finished P${G.player.position} of 25 on ${G.track.name}.`);
}

// --- Screenshot staging: ?shot=1 cover pack, 2 item chaos, 3 select, 4 results.
// Each scene is a real race state, posed so one frame tells the whole story.
function stageShot(shot) {
  G.time = 12.3;
  if (shot === '3' || shot === 'select') {
    G.mode = 'select';
    G.selectedTrack = 2;
    G.cupRaceIndex = 1;
    G.cupTracksDone = [0];
    return;
  }
  setupRace(2);                       // AURORA FIELDS
  G.mode = 'race';
  G.raceTime = 83.42;
  const track = G.track;
  const pts = track.points;

  // Pose the pack along the centreline near the start straight: five abreast,
  // rows staggered, everybody mid-race on lap 2.
  const posePack = (frontIdx, rowGap, colGap) => {
    G.karts.forEach((kart, i) => {
      const row = Math.floor(i / 5), col = i % 5;
      const idx = ((frontIdx - row * rowGap) % track.samples + track.samples) % track.samples;
      const p = pts[idx];
      const off = (col - 2) * colGap + Math.sin(i * 2.3) * 7;
      kart.x = p.x + p.nx * off;
      kart.y = p.y + p.ny * off;
      kart.angle = Math.atan2(p.ty, p.tx) + Math.sin(i * 1.9) * 0.14;
      kart.lastIdx = idx;
      kart.progress = track.samples + idx - row * rowGap;
      kart.lap = 2;
      kart.speedKmh = 128 + ((i * 37) % 58);
      kart.forwardSpeed = 300;
      kart.steerVisual = Math.sin(i * 1.3) * 0.6;
    });
  };

  // Paint weaving trails behind the pack, as if everyone just drifted the bend.
  const paintTrails = (frontIdx, lengthSamples) => {
    G.karts.forEach((kart, i) => {
      const row = Math.floor(i / 5), col = i % 5;
      for (let s = 0; s < lengthSamples; s += 2) {
        const idx = ((frontIdx - row * 7 - s) % track.samples + track.samples) % track.samples;
        const p = pts[idx];
        const off = (col - 2) * 36 + Math.sin(s * 0.16 + i) * 26;
        G.trails.lay(p.x + p.nx * off, p.y + p.ny * off, Math.atan2(p.ty, p.tx), kart.color, kart.id);
        const point = G.trails.points[G.trails.points.length - 1];
        point.age = s / lengthSamples * 3.4;
      }
    });
    G.trails.update(0);
  };

  if (shot === '1' || shot === 'start' || shot === 'cover') {
    posePack(64, 6, 37);
    paintTrails(64, 40);
    // Item boxes right in front of the pack so they read in the cover frame.
    const boxIdx = 84;
    const bp = pts[boxIdx];
    G.boxes = [-54, -18, 18, 54].map((off) => ({
      x: bp.x + bp.nx * off, y: bp.y + bp.ny * off, idx: boxIdx, active: true, timer: 0,
    })).concat(G.track.itemRows);
    // Player mid-pack, drifting, riding a rival's trail, rocket ready.
    const p = G.player;
    const pp = pts[50];
    p.x = pp.x + pp.nx * 8; p.y = pp.y + pp.ny * 8;
    p.angle = Math.atan2(pp.ty, pp.tx) + 0.38;
    p.drifting = true; p.driftCharge = 0.78; p.trailBoost = true;
    p.trailColor = '#37e0ff'; p.item = 'rocket'; p.speedKmh = 186; p.lap = 2;
    G.karts[3].boostTimer = 1; G.karts[7].shieldTimer = 5; G.karts[10].starTimer = 4;
    updateRankings();
    p.position = 7;
    G.aheadName = 'JUNO'; G.gapAheadM = 18;
    G.behindName = 'KAIRO'; G.gapBehindM = 9;
    G.bigBanner = true;
    showMessage('LAP 2 — RIDE THE LIGHT!', 99);
    const centre = pts[50];
    G.camera.x = centre.x; G.camera.y = centre.y; G.camera.zoom = 0.9;
    spawnParticles(p.x, p.y, '#37e0ff', 26, 200);
  } else if (shot === '2' || shot === 'play') {
    posePack(120, 7, 36);
    paintTrails(120, 38);
    const p = G.player;
    const pp = pts[108];
    p.x = pp.x + pp.nx * -34; p.y = pp.y + pp.ny * -34;
    p.angle = Math.atan2(pp.ty, pp.tx) + 0.3;
    p.drifting = true; p.driftCharge = 0.55; p.item = 'star'; p.speedKmh = 172;
    // Item chaos around the player: rocket inbound, slick, shield, star, shrink.
    const target = G.karts[2];
    G.rockets.push({
      x: (p.x + target.x) / 2, y: (p.y + target.y) / 2 - 26,
      angle: Math.atan2(target.y - p.y, target.x - p.x), speed: 520,
      owner: 0, target, life: 3,
    });
    G.karts[6].shieldTimer = 6;
    G.karts[8].starTimer = 5;
    G.karts[11].shrinkTimer = 4;
    G.karts[14].spinTimer = 0.5; G.karts[14].angle += 1.9;
    const sp = pts[112];
    G.slicks.push({ x: sp.x + sp.nx * 30, y: sp.y + sp.ny * 30, owner: 4, age: 2, seed: 1.2 });
    const bp = pts[132];
    G.boxes = [-40, 0, 40].map((off) => ({
      x: bp.x + bp.nx * off, y: bp.y + bp.ny * off, idx: 132, active: true, timer: 0,
    })).concat(G.track.itemRows);
    G.callouts = [
      { x: G.rockets[0].x + 10, y: G.rockets[0].y - 96, label: 'ROCKET ➤ homing', color: '#ff4757' },
      { x: G.karts[6].x + 96, y: G.karts[6].y - 30, label: '◉ SHIELD', color: '#37e0ff' },
      { x: G.karts[8].x - 104, y: G.karts[8].y + 44, label: '★ STAR', color: '#ffe45e' },
      { x: G.slicks[0].x - 118, y: G.slicks[0].y - 26, label: '● SLICK!', color: '#b8c4d8' },
      { x: G.karts[11].x + 92, y: G.karts[11].y + 52, label: '▼ SHRUNK', color: '#9a6bff' },
    ];
    updateRankings();
    p.position = 12;
    G.aheadName = 'MIRA'; G.gapAheadM = 24;
    G.behindName = 'DANTE'; G.gapBehindM = 6;
    showMessage('ITEM CHAOS!', 99);
    G.camera.x = pp.x; G.camera.y = pp.y; G.camera.zoom = 0.92;
    spawnParticles(p.x, p.y, '#ffe45e', 30, 230);
  } else if (shot === '4' || shot === 'end') {
    posePack(26, 7, 36);
    paintTrails(26, 60);
    G.raceTime = 214.68;
    G.karts.forEach((kart, i) => {
      kart.lap = 3;
      kart.finished = i < 9;
      kart.finishTime = 208 + i * 1.37;
      kart.progress = LAP_TOTAL * track.samples - i * 9;
    });
    const p = G.player;
    p.finished = true; p.finishTime = 211.42; p.position = 3;
    p.item = null; p.speedKmh = 154; p.boostTimer = 1;
    // Order the field so the player is P3 in the results table.
    const order = [G.karts[4], G.karts[9], p, ...G.karts.filter((k) => ![G.karts[4], G.karts[9], p].includes(k))];
    G.results = order.map((kart, i) => ({
      kart, position: i + 1,
      time: 208.4 + i * 1.31 + (kart.isPlayer ? 0.2 : 0),
      points: cupPointsFor(i + 1),
    }));
    for (const row of G.results) G.cupPoints[row.kart.id] = row.points + 14;
    G.lastCupPoints = cupPointsFor(3);
    G.cupStandings = G.karts
      .map((kart) => ({ kart, points: G.cupPoints[kart.id] }))
      .sort((a, b) => b.points - a.points);
    G.cupRaceIndex = 1;
    G.cupTracksDone = [2];
    G.mode = 'results';
    const centre = pts[8];
    G.camera.x = centre.x; G.camera.y = centre.y; G.camera.zoom = 0.8;
    spawnParticles(p.x, p.y, '#ffe45e', 70, 360);
  }
}

// --- Rendering.
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
}
window.addEventListener('resize', resize);
resize();

function render() {
  const scale = Math.min(canvas.width / VIEW_W, canvas.height / VIEW_H);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0b1026';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale,
    (canvas.width - VIEW_W * scale) / 2, (canvas.height - VIEW_H * scale) / 2);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, VIEW_W, VIEW_H);
  ctx.clip();

  if (G.mode === 'select') {
    drawTrackSelect(ctx, G, VIEW_W, VIEW_H);
    ctx.restore();
    return;
  }

  // World: track blit, then camera-transformed entities.
  const shakeX = G.shake > 0 ? (Math.random() - 0.5) * 14 * G.shake : 0;
  const shakeY = G.shake > 0 ? (Math.random() - 0.5) * 14 * G.shake : 0;
  ctx.save();
  ctx.translate(VIEW_W / 2 + shakeX, VIEW_H / 2 + shakeY);
  drawTrack(ctx, G.prerender, G.camera, VIEW_W, VIEW_H);
  ctx.restore();

  ctx.save();
  ctx.translate(VIEW_W / 2 + shakeX, VIEW_H / 2 + shakeY);
  ctx.scale(G.camera.zoom, G.camera.zoom);
  ctx.translate(-G.camera.x, -G.camera.y);
  G.trails.draw(ctx, G.camera);
  for (const slick of G.slicks) if (G.camera.sees(slick.x, slick.y, 80)) drawSlick(ctx, slick, G.time);
  for (const box of G.boxes) if (G.camera.sees(box.x, box.y, 80)) drawItemBox(ctx, box, G.time);
  for (const rocket of G.rockets) drawRocket(ctx, rocket, G.time);
  const drawOrder = G.karts.slice().sort((a, b) => (a.isPlayer ? 1 : 0) - (b.isPlayer ? 1 : 0));
  for (const kart of drawOrder) {
    if (G.camera.sees(kart.x, kart.y, 110)) drawKart(ctx, kart, G.time);
  }
  for (const p of G.particles) {
    ctx.globalAlpha = 1 - p.age / p.life;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const callout of G.callouts) drawCallout(ctx, callout.x, callout.y, callout.label, callout.color);
  ctx.restore();

  if (G.mode === 'results') drawResults(ctx, G, VIEW_W, VIEW_H);
  else drawRaceHud(ctx, G, VIEW_W, VIEW_H);
  ctx.restore();
}

// --- Main loop with fixed-step simulation.
let lastStamp = performance.now();
let accumulator = 0;
function frame(stamp) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.1, (stamp - lastStamp) / 1000);
  lastStamp = stamp;
  if (shotMode) { render(); return; }        // staged scenes hold still
  G.time += dt;
  if (G.shake > 0) G.shake = Math.max(0, G.shake - dt);

  if (G.mode === 'countdown') {
    const before = Math.ceil(G.countdown);
    G.countdown -= dt;
    const after = Math.ceil(G.countdown);
    if (after !== before && G.countdown > 0) sound.countdownBeep(G.countdown <= 0.55);
    if (G.countdown <= 0) {
      G.mode = 'race';
      showMessage('GO! Drift to paint your boost trail', 2);
    }
  } else if (G.mode === 'race' && !G.paused) {
    accumulator += dt;
    const step = 1 / 60;
    while (accumulator >= step) {
      stepRace(step);
      accumulator -= step;
      if (G.mode !== 'race') { accumulator = 0; break; }
    }
    // Camera follows with a speed-sensitive zoom and look-ahead.
    const p = G.player;
    const lookX = p.x + Math.cos(p.angle) * 90;
    const lookY = p.y + Math.sin(p.angle) * 90;
    G.camera.x += (lookX - G.camera.x) * Math.min(1, dt * 4.5);
    G.camera.y += (lookY - G.camera.y) * Math.min(1, dt * 4.5);
    const targetZoom = 0.98 - clamp(p.speedKmh / 210, 0, 1) * 0.16;
    G.camera.zoom += (targetZoom - G.camera.zoom) * Math.min(1, dt * 2);
  } else if (G.mode === 'results') {
    updateParticles(dt);
  }
  render();
}

buildField();
if (shotMode) stageShot(shotParam);
else setupRace(0);
requestAnimationFrame(frame);
