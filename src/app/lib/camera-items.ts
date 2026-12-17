/**
 * Finds items on the bed by comparing the straightened camera image with a photo of the empty bed.
 * Both images are bed-space rasters (row 0 is bed y = 0) at `pxPerMm`. Whatever changed enough is
 * an item; each connected patch becomes the smallest turned rectangle around it, in bed mm.
 */
import { minAreaRect, type RotatedRect } from 'libopenlaser/geometry';
import type { Vec2 } from 'libopenlaser/geometry';

export interface BedRaster {
  width: number;
  height: number;
  pxPerMm: number;
  /** RGBA, as from getImageData. */
  data: Uint8ClampedArray;
}

export interface FindOptions {
  /** 0–255: how different from the empty bed a pixel must be. */
  threshold: number;
  /** mm², smaller patches are ignored (dust, burn marks, glare). */
  minArea: number;
}

export const DEFAULT_FIND: Readonly<FindOptions> = Object.freeze({ threshold: 40, minArea: 100 });

/** Items as turned rectangles in bed mm, largest first. */
export function findItems(
  current: BedRaster,
  empty: BedRaster,
  options: FindOptions = DEFAULT_FIND,
): RotatedRect[] {
  const { width, height, pxPerMm } = current;
  if (empty.width !== width || empty.height !== height) return [];
  const mask = changedMask(current.data, empty.data, width, height, options.threshold);
  // Closing fills small gaps in an item; opening drops specks.
  const r = Math.max(1, Math.round(pxPerMm));
  const cleaned = erode(
    dilate(dilate(erode(mask, width, height, r), width, height, r), width, height, r),
    width,
    height,
    r,
  );
  const minPixels = options.minArea * pxPerMm * pxPerMm;
  return components(cleaned, width, height)
    .filter((c) => c.area >= minPixels)
    .map((c) => minAreaRect(c.edge.map((p) => ({ x: p.x / pxPerMm, y: p.y / pxPerMm }))))
    .filter((rect): rect is RotatedRect => rect !== null)
    .sort((a, b) => b.width * b.height - a.width * a.height);
}

/** 1 where the colour moved more than `threshold` on any channel. */
function changedMask(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  w: number,
  h: number,
  threshold: number,
): Uint8Array {
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const k = i * 4;
    // A pixel outside the camera's view is transparent in both: no change.
    if (a[k + 3] === 0 || b[k + 3] === 0) continue;
    const d = Math.max(Math.abs(a[k] - b[k]), Math.abs(a[k + 1] - b[k + 1]), Math.abs(a[k + 2] - b[k + 2]));
    mask[i] = d > threshold ? 1 : 0;
  }
  return mask;
}

/** Square structuring element of radius r, done as a row pass then a column pass. */
function morph(mask: Uint8Array, w: number, h: number, r: number, grow: boolean): Uint8Array {
  const pass = (src: Uint8Array, along: 'x' | 'y') => {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let v = grow ? 0 : 1;
        for (let d = -r; d <= r; d++) {
          const xx = along === 'x' ? x + d : x;
          const yy = along === 'y' ? y + d : y;
          const inside = xx >= 0 && yy >= 0 && xx < w && yy < h;
          const s = inside ? src[yy * w + xx] : 0;
          if (grow && s) {
            v = 1;
            break;
          }
          if (!grow && !s) {
            v = 0;
            break;
          }
        }
        out[y * w + x] = v;
      }
    }
    return out;
  };
  return pass(pass(mask, 'x'), 'y');
}

const dilate = (m: Uint8Array, w: number, h: number, r: number) => morph(m, w, h, r, true);
const erode = (m: Uint8Array, w: number, h: number, r: number) => morph(m, w, h, r, false);

/** 4-connected patches: pixel count and edge pixels (enough for the hull). */
function components(mask: Uint8Array, w: number, h: number): { area: number; edge: Vec2[] }[] {
  const seen = new Uint8Array(w * h);
  const out: { area: number; edge: Vec2[] }[] = [];
  const stack: number[] = [];
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || seen[start]) continue;
    let area = 0;
    const edge: Vec2[] = [];
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w;
      const y = (i - x) / w;
      area++;
      const neighbours: [number, number][] = [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ];
      let border = false;
      for (const [nx, ny] of neighbours) {
        if (!on(nx, ny)) {
          border = true;
          continue;
        }
        const j = ny * w + nx;
        if (!seen[j]) {
          seen[j] = 1;
          stack.push(j);
        }
      }
      // Pixel corners, so a one-pixel-wide edge still has size.
      if (border) edge.push({ x, y }, { x: x + 1, y }, { x, y: y + 1 }, { x: x + 1, y: y + 1 });
    }
    out.push({ area, edge });
  }
  return out;
}
