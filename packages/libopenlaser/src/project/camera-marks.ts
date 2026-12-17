/**
 * Camera alignment marks: four numbered crosses near the corners of the bed. Burned once on a
 * scrap sheet, they give the camera four points whose bed position is known, which is enough to
 * undo the camera's perspective.
 */
import { apply } from '../geometry/mat2d';
import { ellipsePath } from './shapes';
import { defaultLayer } from './layer-defaults';
import { makeId, type MakeId } from './ids';
import { strokeLabelPaths, strokeLabelWidth } from './stroke-label';
import type { Layer, Mat2D, PathData, Vec2, VectorObject } from './types';

export const CAMERA_MARKS_LAYER = 'Camera marks';

export interface CameraMarksOptions {
  /** Distance of each cross from the bed's edges, as a fraction of the bed's size. */
  inset: number;
  /** mm, length of each arm of a cross. */
  size: number;
  /** mm, width of the cross's bars, burned as parallel lines so a camera can see them. */
  thickness: number;
  /**
   * Marks along each side: 2 for the four corners only, more for a grid that also measures the
   * lens's distortion (5 gives 25 marks).
   */
  grid: number;
  /** Percent. */
  power: number;
  /** mm/min. */
  speed: number;
}

export const DEFAULT_CAMERA_MARKS: Readonly<CameraMarksOptions> = Object.freeze({
  inset: 0.12,
  size: 24,
  thickness: 1.2,
  grid: 2,
  power: 20,
  speed: 1000,
});

export interface CameraMarks {
  layer: Layer;
  object: VectorObject;
  /** Bed positions of the crosses in mm: 1–4 clockwise from the top-left as drawn, then any grid marks. */
  points: Vec2[];
}

/**
 * Object-space centres (Y-up, (0,0)–(width,height)), clockwise from the top-left as drawn:
 * 1 top-left, 2 top-right, 3 bottom-right, 4 bottom-left.
 */
export function cameraMarkCentres(width: number, height: number, inset: number, grid = 2): Vec2[] {
  const dx = width * inset;
  const dy = height * inset;
  const corners = [
    { x: dx, y: height - dy },
    { x: width - dx, y: height - dy },
    { x: width - dx, y: dy },
    { x: dx, y: dy },
  ];
  const n = Math.max(2, Math.round(grid));
  const inner: Vec2[] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      if ((i === 0 || i === n - 1) && (j === 0 || j === n - 1)) continue;
      inner.push({
        x: dx + (i * (width - 2 * dx)) / (n - 1),
        y: height - dy - (j * (height - 2 * dy)) / (n - 1),
      });
    }
  }
  // Corners first, so marks 1–4 are always the numbered ones; then the grid row by row from the top.
  return [...corners, ...inner];
}

/** Spacing of the parallel lines that make up a bold bar, mm. */
const BAR_PITCH = 0.12;

function line(a: Vec2, b: Vec2): PathData {
  return { closed: false, start: a, segments: [{ type: 'L', to: b }] };
}

/**
 * A bold cross with a ring around its centre. The first two paths are the centre lines (found
 * again by `cameraMarkPointsOf`); the rest thicken the bars and draw the ring.
 */
function cross(c: Vec2, size: number, thickness: number): PathData[] {
  const h = size / 2;
  const paths = [
    line({ x: c.x - h, y: c.y }, { x: c.x + h, y: c.y }),
    line({ x: c.x, y: c.y - h }, { x: c.x, y: c.y + h }),
  ];
  const steps = Math.max(0, Math.floor(thickness / 2 / BAR_PITCH));
  for (let k = 1; k <= steps; k++) {
    for (const o of [k * BAR_PITCH, -k * BAR_PITCH]) {
      paths.push(line({ x: c.x - h, y: c.y + o }, { x: c.x + h, y: c.y + o }));
      paths.push(line({ x: c.x + o, y: c.y + h }, { x: c.x + o, y: c.y - h }));
    }
  }
  const r = size * 0.32;
  for (const rr of [r, r + BAR_PITCH, r + 2 * BAR_PITCH]) {
    const ring = ellipsePath(2 * rr, 2 * rr);
    const shift = (p: Vec2) => ({ x: p.x + c.x - rr, y: p.y + c.y - rr });
    paths.push({
      closed: true,
      start: shift(ring.start),
      segments: ring.segments.map((seg) =>
        seg.type === 'C'
          ? { type: 'C', c1: shift(seg.c1), c2: shift(seg.c2), to: shift(seg.to) }
          : { type: 'L', to: shift(seg.to) },
      ),
    });
  }
  return paths;
}

/**
 * Builds the marks over a `width` × `height` bed. `place` maps object space onto the bed (pass the
 * upright transform so the numbers read the right way on screen); the returned points are in bed
 * space.
 */
export function cameraMarks(
  width: number,
  height: number,
  options: Partial<CameraMarksOptions> = {},
  config: { place?: Mat2D; id?: MakeId } = {},
): CameraMarks {
  const o = { ...DEFAULT_CAMERA_MARKS, ...options };
  const place = config.place ?? [1, 0, 0, 1, 0, 0];
  const id = config.id ?? makeId;
  const centres = cameraMarkCentres(width, height, Math.min(Math.max(o.inset, 0.02), 0.45), o.grid);
  const label = o.size / 2.5;
  const paths = centres.flatMap((c, k) => {
    // Only the corners carry numbers; the grid's other marks are found automatically.
    if (k >= 4) return cross(c, o.size, o.thickness);
    const text = String(k + 1);
    // Numbers sit above the cross, outside the ring, on the side towards the middle of the bed.
    const inward = c.x < width / 2;
    const gap = o.size * 0.4;
    const x = inward ? c.x + gap : c.x - gap - strokeLabelWidth(text, label);
    const at = { x, y: c.y + gap };
    // Drawn three times, a hair apart, so the numbers read as bold.
    const number = [0, BAR_PITCH, 2 * BAR_PITCH].flatMap((d) =>
      strokeLabelPaths(text, label, { x: at.x + d, y: at.y }),
    );
    return [...cross(c, o.size, o.thickness), ...number];
  });
  const layer = defaultLayer({
    id: id(),
    mode: 'line',
    name: CAMERA_MARKS_LAYER,
    power: o.power,
    speed: o.speed,
  });
  const object: VectorObject = {
    id: id(),
    kind: 'vector',
    layerId: layer.id,
    name: CAMERA_MARKS_LAYER,
    locked: false,
    visible: true,
    transform: place,
    paths,
  };
  return { layer, object, points: centres.map((c) => apply(place, c)) };
}

/**
 * Bed positions of the crosses in a marks object (four, or a whole grid), wherever it was moved or
 * scaled to, in mark order. Null when the object holds fewer than four.
 */
export function cameraMarkPointsOf(object: Pick<VectorObject, 'paths' | 'transform'>): Vec2[] | null {
  const ends = (p: PathData): [Vec2, Vec2] | null =>
    !p.closed && p.segments.length === 1 && p.segments[0].type === 'L' ? [p.start, p.segments[0].to] : null;
  const centres: Vec2[] = [];
  for (let k = 0; k + 1 < object.paths.length; k++) {
    const h = ends(object.paths[k]);
    const v = ends(object.paths[k + 1]);
    if (!h || !v || h[0].y !== h[1].y || v[0].x !== v[1].x) continue;
    const c = { x: (h[0].x + h[1].x) / 2, y: h[0].y };
    if (Math.abs(c.x - v[0].x) > 1e-9 || Math.abs(c.y - (v[0].y + v[1].y) / 2) > 1e-9) continue;
    centres.push(c);
    k++;
  }
  return centres.length >= 4 ? centres.map((c) => apply(object.transform, c)) : null;
}
