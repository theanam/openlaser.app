/**
 * Finds a lens grid's other marks once its four numbered corners are placed: the corners fix the
 * perspective, which predicts every other cross closely enough for refineMark to lock on to it.
 */
import { fitLens, lensToFrame, type Vec2 } from 'libopenlaser/geometry';
import { refineMark, type GrayImage } from './camera-refine';

export interface GridMarks {
  /** Frame positions (0–1) of the marks after the corners, in mark order. */
  points: Vec2[];
  /** Whether each one was found in the image; the rest are only predicted. */
  found: boolean[];
}

/**
 * `corners` are the four placed corners (0–1), `bed` all marks' bed positions (corners first),
 * `reachMm` how far from its prediction a mark may be found.
 */
export function findGridMarks(
  img: GrayImage,
  corners: readonly Vec2[],
  bed: readonly Vec2[],
  reachMm: number,
): GridMarks | null {
  const aspect = img.width / img.height;
  const fit = fitLens(bed.slice(0, 4), corners.slice(0, 4), aspect);
  if (!fit) return null;
  const toPx = (b: Vec2): Vec2 => {
    const f = lensToFrame(fit.model, aspect, b);
    return { x: f.x * img.width, y: f.y * img.height };
  };
  const points: Vec2[] = [];
  const found: boolean[] = [];
  for (const b of bed.slice(4)) {
    const guess = toPx(b);
    const edge = toPx({ x: b.x + reachMm, y: b.y });
    const radius = Math.max(4, Math.hypot(edge.x - guess.x, edge.y - guess.y));
    const hit = refineMark(img, guess, radius);
    const p = hit ?? guess;
    points.push({ x: p.x / img.width, y: p.y / img.height });
    found.push(hit !== null);
  }
  return { points, found };
}
