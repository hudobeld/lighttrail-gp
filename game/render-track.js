// render-track.js — all world drawing: the pre-rendered circuit (ground, kerbs,
// asphalt, start line, shortcut, boost pads), karts, item boxes, slicks and
// rockets. One job: pixels for the world; HUD lives in hud.js. The static track
// is painted once to an offscreen canvas so 25 karts + trails stay at 60 fps.

import { seededRng } from './track-gen.js';
import { kartScale } from './kart-physics.js';

// Paint the whole circuit once. Returns {canvas, originX, originY} to blit from.
export function prerenderTrack(track) {
  const b = track.bounds;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(b.maxX - b.minX);
  canvas.height = Math.ceil(b.maxY - b.minY);
  const ctx = canvas.getContext('2d');
  ctx.translate(-b.minX, -b.minY);
  const theme = track.theme;
  const rng = seededRng(track.seed * 7 + 13);

  // Ground: two-tone mow stripes + scattered decor blobs (trees / rocks).
  ctx.fillStyle = theme.ground;
  ctx.fillRect(b.minX, b.minY, canvas.width, canvas.height);
  ctx.fillStyle = theme.ground2;
  ctx.globalAlpha = 0.5;
  for (let x = b.minX; x < b.maxX; x += 190) ctx.fillRect(x, b.minY, 95, canvas.height);
  ctx.globalAlpha = 1;
  for (let i = 0; i < 300; i++) {
    const x = b.minX + rng() * canvas.width;
    const y = b.minY + rng() * canvas.height;
    const r = 7 + rng() * 19;
    ctx.fillStyle = theme.decor;
    ctx.globalAlpha = 0.32 + rng() * 0.34;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#000000';
    ctx.beginPath(); ctx.arc(x + r * 0.35, y + r * 0.4, r * 0.8, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }

  const pts = track.points;
  const strokeLoop = (width, style, dash) => {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    ctx.lineWidth = width;
    ctx.strokeStyle = style;
    ctx.setLineDash(dash || []);
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.setLineDash([]);
  };

  // Shortcut first (under the main road at both joins): pale gravel chord.
  const s = track.shortcut;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(s.ax, s.ay); ctx.lineTo(s.bx, s.by);
  ctx.lineWidth = s.width + 22; ctx.strokeStyle = theme.edge; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(s.ax, s.ay); ctx.lineTo(s.bx, s.by);
  ctx.lineWidth = s.width; ctx.strokeStyle = '#8a7a5c'; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(s.ax, s.ay); ctx.lineTo(s.bx, s.by);
  ctx.lineWidth = 5; ctx.strokeStyle = '#ffe45e'; ctx.setLineDash([16, 18]); ctx.stroke();
  ctx.setLineDash([]);
  // "SHORTCUT" label along the chord so the option reads before you commit.
  ctx.save();
  ctx.translate((s.ax + s.bx) / 2, (s.ay + s.by) / 2);
  ctx.rotate(Math.atan2(s.by - s.ay, s.bx - s.ax));
  ctx.font = '900 30px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(20,16,8,0.75)';
  ctx.fillText('SHORTCUT »', 0, 10);
  ctx.restore();

  // Road stack: white edge, red/white kerb dashes, asphalt, centre dashes.
  strokeLoop(track.width + 30, theme.edge);
  strokeLoop(track.width + 16, theme.kerb, [46, 46]);
  strokeLoop(track.width, theme.asphalt);
  strokeLoop(6, 'rgba(255,255,255,0.5)', [30, 42]);
  // Racing-line hint: faint accent dashes where the fast line runs.
  ctx.beginPath();
  for (let i = 0; i < pts.length; i += 3) {
    const p = pts[i];
    const x = p.x + p.nx * p.line, y = p.y + p.ny * p.line;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.lineWidth = 4;
  ctx.strokeStyle = theme.accent;
  ctx.globalAlpha = 0.28;
  ctx.setLineDash([4, 26]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  // Boost pads: glowing chevrons.
  for (const pad of track.boostPads) {
    ctx.save();
    ctx.translate(pad.x, pad.y);
    ctx.rotate(pad.angle);
    for (let i = -1; i <= 1; i++) {
      ctx.fillStyle = i === 0 ? '#ffe45e' : '#ffb03d';
      ctx.beginPath();
      ctx.moveTo(i * 26 - 12, -52); ctx.lineTo(i * 26 + 16, 0); ctx.lineTo(i * 26 - 12, 52);
      ctx.lineTo(i * 26 - 30, 52); ctx.lineTo(i * 26 - 2, 0); ctx.lineTo(i * 26 - 30, -52);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  // Start/finish checker band across the road at sample 0.
  const p0 = pts[0];
  ctx.save();
  ctx.translate(p0.x, p0.y);
  ctx.rotate(Math.atan2(p0.ty, p0.tx));
  const cell = 22;
  for (let row = 0; row < 2; row++) {
    for (let col = -4; col < 4; col++) {
      ctx.fillStyle = (row + col) % 2 === 0 ? '#ffffff' : '#14161f';
      ctx.fillRect(row * cell - cell, col * cell, cell, cell);
    }
  }
  ctx.restore();

  return { canvas, originX: b.minX, originY: b.minY };
}

// Blit the visible slice of the pre-rendered circuit.
export function drawTrack(ctx, prerender, camera, viewW, viewH) {
  const sx = camera.x - viewW / 2 / camera.zoom - prerender.originX;
  const sy = camera.y - viewH / 2 / camera.zoom - prerender.originY;
  const sw = viewW / camera.zoom, sh = viewH / camera.zoom;
  ctx.drawImage(prerender.canvas, sx, sy, sw, sh, -viewW / 2, -viewH / 2, viewW, viewH);
}

// One kart, top-down: shadow, wheels, body in its colour, nose stripe, cockpit,
// spoiler, driver helmet, number. Player gets a bouncing marker + name tag.
export function drawKart(ctx, kart, time) {
  ctx.save();
  ctx.translate(kart.x, kart.y);
  const scale = kartScale(kart);
  ctx.scale(scale, scale);
  // Soft shadow (unrotated offset reads as height).
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(4, 7, 21, 13, 0, 0, Math.PI * 2); ctx.fill();
  ctx.rotate(kart.angle);

  const flash = kart.invulnTimer > 0 && kart.spinTimer <= 0 && Math.floor(time * 14) % 2 === 0;
  const body = flash ? '#ffffff' : kart.color;

  // Boost flames behind the kart.
  if (kart.boostTimer > 0 || kart.trailBoost || kart.starTimer > 0) {
    const flame = 16 + Math.sin(time * 40 + kart.id) * 6;
    const grad = ctx.createLinearGradient(-18, 0, -18 - flame - 14, 0);
    grad.addColorStop(0, kart.trailBoost && kart.boostTimer <= 0 ? (kart.trailColor || '#37e0ff') : '#ffe45e');
    grad.addColorStop(1, 'rgba(255,90,40,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-17, -7); ctx.lineTo(-20 - flame - 14, 0); ctx.lineTo(-17, 7);
    ctx.closePath(); ctx.fill();
  }

  // Wheels (front pair turns with steering).
  ctx.fillStyle = '#14161f';
  for (const [wx, wy, front] of [[11, -13, 1], [11, 13, 1], [-12, -13, 0], [-12, 13, 0]]) {
    ctx.save();
    ctx.translate(wx, wy);
    if (front) ctx.rotate(kart.steerVisual * 0.45);
    roundRect(ctx, -6, -4, 12, 8, 3); ctx.fill();
    ctx.restore();
  }
  // Body + nose.
  ctx.fillStyle = body;
  roundRect(ctx, -18, -12, 38, 24, 9); ctx.fill();
  ctx.fillStyle = shade(body, -38);
  roundRect(ctx, 8, -9, 13, 18, 6); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  roundRect(ctx, 13, -3, 8, 6, 3); ctx.fill();
  // Spoiler.
  ctx.fillStyle = shade(body, -55);
  roundRect(ctx, -21, -14, 7, 28, 3); ctx.fill();
  // Cockpit + helmet.
  ctx.fillStyle = '#1b2030';
  ctx.beginPath(); ctx.ellipse(-3, 0, 10, 8.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = kart.isPlayer ? '#ffffff' : shade(body, 55);
  ctx.beginPath(); ctx.arc(-4, 0, 6.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(20,24,40,0.8)';
  ctx.beginPath(); ctx.ellipse(-1.5, 0, 3.4, 5, 0, 0, Math.PI * 2); ctx.fill();
  // Number roundel.
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.beginPath(); ctx.arc(-13, 0, 5.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#14161f';
  ctx.font = '900 8px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(kart.id + 1), -13, 0.5);
  ctx.restore();

  // Star sparkle ring / shield bubble (screen-aligned, drawn unrotated).
  if (kart.shieldTimer > 0) {
    ctx.save();
    ctx.translate(kart.x, kart.y);
    ctx.strokeStyle = 'rgba(55,224,255,0.95)';
    ctx.fillStyle = 'rgba(55,224,255,0.16)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, 30 + Math.sin(time * 6) * 2, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  if (kart.starTimer > 0) {
    ctx.save();
    ctx.translate(kart.x, kart.y);
    ctx.fillStyle = '#ffe45e';
    for (let i = 0; i < 6; i++) {
      const a = time * 5 + (i / 6) * Math.PI * 2;
      star(ctx, Math.cos(a) * 30, Math.sin(a) * 30, 7);
    }
    ctx.restore();
  }
  if (kart.isPlayer) {
    ctx.save();
    ctx.translate(kart.x, kart.y - 44 + Math.sin(time * 5) * 3);
    ctx.fillStyle = '#ffe45e';
    ctx.strokeStyle = '#14161f';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 10); ctx.lineTo(-9, -4); ctx.lineTo(9, -4);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.font = '900 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(10,12,24,0.85)';
    ctx.strokeText('YOU', 0, -10);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('YOU', 0, -10);
    ctx.restore();
  }
}

// Floating item box: rotating rainbow cube with a ? — readable before you hit it.
export function drawItemBox(ctx, box, time) {
  if (!box.active) return;
  const bob = Math.sin(time * 3.4 + box.x * 0.01) * 4;
  ctx.save();
  ctx.translate(box.x, box.y + bob);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(0, 16 - bob, 15, 6, 0, 0, Math.PI * 2); ctx.fill();
  const hue = (time * 160 + box.x) % 360;
  ctx.rotate(Math.sin(time * 2.2 + box.y * 0.01) * 0.22);
  ctx.fillStyle = `hsl(${hue}, 92%, 60%)`;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  roundRect(ctx, -16, -16, 32, 32, 7); ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  roundRect(ctx, -16, -16, 32, 13, 7); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 24px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('?', 0, 1);
  ctx.restore();
}

// Oil slick: dark glossy puddle with a rainbow sheen edge.
export function drawSlick(ctx, slick, time) {
  ctx.save();
  ctx.translate(slick.x, slick.y);
  ctx.fillStyle = 'rgba(12,14,24,0.88)';
  ctx.beginPath(); ctx.ellipse(0, 0, 26, 19, slick.seed, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = `hsla(${(time * 90 + slick.seed * 60) % 360}, 90%, 65%, 0.8)`;
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.ellipse(0, 0, 22, 15, slick.seed, 0.4, 2.6); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.beginPath(); ctx.ellipse(-8, -6, 7, 3.4, -0.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// Homing rocket with exhaust trail.
export function drawRocket(ctx, rocket, time) {
  ctx.save();
  ctx.translate(rocket.x, rocket.y);
  ctx.rotate(rocket.angle);
  const flame = 12 + Math.sin(time * 46) * 5;
  ctx.fillStyle = '#ffb03d';
  ctx.beginPath(); ctx.moveTo(-12, -4); ctx.lineTo(-12 - flame, 0); ctx.lineTo(-12, 4); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e8ecf6';
  roundRect(ctx, -13, -6, 26, 12, 6); ctx.fill();
  ctx.fillStyle = '#ff4757';
  ctx.beginPath(); ctx.moveTo(13, -6); ctx.lineTo(23, 0); ctx.lineTo(13, 6); ctx.closePath(); ctx.fill();
  roundRect(ctx, -15, -11, 8, 6, 2); ctx.fill();
  roundRect(ctx, -15, 5, 8, 6, 2); ctx.fill();
  ctx.restore();
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function star(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath(); ctx.fill();
}

// Lighten/darken a #rrggbb colour by `amt` per channel.
export function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, (n >> 16) + amt));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
  const b = Math.max(0, Math.min(255, (n & 255) + amt));
  return `rgb(${r},${g},${b})`;
}
