/**
 * Finds the exact centre of a burned mark near a predicted spot in a camera still. A mark (cross and
 * ring) is symmetric, so the centroid of its pixels is its centre. Burns can be darker or lighter
 * than the sheet; the side further from the window's typical tone is taken as the mark.
 */
import type { Vec2 } from 'libopenlaser/geometry';

export interface GrayImage {
  width: number;
  height: number;
  /** One value 0–255 per pixel, row by row. */
  data: Uint8Array | Uint8ClampedArray;
}

/** Luma of an RGBA image. */
export function toGray(rgba: Uint8ClampedArray, width: number, height: number): GrayImage {
  const data = new Uint8ClampedArray(width * height);
  for (let i = 0; i < width * height; i++) {
    const k = i * 4;
    data[i] = 0.299 * rgba[k] + 0.587 * rgba[k + 1] + 0.114 * rgba[k + 2];
  }
  return { width, height, data };
}

/**
 * The mark's centre in pixels, searching `radius` px around `guess`; null when the window holds no
 * clear mark (too little contrast).
 */
export function refineMark(img: GrayImage, guess: Vec2, radius: number): Vec2 | null {
  let at = guess;
  for (let pass = 0; pass < 3; pass++) {
    const next = centroid(img, at, radius);
    if (!next) return pass === 0 ? null : at;
    const moved = Math.hypot(next.x - at.x, next.y - at.y);
    at = next;
    if (moved < 0.25) break;
  }
  return Math.hypot(at.x - guess.x, at.y - guess.y) <= radius ? at : null;
}

function centroid(img: GrayImage, c: Vec2, radius: number): Vec2 | null {
  const x0 = Math.max(0, Math.floor(c.x - radius));
  const x1 = Math.min(img.width - 1, Math.ceil(c.x + radius));
  const y0 = Math.max(0, Math.floor(c.y - radius));
  const y1 = Math.min(img.height - 1, Math.ceil(c.y + radius));
  if (x1 <= x0 || y1 <= y0) return null;
  const values: number[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) values.push(img.data[y * img.width + x]);
  values.sort((a, b) => a - b);
  const median = values[values.length >> 1];
  const lo = values[Math.floor(values.length * 0.02)];
  const hi = values[Math.floor(values.length * 0.98)];
  const dark = median - lo >= hi - median;
  const contrast = dark ? median - lo : hi - median;
  if (contrast < 25) return null;
  const cut = contrast / 2;
  let sx = 0;
  let sy = 0;
  let sw = 0;
  const r2 = radius * radius;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if ((x - c.x) ** 2 + (y - c.y) ** 2 > r2) continue;
      const v = img.data[y * img.width + x];
      const w = (dark ? median - v : v - median) - cut;
      if (w <= 0) continue;
      sx += w * (x + 0.5);
      sy += w * (y + 0.5);
      sw += w;
    }
  }
  return sw > 0 ? { x: sx / sw, y: sy / sw } : null;
}
