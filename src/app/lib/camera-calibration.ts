/**
 * Camera alignment: points in the camera image matched to known bed positions. Four give the
 * perspective; a grid of eight or more also measures the lens's distortion. Image points are stored
 * as fractions of the frame (0–1), so a change of resolution keeps the alignment.
 */
import { fitLens, type LensFit, type LensModel, type Vec2 } from 'libopenlaser/geometry';

export interface CameraCalibration {
  /** Crosses in the camera image, 0–1 across and down the frame, in mark order (corners 1–4 first). */
  image: Vec2[];
  /** The same crosses on the bed, mm. */
  bed: Vec2[];
  /** Width over height of the frame the points were picked on. */
  aspect: number;
}

/** Where the drag points start before a first alignment: near the frame's corners, clockwise. */
export const DEFAULT_IMAGE_POINTS: readonly Vec2[] = Object.freeze([
  { x: 0.2, y: 0.2 },
  { x: 0.8, y: 0.2 },
  { x: 0.8, y: 0.8 },
  { x: 0.2, y: 0.8 },
]);

const fits = new WeakMap<CameraCalibration, LensFit | null>();

/** The fitted camera model and its error; fitted once per calibration object. */
export function cameraFit(c: CameraCalibration): LensFit | null {
  if (!fits.has(c)) fits.set(c, fitLens(c.bed, c.image, c.aspect));
  return fits.get(c) ?? null;
}

/** Bed mm → frame, through perspective and (with a grid) lens distortion. Null when degenerate. */
export function cameraModel(c: CameraCalibration): LensModel | null {
  return cameraFit(c)?.model ?? null;
}

/**
 * True when the first four image points (the numbered corners) make a convex quad in order (either winding).
 * A crossed or folded quad means two points were swapped.
 */
export function isConvexQuad(points: readonly Vec2[]): boolean {
  if (points.length < 4) return false;
  let sign = 0;
  for (let k = 0; k < 4; k++) {
    const a = points[k];
    const b = points[(k + 1) % 4];
    const c = points[(k + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-9) return false;
    const s = Math.sign(cross);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

function isPoint(v: unknown): v is Vec2 {
  return (
    typeof v === 'object' && v !== null && Number.isFinite((v as Vec2).x) && Number.isFinite((v as Vec2).y)
  );
}

/** Reads a stored calibration, or null when it is missing or malformed. */
export function parseCalibration(v: unknown): CameraCalibration | null {
  if (typeof v !== 'object' || v === null) return null;
  const { image, bed, aspect } = v as Partial<CameraCalibration>;
  if (!Array.isArray(image) || !Array.isArray(bed) || image.length < 4 || bed.length !== image.length)
    return null;
  if (!image.every(isPoint) || !bed.every(isPoint)) return null;
  if (typeof aspect !== 'number' || !(aspect > 0)) return null;
  const c = { image: image.map(({ x, y }) => ({ x, y })), bed: bed.map(({ x, y }) => ({ x, y })), aspect };
  return cameraModel(c) ? c : null;
}

/** True when a frame of this shape can use the calibration (same aspect, within 1 %). */
export function fitsFrame(c: CameraCalibration, width: number, height: number): boolean {
  return height > 0 && Math.abs(width / height / c.aspect - 1) < 0.01;
}
