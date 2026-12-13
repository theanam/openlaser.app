import { describe, expect, it } from 'vitest';
import { lensFromHomography, lensToFrame, homographyFromPoints, type Vec2 } from 'libopenlaser/geometry';
import { findGridMarks } from '$app/lib/camera-grid';

const W = 640;
const H = 360;
const aspect = W / H;

/** Bed 400 × 400 mm, marks every 80 mm from 40 to 360. */
const bed: Vec2[] = [
  { x: 40, y: 360 },
  { x: 360, y: 360 },
  { x: 360, y: 40 },
  { x: 40, y: 40 },
];
for (let r = 0; r < 5; r++)
  for (let c = 0; c < 5; c++) {
    const p = { x: 40 + c * 80, y: 360 - r * 80 };
    if (!bed.some((b) => b.x === p.x && b.y === p.y)) bed.push(p);
  }

const straight = lensFromHomography(
  homographyFromPoints(
    [
      { x: 0, y: 400 },
      { x: 400, y: 400 },
      { x: 400, y: 0 },
      { x: 0, y: 0 },
    ],
    [
      { x: 0.25, y: 0.05 },
      { x: 0.75, y: 0.05 },
      { x: 0.8, y: 0.95 },
      { x: 0.2, y: 0.95 },
    ],
  )!,
  aspect,
);
/** The same camera with barrel distortion. */
const truth = { ...straight, k1: -0.12, k2: 0 };

/** Dark crosses (about 20 mm, 1.2 mm bars) on light card where the true camera sees each mark. */
function still(): { width: number; height: number; data: Uint8ClampedArray } {
  const data = new Uint8ClampedArray(W * H).fill(210);
  for (const b of bed) {
    for (let t = -10; t <= 10; t += 0.1) {
      for (const w of [-0.6, 0, 0.6]) {
        for (const p of [
          { x: b.x + t, y: b.y + w },
          { x: b.x + w, y: b.y + t },
        ]) {
          const f = lensToFrame(truth, aspect, p);
          const x = Math.floor(f.x * W);
          const y = Math.floor(f.y * H);
          if (x >= 0 && y >= 0 && x < W && y < H) data[y * W + x] = 40;
        }
      }
    }
  }
  return { width: W, height: H, data };
}

describe('findGridMarks', () => {
  it('finds every grid mark through a bent lens from the four corners', () => {
    const corners = bed.slice(0, 4).map((b) => lensToFrame(truth, aspect, b));
    const grid = findGridMarks(still(), corners, bed, 16)!;
    expect(grid.points).toHaveLength(21);
    expect(grid.found.every(Boolean)).toBe(true);
    grid.points.forEach((p, k) => {
      const want = lensToFrame(truth, aspect, bed[k + 4]);
      expect(Math.abs(p.x - want.x) * W).toBeLessThan(1.2);
      expect(Math.abs(p.y - want.y) * H).toBeLessThan(1.2);
    });
  });

  it('keeps the prediction where a mark is hidden', () => {
    const img = still();
    img.data.fill(210);
    const corners = bed.slice(0, 4).map((b) => lensToFrame(truth, aspect, b));
    const grid = findGridMarks(img, corners, bed, 16)!;
    expect(grid.found.some(Boolean)).toBe(false);
    expect(grid.points).toHaveLength(21);
  });
});
