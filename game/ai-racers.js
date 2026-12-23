// ai-racers.js — the 24 rival drivers. One job: turn world state into the same
// {throttle, steer, drift, useItem} input a human produces. Rivals follow the
// racing line with a personal lane, brake for curvature, drift sharp corners
// (painting trails of their own), hunt nearby light trails for a free boost,
// dodge oil slicks, fire items with intent, and rubber-band gently so the pack
// stays a race instead of a parade.

import { clamp, angleDiff, racingLinePoint } from './track-gen.js';

// world: {track, trails, slicks, player, raceTime}
export function aiInput(kart, world, dt) {
  const track = world.track;
  const speed = Math.abs(kart.forwardSpeed || 0);

  // Look further ahead the faster we go; aim at the racing line + personal lane,
  // with a slow weave so the pack does not stack into one train.
  const ahead = Math.round(16 + speed * 0.085);
  const weave = Math.sin(world.raceTime * 0.35 + kart.id * 1.7) * 16;
  let target = racingLinePoint(track, kart.lastIdx, ahead, kart.lane * 0.55 + weave);

  // Trail hunting: a glowing strip nearby is free speed — bend the line onto it.
  if (!kart.trailBoost && speed > 160) {
    const paint = world.trails.nearestTrailPoint(kart.x, kart.y, 210);
    if (paint) {
      const aheadOfUs = (paint.x - kart.x) * Math.cos(kart.angle) + (paint.y - kart.y) * Math.sin(kart.angle);
      if (aheadOfUs > 10) target = { x: paint.x, y: paint.y, curve: target.curve };
    }
  }

  // Slick dodge: shift the aim point away from oil dead ahead.
  for (const slick of world.slicks) {
    const dx = slick.x - kart.x, dy = slick.y - kart.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < 130 * 130) {
      const fwd = dx * Math.cos(kart.angle) + dy * Math.sin(kart.angle);
      if (fwd > 0) {
        const side = dx * -Math.sin(kart.angle) + dy * Math.cos(kart.angle);
        target = { x: target.x + Math.sin(kart.angle) * (side > 0 ? 52 : -52) * -1,
                   y: target.y - Math.cos(kart.angle) * (side > 0 ? 52 : -52) * -1,
                   curve: target.curve };
      }
    }
  }

  const wantAngle = Math.atan2(target.y - kart.y, target.x - kart.x);
  const headingError = angleDiff(wantAngle, kart.angle);
  const steer = clamp(headingError * 2.4, -1, 1);

  // Corner speed from curvature ahead: lift or brake before the bend, not in it.
  const bend = Math.abs(racingLinePoint(track, kart.lastIdx, 30, 0).curve);
  const cornerSpeed = clamp(372 - bend * 780, 185, 372);
  let throttle = 1;
  if (speed > cornerSpeed + 26) throttle = -0.55;
  else if (speed > cornerSpeed) throttle = 0.15;
  if (Math.abs(headingError) > 1.15) throttle = -0.4;   // facing wrong way: recover

  // Drift committed corners (and paint trails doing it), release on exit.
  const drift = bend > 0.125 && speed > 190 && Math.abs(steer) > 0.34 && kart.spinTimer <= 0;

  // Rubber-banding: far behind the player = a little extra pace, far ahead =
  // a little less. Bounded so it never feels scripted.
  const gap = kart.progress - world.player.progress;    // in centreline samples
  kart.rubberBand = clamp(1 - gap * 0.00035, 0.94, 1.07);

  return { throttle, steer, drift, useItem: decideItemUse(kart, world) };
}

// Fire items with readable intent: rockets when a target is in range, slicks
// when chased, boosts on straights, stars/shrinks to start a comeback.
function decideItemUse(kart, world) {
  if (!kart.item || kart.itemCooldown > 0 || kart.spinTimer > 0) return false;
  const bend = Math.abs(racingLinePoint(world.track, kart.lastIdx, 26, 0).curve);
  const straight = bend < 0.14;
  switch (kart.item) {
    case 'boost': return straight && Math.random() < 0.05;
    case 'shield': return Math.random() < 0.02;
    case 'slick': return kart.position <= 12 && Math.random() < 0.03;
    case 'rocket': return kart.position > 1 && Math.random() < 0.045;
    case 'magnet': return kart.position > 1 && Math.random() < 0.04;
    case 'star': return Math.random() < 0.05;
    case 'shrink': return kart.position > 4 && Math.random() < 0.04;
    case 'eraser': return world.trails.points.length > 260 && Math.random() < 0.03;
    default: return false;
  }
}

// Skill-scaled top speed hook used by physics via kart.skill; rubber banding
// folds into skill each frame from main.js.
export function effectiveSkill(kart) {
  return kart.skill * (kart.rubberBand || 1);
}
