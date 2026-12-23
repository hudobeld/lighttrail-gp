// hud.js — every screen-space readout: position/lap, the gap + item-intent
// panel, minimap, speedometer, drift charge, countdown, the 12-track select
// screen and cup results. One job: make race state readable at a glance —
// including shrunk to a 768px-wide screenshot, so type is big and panels bold.

import { ITEM_DEFS, ITEM_KEYS, describeItemIntent } from './items.js';
import { roundRect } from './render-track.js';

export const SCALE_STATS = '12 TRACKS · 24 RIVALS · 8 ITEMS · 3-LAP CUP';
export const GAME_TITLE = 'LIGHTTRAIL GP';

function panel(ctx, x, y, w, h, alpha) {
  ctx.save();
  ctx.fillStyle = `rgba(10,14,30,${alpha === undefined ? 0.82 : alpha})`;
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2;
  roundRect(ctx, x, y, w, h, 14);
  ctx.fill(); ctx.stroke();
  ctx.restore();
}

function text(ctx, str, x, y, size, color, align, weight) {
  ctx.save();
  ctx.font = `${weight || 900} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color || '#ffffff';
  ctx.fillText(str, x, y);
  ctx.restore();
}

// Top banner: title + scale stats. Big on the cover shot, compact in a race.
export function drawBanner(ctx, viewW, big) {
  const h = big ? 92 : 52;
  const grad = ctx.createLinearGradient(0, 0, viewW, 0);
  grad.addColorStop(0, '#141b3d');
  grad.addColorStop(0.5, '#232a5e');
  grad.addColorStop(1, '#141b3d');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, viewW, h);
  ctx.fillStyle = '#37e0ff';
  ctx.fillRect(0, h - 4, viewW, 4);
  if (big) {
    text(ctx, GAME_TITLE, viewW / 2, 30, 44, '#ffffff', 'center');
    text(ctx, SCALE_STATS, viewW / 2, 70, 30, '#ffe45e', 'center');
  } else {
    text(ctx, `${GAME_TITLE}   ·   ${SCALE_STATS}`, viewW / 2, 26, 24, '#ffffff', 'center');
  }
  return h;
}

// Full race HUD. G carries player, karts, track, gaps, message, countdown.
export function drawRaceHud(ctx, G, viewW, viewH) {
  const bannerH = drawBanner(ctx, viewW, G.bigBanner);
  const p = G.player;

  // Position + lap, top-left, huge.
  panel(ctx, 16, bannerH + 14, 252, 118);
  text(ctx, `POS ${p.position}`, 32, bannerH + 52, 50, '#ffe45e');
  text(ctx, '/ 25', 212, bannerH + 58, 25, '#c8d6e5');
  text(ctx, `LAP ${Math.min(p.lap, G.lapTotal)} / ${G.lapTotal}`, 34, bannerH + 102, 34, '#ffffff');
  if (p.lap === G.lapTotal && !p.finished) text(ctx, 'FINAL LAP!', 150, bannerH + 102, 22, '#ff6b81');

  // Track name + race clock under the position panel.
  panel(ctx, 16, bannerH + 142, 252, 44, 0.7);
  text(ctx, G.track.name, 30, bannerH + 158, 19, '#7dffce');
  text(ctx, formatTime(G.raceTime), 30, bannerH + 178, 17, '#c8d6e5', 'left', 700);

  // Right panel: item slot + intent, gaps to the karts around you.
  const rx = viewW - 348;
  panel(ctx, rx, bannerH + 14, 332, 212);
  text(ctx, 'ITEM  [E]', rx + 18, bannerH + 36, 20, '#c8d6e5');
  const def = p.item ? ITEM_DEFS[p.item] : null;
  ctx.save();
  ctx.fillStyle = def ? def.color : 'rgba(255,255,255,0.12)';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  roundRect(ctx, rx + 18, bannerH + 52, 74, 74, 12);
  ctx.fill(); ctx.stroke();
  ctx.restore();
  text(ctx, def ? def.icon : '?', rx + 55, bannerH + 90, 44, def ? '#14161f' : '#8a94ad', 'center');
  text(ctx, def ? def.label : 'NO ITEM', rx + 108, bannerH + 74, 32, def ? def.color : '#8a94ad');
  wrapText(ctx, describeItemIntent(p.item, G.aheadName, G.gapAheadM), rx + 108, bannerH + 104, 208, 19, '#e8ecf6');
  text(ctx, `▲ AHEAD  ${G.aheadName || '—'}  ${G.gapAheadM === null ? '' : Math.round(G.gapAheadM) + 'm'}`, rx + 18, bannerH + 166, 21, '#ffb03d');
  text(ctx, `▼ BEHIND ${G.behindName || '—'}  ${G.gapBehindM === null ? '' : Math.round(G.gapBehindM) + 'm'}`, rx + 18, bannerH + 194, 21, '#70a1ff');

  drawMinimap(ctx, G, 16, viewH - 196, 252, 180);
  drawSpeedometer(ctx, G, viewW - 150, viewH - 118);

  // Drift charge / trail-boost state, bottom centre — the mechanic's readout.
  const cx = viewW / 2;
  if (p.trailBoost) {
    panel(ctx, cx - 190, viewH - 64, 380, 48, 0.85);
    text(ctx, '✦ ON LIGHT TRAIL — BOOST!', cx, viewH - 39, 26, p.trailColor || '#37e0ff', 'center');
  } else if (p.drifting || p.driftCharge > 0) {
    panel(ctx, cx - 190, viewH - 64, 380, 48, 0.85);
    text(ctx, 'DRIFTING — LAYING TRAIL', cx - 172, viewH - 47, 19, '#ffffff');
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    roundRect(ctx, cx - 172, viewH - 34, 344, 12, 6); ctx.fill();
    ctx.fillStyle = p.driftCharge > 0.66 ? '#ffe45e' : '#37e0ff';
    roundRect(ctx, cx - 172, viewH - 34, 344 * p.driftCharge, 12, 6); ctx.fill();
  } else {
    text(ctx, 'Arrows/WASD drive · SHIFT drift = lay trail · E item · R restart · P pause',
      cx, viewH - 24, 18, 'rgba(255,255,255,0.85)', 'center', 700);
  }

  // Centre message (countdown, FINAL LAP, FINISH) + pause veil.
  if (G.countdown > 0) {
    const n = Math.ceil(G.countdown);
    text(ctx, G.countdown <= 0.55 ? 'GO!' : String(n), viewW / 2, viewH / 2 - 40, 130,
      G.countdown <= 0.55 ? '#2ed573' : '#ffe45e', 'center');
    text(ctx, 'Drift to paint a boost trail — rivals can ride it too!', viewW / 2, viewH / 2 + 44, 26, '#ffffff', 'center');
  } else if (G.message && G.messageTimer > 0) {
    ctx.save();
    ctx.font = '900 32px system-ui, sans-serif';
    const msgW = Math.min(880, ctx.measureText(G.message).width + 56);
    ctx.restore();
    panel(ctx, viewW / 2 - msgW / 2, bannerH + 18, msgW, 58, 0.88);
    text(ctx, G.message, viewW / 2, bannerH + 48, 32, '#ffe45e', 'center');
  }
  if (G.paused) {
    ctx.fillStyle = 'rgba(6,8,20,0.62)';
    ctx.fillRect(0, 0, viewW, viewH);
    text(ctx, 'PAUSED', viewW / 2, viewH / 2 - 24, 72, '#ffffff', 'center');
    text(ctx, 'P resume · R restart race · ESC track select', viewW / 2, viewH / 2 + 36, 24, '#c8d6e5', 'center', 700);
  }
}

// Minimap: circuit outline, every kart as a coloured dot, player ringed.
export function drawMinimap(ctx, G, x, y, w, h) {
  panel(ctx, x, y, w, h, 0.78);
  text(ctx, 'MAP', x + 12, y + 18, 16, '#c8d6e5');
  const b = G.track.bounds;
  const scale = Math.min((w - 24) / (b.maxX - b.minX), (h - 40) / (b.maxY - b.minY));
  const ox = x + w / 2 - ((b.minX + b.maxX) / 2) * scale;
  const oy = y + h / 2 + 12 - ((b.minY + b.maxY) / 2) * scale;
  ctx.save();
  ctx.beginPath();
  G.track.points.forEach((p, i) => {
    const px = ox + p.x * scale, py = oy + p.y * scale;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  });
  ctx.closePath();
  ctx.lineWidth = 9;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#2b3040';
  ctx.stroke();
  // Shortcut chord in yellow.
  const s = G.track.shortcut;
  ctx.beginPath();
  ctx.moveTo(ox + s.ax * scale, oy + s.ay * scale);
  ctx.lineTo(ox + s.bx * scale, oy + s.by * scale);
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ffe45e';
  ctx.stroke();
  for (const kart of G.karts) {
    if (kart.isPlayer) continue;
    ctx.fillStyle = kart.color;
    ctx.beginPath();
    ctx.arc(ox + kart.x * scale, oy + kart.y * scale, 3.4, 0, Math.PI * 2);
    ctx.fill();
  }
  const p = G.player;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffe45e';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(ox + p.x * scale, oy + p.y * scale, 6, 0, Math.PI * 2);
  ctx.fill(); ctx.stroke();
  ctx.restore();
}

// Speedometer arc + km/h, bottom-right.
export function drawSpeedometer(ctx, G, cx, cy) {
  const p = G.player;
  panel(ctx, cx - 92, cy - 78, 184, 150, 0.78);
  ctx.save();
  ctx.lineWidth = 13;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath(); ctx.arc(cx, cy + 6, 58, Math.PI * 0.85, Math.PI * 2.15); ctx.stroke();
  const frac = Math.min(1, p.speedKmh / 210);
  ctx.strokeStyle = p.trailBoost || p.boostTimer > 0 ? '#ffe45e' : '#37e0ff';
  ctx.beginPath();
  ctx.arc(cx, cy + 6, 58, Math.PI * 0.85, Math.PI * (0.85 + 1.3 * frac));
  ctx.stroke();
  ctx.restore();
  text(ctx, String(p.speedKmh), cx, cy - 2, 46, '#ffffff', 'center');
  text(ctx, 'km/h', cx, cy + 32, 18, '#c8d6e5', 'center', 700);
  if (p.boostTimer > 0) text(ctx, 'BOOST!', cx, cy + 56, 20, '#ffb03d', 'center');
  else if (p.offTrack) text(ctx, 'OFF TRACK', cx, cy + 56, 18, '#ff6b81', 'center');
}

// Track select: 12 seeded circuit cards with mini maps, cup standings, item legend.
export function drawTrackSelect(ctx, G, viewW, viewH) {
  const grad = ctx.createLinearGradient(0, 0, 0, viewH);
  grad.addColorStop(0, '#101736');
  grad.addColorStop(1, '#1d1440');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, viewW, viewH);
  drawBanner(ctx, viewW, true);
  text(ctx, 'CHOOSE YOUR CIRCUIT — every track is generated from its seed · CUP: points carry across races',
    viewW / 2, 118, 21, '#c8d6e5', 'center', 700);

  const cols = 4, cardW = 292, cardH = 148, gapX = 18, gapY = 14;
  const startX = (viewW - cols * cardW - (cols - 1) * gapX) / 2;
  const startY = 140;
  G.catalogTracks.forEach((track, i) => {
    const x = startX + (i % cols) * (cardW + gapX);
    const y = startY + Math.floor(i / cols) * (cardH + gapY);
    const selected = i === G.selectedTrack;
    ctx.save();
    ctx.fillStyle = selected ? 'rgba(55,224,255,0.22)' : 'rgba(255,255,255,0.07)';
    ctx.strokeStyle = selected ? '#ffe45e' : 'rgba(255,255,255,0.3)';
    ctx.lineWidth = selected ? 5 : 2;
    roundRect(ctx, x, y, cardW, cardH, 14);
    ctx.fill(); ctx.stroke();
    ctx.restore();
    // Mini circuit outline.
    const b = track.bounds;
    const scale = Math.min(150 / (b.maxX - b.minX), 96 / (b.maxY - b.minY));
    const ox = x + 86 - ((b.minX + b.maxX) / 2) * scale;
    const oy = y + 78 - ((b.minY + b.maxY) / 2) * scale;
    ctx.save();
    ctx.beginPath();
    track.points.forEach((p, j) => {
      const px = ox + p.x * scale, py = oy + p.y * scale;
      if (j === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.lineWidth = 7;
    ctx.strokeStyle = track.theme.accent;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
    text(ctx, `${i + 1}. ${track.name}`, x + 16, y + 24, 21, selected ? '#ffe45e' : '#ffffff');
    text(ctx, `seed ${track.seed}`, x + 172, y + 58, 18, '#c8d6e5', 'left', 700);
    text(ctx, `${track.turns} bends`, x + 172, y + 84, 18, '#c8d6e5', 'left', 700);
    text(ctx, `${(track.length / 1000).toFixed(1)} km · 3 laps`, x + 168, y + 110, 17, '#c8d6e5', 'left', 700);
    if (G.cupRaceIndex > 0 && G.cupTracksDone.includes(i)) {
      text(ctx, '✓ raced', x + 172, y + 134, 17, '#2ed573', 'left', 700);
    }
  });

  // Item legend + controls footer.
  const ly = startY + 3 * (cardH + gapY) + 6;
  text(ctx, '8 ITEMS:', 36, ly + 16, 20, '#ffe45e');
  ITEM_KEYS.forEach((key, i) => {
    const def = ITEM_DEFS[key];
    const x = 150 + i * 138;
    ctx.save();
    ctx.fillStyle = def.color;
    roundRect(ctx, x, ly, 34, 34, 8);
    ctx.fill();
    ctx.restore();
    text(ctx, def.icon, x + 17, ly + 18, 20, '#14161f', 'center');
    text(ctx, def.label, x + 42, ly + 18, 17, '#ffffff');
  });
  text(ctx, '←→↑↓ choose · ENTER race · drift (SHIFT) paints a boost trail anyone can ride — pave your escape or feed your chasers',
    viewW / 2, ly + 58, 20, '#ffffff', 'center', 700);
}

// Results: finish order, cup points, where you landed.
export function drawResults(ctx, G, viewW, viewH) {
  ctx.fillStyle = 'rgba(6,8,20,0.55)';
  ctx.fillRect(0, 0, viewW, viewH);
  drawBanner(ctx, viewW, false);
  const px = viewW / 2 - 380, py = 84, pw = 760, ph = 540;
  panel(ctx, px, py, pw, ph, 0.94);
  text(ctx, `🏁 ${G.track.name} — RESULTS`, viewW / 2, py + 42, 38, '#ffe45e', 'center');
  text(ctx, `You finished P${G.player.position} of 25 · +${G.lastCupPoints} cup points · cup total ${G.cupPoints[G.player.id]}`,
    viewW / 2, py + 82, 23, '#ffffff', 'center', 700);

  const rows = G.results.slice(0, 12);
  rows.forEach((row, i) => {
    const y = py + 122 + i * 33;
    const colX = i < 6 ? px + 36 : px + 400;
    const rowY = py + 122 + (i % 6) * 33;
    if (row.kart.isPlayer) {
      ctx.fillStyle = 'rgba(255,228,94,0.22)';
      roundRect(ctx, colX - 8, rowY - 15, 340, 30, 8);
      ctx.fill();
    }
    ctx.fillStyle = row.kart.color;
    ctx.beginPath(); ctx.arc(colX + 12, rowY, 9, 0, Math.PI * 2); ctx.fill();
    text(ctx, `P${row.position}`, colX + 30, rowY, 21, '#ffe45e');
    text(ctx, row.kart.isPlayer ? 'YOU' : row.kart.name, colX + 86, rowY, 21, '#ffffff');
    text(ctx, row.time ? formatTime(row.time) : 'DNF', colX + 196, rowY, 19, '#c8d6e5', 'left', 700);
    text(ctx, `+${row.points}`, colX + 300, rowY, 19, '#7dffce');
    void y;
  });
  if (!rows.some((r) => r.kart.isPlayer)) {
    text(ctx, `… P${G.player.position} YOU  +${G.lastCupPoints}`, px + 36, py + 336, 22, '#ffe45e');
  }

  // Cup standings top 5.
  text(ctx, 'CUP STANDINGS', px + 36, py + 372, 24, '#37e0ff');
  G.cupStandings.slice(0, 5).forEach((entry, i) => {
    const x = px + 36 + i * 146;
    ctx.fillStyle = entry.kart.color;
    ctx.beginPath(); ctx.arc(x + 10, py + 408, 9, 0, Math.PI * 2); ctx.fill();
    text(ctx, entry.kart.isPlayer ? 'YOU' : entry.kart.name, x + 26, py + 408, 19, '#ffffff');
    text(ctx, `${entry.points} pts`, x + 26, py + 432, 18, '#c8d6e5', 'left', 700);
  });
  text(ctx, 'ENTER next cup race · ESC track select · R race again', viewW / 2, py + ph - 34, 22, '#ffffff', 'center', 700);
}

// Floating callout label for staged item-chaos moments.
export function drawCallout(ctx, x, y, label, color) {
  ctx.save();
  ctx.font = '900 22px system-ui, sans-serif';
  const w = ctx.measureText(label).width + 26;
  ctx.fillStyle = 'rgba(10,14,30,0.88)';
  ctx.strokeStyle = color || '#ffe45e';
  ctx.lineWidth = 2.5;
  roundRect(ctx, x - w / 2, y - 19, w, 38, 10);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y + 1);
  ctx.restore();
}

export function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

function wrapText(ctx, str, x, y, maxWidth, size, color) {
  ctx.save();
  ctx.font = `700 ${size}px system-ui, sans-serif`;
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const words = str.split(' ');
  let line = '', lineY = y, linesDrawn = 0;
  for (const word of words) {
    const test = line ? line + ' ' + word : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      if (linesDrawn >= 1) break;      // two lines max inside the panel
      ctx.fillText(line, x, lineY);
      linesDrawn++;
      line = word;
      lineY += size + 4;
    } else line = test;
  }
  if (line) ctx.fillText(line, x, lineY);
  ctx.restore();
}
