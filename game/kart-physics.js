// kart-physics.js — arcade kart handling: acceleration, steering, drifting with
// a chargeable mini-turbo, off-track drag, boost states and the one-spin hit.
// One job: advance one kart by dt given a driver's input and the surface under it.
// Feel rules from the brief: drift has intent (hold + steer, release for turbo),
// boost reads instantly (higher top speed + flames), a hit spins you exactly once.

import { clamp, angleDiff } from './track-gen.js';

export const KART_COLORS = [
  '#ff4757', '#ffa502', '#2ed573', '#1e90ff', '#eccc68', '#ff6b81', '#7bed9f',
  '#70a1ff', '#e84118', '#fbc531', '#4cd137', '#00a8ff', '#9c88ff', '#fd79a8',
  '#00d2d3', '#ff9f43', '#54a0ff', '#5f27cd', '#c8d6e5', '#1dd1a1', '#f368e0',
  '#ff6348', '#2bcbba', '#a55eea', '#fed330',
];

export const RIVAL_NAMES = [
  'VEX', 'MIRA', 'ORIN', 'JUNO', 'KAIRO', 'SABLE', 'PIXA', 'DANTE', 'LUMA', 'RHYS',
  'NOVA', 'FABLE', 'INDIGO', 'ZEPH', 'MOSS', 'CINDER', 'HALO', 'BRIO', 'TALON',
  'WREN', 'ONYX', 'SOLA', 'FERN', 'QUILL',
];

// Create a kart with every race state field in one place.
export function createKart(id, name, color, isPlayer) {
  return {
    id, name, color, isPlayer,
    x: 0, y: 0, vx: 0, vy: 0, angle: 0,
    steerVisual: 0, drifting: false, driftDir: 0, driftCharge: 0, driftTime: 0,
    boostTimer: 0, trailBoost: false, trailColor: null, miniTurboFlash: 0,
    spinTimer: 0, spinAngle: 0, invulnTimer: 0,
    shieldTimer: 0, starTimer: 0, shrinkTimer: 0, magnetTimer: 0,
    item: null, itemCooldown: 0,
    progress: 0, lastIdx: 0, lap: 1, position: id + 1, finished: false, finishTime: 0,
    skill: 0.92 + ((id * 37) % 13) / 100,       // AI pace spread 0.92–1.04
    lane: ((id * 53) % 71) - 35,                 // preferred lateral offset
    aggression: ((id * 29) % 10) / 10,
    trailClock: 0, sparkClock: 0, offTrack: false, speedKmh: 0,
  };
}

const BASE_TOP_SPEED = 330;         // px/s on asphalt
const TRAIL_TOP_SPEED = 452;        // riding a light trail
const BOOST_TOP_SPEED = 478;        // item / mini-turbo / pad boost
const OFFTRACK_TOP_SPEED = 168;

// Advance one kart. input: {throttle -1..1, steer -1..1, drift bool}
// surface: {onRoad bool, onTrail bool} sampled by the caller.
export function stepKartPhysics(kart, input, dt, surface) {
  // Timers tick down here so every state has one owner.
  for (const key of ['boostTimer', 'spinTimer', 'invulnTimer', 'shieldTimer',
    'starTimer', 'shrinkTimer', 'magnetTimer', 'itemCooldown']) {
    if (kart[key] > 0) kart[key] = Math.max(0, kart[key] - dt);
  }

  const fx = Math.cos(kart.angle), fy = Math.sin(kart.angle);
  let forwardSpeed = kart.vx * fx + kart.vy * fy;
  const spinning = kart.spinTimer > 0;

  // --- Drift state: hold drift while steering at speed. Release = mini-turbo
  // scaled by charge, so a long committed drift pays more than a tap.
  const wantsDrift = input.drift && Math.abs(input.steer) > 0.25 && forwardSpeed > 150 && !spinning;
  if (wantsDrift && !kart.drifting) {
    kart.drifting = true;
    kart.driftDir = Math.sign(input.steer);
    kart.driftCharge = 0;
    kart.driftTime = 0;
  }
  if (kart.drifting) {
    kart.driftTime += dt;
    kart.driftCharge = clamp(kart.driftCharge + dt / 1.15, 0, 1);
    if (!input.drift || forwardSpeed < 90 || spinning) {
      kart.drifting = false;
      if (kart.driftCharge > 0.32 && !spinning) {
        kart.boostTimer = Math.max(kart.boostTimer, 0.45 + kart.driftCharge * 0.95);
        kart.miniTurboFlash = 0.35;
      }
      kart.driftCharge = 0;
    }
  }
  if (kart.miniTurboFlash > 0) kart.miniTurboFlash -= dt;

  // --- Steering: sharper while drifting, lazy at a standstill, none while spinning.
  const speedFactor = clamp(Math.abs(forwardSpeed) / 190, 0, 1);
  let turnRate = 2.55 * speedFactor;
  if (kart.drifting) turnRate = 3.35 * speedFactor;
  if (spinning) {
    kart.spinAngle += dt * 11;
    kart.angle += dt * 11 * kart.spinDir;
  } else {
    const steer = kart.drifting
      ? kart.driftDir * (0.62 + 0.55 * Math.abs(input.steer)) * Math.sign(input.steer || kart.driftDir)
      : input.steer;
    kart.angle += clamp(steer, -1.25, 1.25) * turnRate * dt * (forwardSpeed < 0 ? -1 : 1);
  }
  kart.steerVisual += (input.steer - kart.steerVisual) * Math.min(1, dt * 10);

  // --- Top speed from state: boost > trail > road > grass; shrink caps you hard.
  let topSpeed = surface.onRoad ? BASE_TOP_SPEED : OFFTRACK_TOP_SPEED;
  kart.trailBoost = surface.onTrail && !spinning;
  if (kart.trailBoost) topSpeed = Math.max(topSpeed, TRAIL_TOP_SPEED);
  if (kart.boostTimer > 0 || kart.starTimer > 0) topSpeed = BOOST_TOP_SPEED;
  if (kart.shrinkTimer > 0) topSpeed = Math.min(topSpeed, 215);
  topSpeed *= kart.isPlayer ? 1 : kart.skill;

  // --- Engine / brake / reverse along the (new) heading.
  const nfx = Math.cos(kart.angle), nfy = Math.sin(kart.angle);
  forwardSpeed = kart.vx * nfx + kart.vy * nfy;
  let lateralSpeed = -kart.vx * nfy + kart.vy * nfx;
  const accel = kart.boostTimer > 0 || kart.trailBoost ? 430 : 300;
  if (!spinning) {
    if (input.throttle > 0) forwardSpeed += accel * input.throttle * dt;
    else if (input.throttle < 0) forwardSpeed += (forwardSpeed > 20 ? -460 : -190) * dt;
  }
  // Drag pulls speed toward the cap smoothly, so boost decays instead of snapping.
  if (forwardSpeed > topSpeed) forwardSpeed -= (forwardSpeed - topSpeed) * Math.min(1, dt * 1.6);
  forwardSpeed -= forwardSpeed * dt * (surface.onRoad ? 0.22 : 0.85);
  if (spinning) forwardSpeed -= forwardSpeed * dt * 2.4;

  // --- Grip: kill lateral slide fast normally, slowly while drifting (that's
  // the slide you paint trails with), barely at all on grass.
  const grip = kart.drifting ? 2.1 : surface.onRoad ? 8.5 : 3.2;
  lateralSpeed -= lateralSpeed * Math.min(1, dt * grip);

  kart.vx = nfx * forwardSpeed - nfy * lateralSpeed;
  kart.vy = nfy * forwardSpeed + nfx * lateralSpeed;
  kart.x += kart.vx * dt;
  kart.y += kart.vy * dt;
  kart.offTrack = !surface.onRoad;
  kart.speedKmh = Math.round(Math.abs(forwardSpeed) * 0.42);
  kart.forwardSpeed = forwardSpeed;
  return forwardSpeed;
}

// A hit spins the kart exactly once (0.9 s), then brief invulnerability stops
// chain-stuns. Shield and star absorb the hit instead. Returns what happened.
export function applyHit(kart, source) {
  if (kart.invulnTimer > 0 || kart.finished) return 'ignored';
  if (kart.starTimer > 0) return 'starred';
  if (kart.shieldTimer > 0) {
    kart.shieldTimer = 0;
    kart.invulnTimer = 1.2;
    return 'shielded';
  }
  kart.spinTimer = 0.9;
  kart.spinDir = source && source.x !== undefined && (source.x - kart.x) * Math.sin(kart.angle) > 0 ? -1 : 1;
  kart.invulnTimer = 1.8;
  kart.drifting = false;
  kart.driftCharge = 0;
  return 'spun';
}

// Kart-to-kart bump: soft positional push + speed exchange; a starred kart
// spins the other one instead of bouncing.
export function bumpKarts(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const d2 = dx * dx + dy * dy;
  const minDist = 30;
  if (d2 > minDist * minDist || d2 === 0) return null;
  const d = Math.sqrt(d2);
  const push = (minDist - d) / 2;
  const nx = dx / d, ny = dy / d;
  a.x -= nx * push; a.y -= ny * push;
  b.x += nx * push; b.y += ny * push;
  if (a.starTimer > 0 && b.starTimer <= 0) return applyHit(b, a) === 'spun' ? b : null;
  if (b.starTimer > 0 && a.starTimer <= 0) return applyHit(a, b) === 'spun' ? a : null;
  const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  if (rel > 0) {
    a.vx -= nx * rel * 0.42; a.vy -= ny * rel * 0.42;
    b.vx += nx * rel * 0.42; b.vy += ny * rel * 0.42;
  }
  return null;
}

export function kartScale(kart) {
  return kart.shrinkTimer > 0 ? 0.62 : 1;
}

export { angleDiff };
