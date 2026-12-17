/** Convex hulls and the smallest rotated rectangle around a point set. */
import type { Vec2 } from './types';

/** Convex hull, counter-clockwise, without collinear points (Andrew's monotone chain). */
export function convexHull(points: readonly Vec2[]): Vec2[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: Vec2, a: Vec2, b: Vec2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Vec2[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Vec2[] = [];
  for (let k = p.length - 1; k >= 0; k--) {
    const q = p[k];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

export interface RotatedRect {
  center: Vec2;
  /** Along `angle`. */
  width: number;
  /** Across `angle`. */
  height: number;
  /** Degrees, counter-clockwise from +x, in (−90, 90]. */
  angle: number;
}

/** The smallest-area rectangle holding every point; one of its sides lies on a hull edge. */
export function minAreaRect(points: readonly Vec2[]): RotatedRect | null {
  const hull = convexHull(points);
  if (hull.length === 0) return null;
  if (hull.length < 3) {
    const [a, b = a] = hull;
    const angle = normalizeAngle((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI);
    return {
      center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      width: Math.hypot(b.x - a.x, b.y - a.y),
      height: 0,
      angle,
    };
  }
  let best: RotatedRect | null = null;
  let bestArea = Infinity;
  for (let k = 0; k < hull.length; k++) {
    const a = hull[k];
    const b = hull[(k + 1) % hull.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len === 0) continue;
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const p of hull) {
      const u = p.x * ux + p.y * uy;
      const v = -p.x * uy + p.y * ux;
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (area < bestArea - 1e-9) {
      bestArea = area;
      const cu = (minU + maxU) / 2;
      const cv = (minV + maxV) / 2;
      best = {
        center: { x: cu * ux - cv * uy, y: cu * uy + cv * ux },
        width: maxU - minU,
        height: maxV - minV,
        angle: (Math.atan2(uy, ux) * 180) / Math.PI,
      };
    }
  }
  if (!best) return null;
  // Same rectangle, described with its angle in (−90, 90].
  let { width, height, angle } = best;
  angle = normalizeAngle(angle);
  if (angle > 45 || angle <= -45) {
    angle = normalizeAngle(angle - 90);
    [width, height] = [height, width];
  }
  return { center: best.center, width, height, angle };
}

/** Degrees folded into (−90, 90]; a rectangle looks the same turned by 180°. */
function normalizeAngle(degrees: number): number {
  let a = degrees % 180;
  if (a <= -90) a += 180;
  if (a > 90) a -= 180;
  return a;
}
