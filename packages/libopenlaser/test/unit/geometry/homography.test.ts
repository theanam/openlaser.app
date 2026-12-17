import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  applyHomography,
  homographyFromPoints,
  invertHomography,
  type Homography,
} from 'libopenlaser/geometry/homography';

const square = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

describe('homography', () => {
  it('maps each source point onto its target', () => {
    // A camera's view of a 400 × 300 mm bed: a tilted, foreshortened quad in pixels.
    const pixels = [
      { x: 212, y: 140 },
      { x: 1710, y: 96 },
      { x: 1820, y: 1010 },
      { x: 120, y: 1050 },
    ];
    const bed = [
      { x: 0, y: 300 },
      { x: 400, y: 300 },
      { x: 400, y: 0 },
      { x: 0, y: 0 },
    ];
    const h = homographyFromPoints(pixels, bed)!;
    pixels.forEach((p, k) => {
      const q = applyHomography(h, p);
      expect(q.x).toBeCloseTo(bed[k].x, 6);
      expect(q.y).toBeCloseTo(bed[k].y, 6);
    });
  });

  it('is the identity for identical point sets', () => {
    const h = homographyFromPoints(square, square)!;
    const p = applyHomography(h, { x: 0.3, y: 0.7 });
    expect(p.x).toBeCloseTo(0.3, 9);
    expect(p.y).toBeCloseTo(0.7, 9);
  });

  it('keeps straight lines straight', () => {
    const h = homographyFromPoints(square, [
      { x: 10, y: 5 },
      { x: 90, y: 0 },
      { x: 120, y: 80 },
      { x: -5, y: 70 },
    ])!;
    const [a, b, c] = [0, 0.4, 1].map((t) => applyHomography(h, { x: t, y: 0.5 }));
    const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    expect(Math.abs(cross)).toBeLessThan(1e-6);
  });

  it('refuses degenerate points', () => {
    const line = [0, 1, 2, 3].map((x) => ({ x, y: x }));
    expect(homographyFromPoints(line, square)).toBeNull();
    expect(homographyFromPoints(square.slice(0, 3), square.slice(0, 3))).toBeNull();
  });

  it('inverts to a round trip', () => {
    const quad = fc.tuple(
      fc.double({ min: -20, max: 20, noNaN: true }),
      fc.double({ min: -20, max: 20, noNaN: true }),
    );
    fc.assert(
      fc.property(fc.array(quad, { minLength: 4, maxLength: 4 }), (jitter) => {
        const to = square.map((p, k) => ({ x: p.x * 300 + jitter[k][0], y: p.y * 200 + jitter[k][1] }));
        const h = homographyFromPoints(square, to);
        if (!h) return;
        const inv = invertHomography(h)!;
        const p = { x: 0.25, y: 0.6 };
        const back = applyHomography(inv, applyHomography(h, p));
        expect(back.x).toBeCloseTo(p.x, 5);
        expect(back.y).toBeCloseTo(p.y, 5);
      }),
    );
  });

  it('has no inverse when singular', () => {
    const flat: Homography = [1, 2, 3, 2, 4, 6, 0, 0, 1];
    expect(invertHomography(flat)).toBeNull();
  });
});
