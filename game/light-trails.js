// light-trails.js — the signature mechanic: drifting lays a glowing light trail
// that works as a boost strip for ANY kart riding it, friend or chaser. Trails
// fade after ~8 seconds. One job: store trail points, answer "am I riding one?",
// and draw the glow. A spatial grid keeps the ride check cheap for 25 karts.

const CELL = 72;
export const TRAIL_LIFE = 8;        // seconds before a trail point fades out
const RIDE_RADIUS = 30;             // how close counts as riding the strip

export class LightTrailField {
  constructor() {
    this.points = [];               // {x, y, angle, color, owner, age}
    this.grid = new Map();          // cell key -> point indices
  }

  clear() {
    this.points.length = 0;
    this.grid.clear();
  }

  // Lay one trail point behind a drifting kart.
  lay(x, y, angle, color, ownerId) {
    if (this.points.length > 4200) this.points.splice(0, 600);
    this.points.push({ x, y, angle, color, owner: ownerId, age: 0 });
  }

  // Age every point, drop the faded ones, rebuild the lookup grid.
  update(dt) {
    let write = 0;
    for (let i = 0; i < this.points.length; i++) {
      const p = this.points[i];
      p.age += dt;
      if (p.age < TRAIL_LIFE) this.points[write++] = p;
    }
    this.points.length = write;
    this.grid.clear();
    for (let i = 0; i < this.points.length; i++) {
      const p = this.points[i];
      const key = Math.floor(p.x / CELL) + ',' + Math.floor(p.y / CELL);
      let bucket = this.grid.get(key);
      if (!bucket) { bucket = []; this.grid.set(key, bucket); }
      bucket.push(i);
    }
  }

  // Is a kart at (x,y) riding a live trail? Your own fresh paint does not count
  // for the first half second (you are still laying it); rivals' paint always does.
  // Returns the trail colour being ridden, or null.
  ridingColorAt(x, y, kartId) {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    for (let gx = cx - 1; gx <= cx + 1; gx++) {
      for (let gy = cy - 1; gy <= cy + 1; gy++) {
        const bucket = this.grid.get(gx + ',' + gy);
        if (!bucket) continue;
        for (const i of bucket) {
          const p = this.points[i];
          if (p.owner === kartId && p.age < 0.5) continue;
          const dx = p.x - x, dy = p.y - y;
          if (dx * dx + dy * dy < RIDE_RADIUS * RIDE_RADIUS) return p.color;
        }
      }
    }
    return null;
  }

  // Nearest trail point within `range`, for AI karts hunting a free boost.
  nearestTrailPoint(x, y, range) {
    let best = null, bestD = range * range;
    for (const p of this.points) {
      if (p.age > TRAIL_LIFE - 1) continue;
      const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
      if (d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  // Trail-eraser item: wipe every rival's paint, keep your own.
  eraseRivalTrails(ownerId) {
    this.points = this.points.filter((p) => p.owner === ownerId);
  }

  // Draw as layered strokes: wide soft halo, coloured body, white-hot core.
  // Older paint thins and dims so the fade reads at a glance.
  draw(ctx, camera) {
    if (this.points.length === 0) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const pass of [
      { width: 23, alpha: 0.13, core: false },
      { width: 13, alpha: 0.48, core: false },
      { width: 4.5, alpha: 0.92, core: true },
    ]) {
      let lastColor = null;
      ctx.beginPath();
      for (let i = 0; i < this.points.length; i++) {
        const p = this.points[i];
        if (!camera.sees(p.x, p.y, 90)) continue;
        const fade = 1 - p.age / TRAIL_LIFE;
        const color = pass.core ? '#ffffff' : p.color;
        if (color !== lastColor) {
          ctx.stroke();
          ctx.beginPath();
          ctx.strokeStyle = color;
          lastColor = color;
        }
        ctx.globalAlpha = pass.alpha * (0.25 + 0.75 * fade);
        ctx.lineWidth = pass.width * (0.45 + 0.55 * fade);
        const hx = Math.cos(p.angle) * 13, hy = Math.sin(p.angle) * 13;
        ctx.moveTo(p.x - hx, p.y - hy);
        ctx.lineTo(p.x + hx, p.y + hy);
      }
      ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}
