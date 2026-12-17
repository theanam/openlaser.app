import { describe, expect, it } from 'vitest';
import { homographyFromPoints } from 'libopenlaser/geometry/homography';
import { fitLens, lensFromHomography, lensToFrame, type LensModel } from 'libopenlaser/geometry/lens';

const ASPECT = 16 / 9;

/** A camera over a 400 × 400 mm bed, slightly tilted, with barrel distortion. */
const truth: LensModel = {
  ...lensFromHomography(
    homographyFromPoints(
      [
        { x: 0, y: 400 },
        { x: 400, y: 400 },
        { x: 400, y: 0 },
        { x: 0, y: 0 },
      ],
      [
        { x: 0.2, y: 0.08 },
        { x: 0.81, y: 0.1 },
        { x: 0.84, y: 0.93 },
        { x: 0.17, y: 0.9 },
      ],
    )!,
    ASPECT,
  ),
  k1: -0.09,
  k2: 0.015,
};

function grid(n: number, inset = 30): { x: number; y: number }[] {
  const out = [];
  const step = (400 - 2 * inset) / (n - 1);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) out.push({ x: inset + i * step, y: inset + j * step });
  return out;
}

describe('lens model', () => {
  it('without distortion matches the plain perspective map', () => {
    const h = homographyFromPoints(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
        { x: 0, y: 100 },
      ],
      [
        { x: 0.1, y: 0.1 },
        { x: 0.9, y: 0.15 },
        { x: 0.85, y: 0.9 },
        { x: 0.12, y: 0.85 },
      ],
    )!;
    const p = lensToFrame(lensFromHomography(h, ASPECT), ASPECT, { x: 100, y: 0 });
    expect(p.x).toBeCloseTo(0.9, 9);
    expect(p.y).toBeCloseTo(0.15, 9);
  });

  it('recovers barrel distortion from a 5 × 5 grid of marks', () => {
    const bed = grid(5);
    // Picking by hand is good to about a pixel of a 1920-wide frame.
    const jitter = (k: number) => (((k * 7919) % 13) - 6) / 6 / 1920;
    const frame = bed.map((b, k) => {
      const f = lensToFrame(truth, ASPECT, b);
      return { x: f.x + jitter(k), y: f.y + jitter(k + 5) };
    });
    const fit = fitLens(bed, frame, ASPECT)!;
    expect(fit.model.k1).toBeCloseTo(truth.k1, 1);
    expect(fit.rmsMm).toBeLessThan(0.5);
    // Everywhere on the bed, even outside the grid, the fit lands within half a millimetre's worth.
    for (const p of [
      { x: 5, y: 5 },
      { x: 395, y: 200 },
      { x: 200, y: 200 },
    ]) {
      const a = lensToFrame(fit.model, ASPECT, p);
      const b = lensToFrame(truth, ASPECT, p);
      expect(Math.hypot((a.x - b.x) * 1920, (a.y - b.y) * 1080)).toBeLessThan(3);
    }
  });

  it('fits four points exactly without distortion', () => {
    const bed = grid(2);
    const frame = bed.map((b) => lensToFrame(truth, ASPECT, b));
    const fit = fitLens(bed, frame, ASPECT)!;
    expect(fit.model.k1).toBe(0);
    expect(fit.rmsMm).toBeLessThan(1e-6);
  });

  it('shows how far off a perspective-only fit is on a bent lens', () => {
    const bed = grid(5);
    const frame = bed.map((b) => lensToFrame(truth, ASPECT, b));
    const corners = [0, 4, 24, 20];
    const flat = fitLens(
      corners.map((k) => bed[k]),
      corners.map((k) => frame[k]),
      ASPECT,
    )!;
    // The middle of an edge bows the most.
    const mid = lensToFrame(flat.model, ASPECT, bed[2]);
    const offPx = Math.hypot((mid.x - frame[2].x) * 1920, (mid.y - frame[2].y) * 1080);
    expect(offPx).toBeGreaterThan(5);
  });

  it('refuses too few or mismatched points', () => {
    expect(fitLens(grid(2).slice(0, 3), grid(2).slice(0, 3), ASPECT)).toBeNull();
    expect(fitLens(grid(2), grid(3), ASPECT)).toBeNull();
  });
});
