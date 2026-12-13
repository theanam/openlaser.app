/**
 * A camera looking at a flat bed: a perspective map from the bed to the image, followed by the
 * lens's radial (barrel or pincushion) distortion about the frame's centre.
 *
 * Frame coordinates are 0–1 across and down the frame. Lens coordinates are centred on the frame
 * and scaled so the longer side runs from −1 to 1: x = (u − ½)·2·sx, y = (v − ½)·2·sy.
 * The distortion is x_d = x_u·(1 + k1·r² + k2·r⁴), r² = x_u² + y_u².
 */
import { applyHomography, homographyFromPoints, multiplyHomography, type Homography } from './homography';
import { leastSquares, solveLinear } from './linalg';
import type { Vec2 } from './types';

export interface LensModel {
  /** Bed mm → undistorted lens coordinates. */
  h: Homography;
  k1: number;
  k2: number;
}

/** Lens-coordinate scale for a frame of this width ÷ height. */
export function lensScale(aspect: number): { sx: number; sy: number } {
  const m = Math.max(aspect, 1);
  return { sx: aspect / m, sy: 1 / m };
}

function toLens(p: Vec2, s: { sx: number; sy: number }): Vec2 {
  return { x: (p.x - 0.5) * 2 * s.sx, y: (p.y - 0.5) * 2 * s.sy };
}

function distort(p: Vec2, k1: number, k2: number): Vec2 {
  const r2 = p.x * p.x + p.y * p.y;
  const f = 1 + k1 * r2 + k2 * r2 * r2;
  return { x: p.x * f, y: p.y * f };
}

/** Where a bed point (mm) shows in the frame (0–1). */
export function lensToFrame(model: LensModel, aspect: number, bed: Vec2): Vec2 {
  const s = lensScale(aspect);
  const d = distort(applyHomography(model.h, bed), model.k1, model.k2);
  return { x: d.x / (2 * s.sx) + 0.5, y: d.y / (2 * s.sy) + 0.5 };
}

/** The model with no lens distortion for a plain bed → frame homography. */
export function lensFromHomography(bedToFrame: Homography, aspect: number): LensModel {
  const { sx, sy } = lensScale(aspect);
  const frameToLens: Homography = [2 * sx, 0, -sx, 0, 2 * sy, -sy, 0, 0, 1];
  return { h: multiplyHomography(frameToLens, bedToFrame), k1: 0, k2: 0 };
}

export interface LensFit {
  model: LensModel;
  /** Root-mean-square distance between where the points were picked and where the model puts them, in mm on the bed. */
  rmsMm: number;
}

/**
 * Fits the model to matching bed (mm) and frame (0–1) points. Four points fix the perspective only;
 * eight or more also fit the radial distortion (Levenberg–Marquardt from a distortion-free start).
 */
export function fitLens(bed: readonly Vec2[], frame: readonly Vec2[], aspect: number): LensFit | null {
  const n = bed.length;
  if (n < 4 || frame.length !== n) return null;
  const s = lensScale(aspect);
  const lens = frame.map((p) => toLens(p, s));
  // Work on bed points scaled to about ±1, for a well-conditioned fit.
  const norm = normalizer(bed);
  const nb = bed.map((p) => applyHomography(norm, p));

  let h = n === 4 ? homographyFromPoints(nb, lens) : leastSquaresHomography(nb, lens);
  if (!h) return null;
  let k1 = 0;
  let k2 = 0;
  if (n >= 8) {
    const fitted = levenbergMarquardt([...h.slice(0, 8), 0, 0], (p) => residuals(p, nb, lens));
    if (fitted) {
      h = [...fitted.slice(0, 8), 1] as Homography;
      [k1, k2] = [fitted[8], fitted[9]];
    }
  }
  const model: LensModel = { h: multiplyHomography(h, norm), k1, k2 };
  if (!model.h.every(Number.isFinite)) return null;
  return { model, rmsMm: rmsOnBed(model, aspect, bed, frame) };
}

/** Similarity taking the points' bounding box centre to 0 and its half-size to 1. */
function normalizer(points: readonly Vec2[]): Homography {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const half = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1e-9) / 2;
  return [1 / half, 0, -cx / half, 0, 1 / half, -cy / half, 0, 0, 1];
}

/** Homography with h8 = 1 minimising the algebraic error over all pairs. */
function leastSquaresHomography(from: readonly Vec2[], to: readonly Vec2[]): Homography | null {
  const a: number[][] = [];
  const b: number[] = [];
  from.forEach(({ x, y }, k) => {
    const { x: u, y: v } = to[k];
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  });
  const h = leastSquares(a, b);
  return h ? ([...h, 1] as Homography) : null;
}

function residuals(p: readonly number[], bed: readonly Vec2[], lens: readonly Vec2[]): number[] {
  const h = [...p.slice(0, 8), 1] as Homography;
  const out: number[] = [];
  bed.forEach((b, k) => {
    const d = distort(applyHomography(h, b), p[8], p[9]);
    out.push(d.x - lens[k].x, d.y - lens[k].y);
  });
  return out;
}

/** Minimises the sum of squared residuals, with a numerical Jacobian. Null if it never improves on NaN. */
function levenbergMarquardt(start: number[], f: (p: readonly number[]) => number[]): number[] | null {
  let p = [...start];
  let r = f(p);
  let cost = sumSquares(r);
  if (!Number.isFinite(cost)) return null;
  let lambda = 1e-3;
  for (let iter = 0; iter < 100; iter++) {
    const jacobian = p.map((v, j) => {
      const step = 1e-7 * Math.max(1, Math.abs(v));
      const q = [...p];
      q[j] = v + step;
      return f(q).map((ri, i) => (ri - r[i]) / step);
    });
    const n = p.length;
    const jtj = Array.from({ length: n }, (_, a) =>
      Array.from({ length: n }, (_, b) => jacobian[a].reduce((sum, ja, i) => sum + ja * jacobian[b][i], 0)),
    );
    const jtr = jacobian.map((ja) => ja.reduce((sum, v, i) => sum + v * r[i], 0));
    let improved = false;
    while (lambda < 1e10) {
      const rows = jtj.map((row, a) => [
        ...row.map((v, b) => v + (a === b ? lambda * (v || 1) : 0)),
        -jtr[a],
      ]);
      const delta = solveLinear(rows);
      if (!delta) {
        lambda *= 10;
        continue;
      }
      const q = p.map((v, j) => v + delta[j]);
      const rq = f(q);
      const cq = sumSquares(rq);
      if (Number.isFinite(cq) && cq < cost) {
        const done = cost - cq < 1e-15 * Math.max(1, cost);
        p = q;
        r = rq;
        cost = cq;
        lambda = Math.max(lambda / 10, 1e-12);
        improved = !done;
        break;
      }
      lambda *= 10;
    }
    if (!improved) break;
  }
  return p;
}

function sumSquares(v: readonly number[]): number {
  return v.reduce((s, x) => s + x * x, 0);
}

/** Error in mm: frame error scaled by the bed size over the frame size the points span. */
function rmsOnBed(model: LensModel, aspect: number, bed: readonly Vec2[], frame: readonly Vec2[]): number {
  const span = (pts: readonly Vec2[], sx: number) => {
    const xs = pts.map((p) => p.x * sx);
    const ys = pts.map((p) => p.y);
    return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  };
  const mmPerFrame = span(bed, 1) / Math.max(span(frame, aspect), 1e-9);
  let sum = 0;
  bed.forEach((b, k) => {
    const f = lensToFrame(model, aspect, b);
    sum += ((f.x - frame[k].x) * aspect) ** 2 + (f.y - frame[k].y) ** 2;
  });
  return Math.sqrt(sum / bed.length) * mmPerFrame;
}
