import { describe, expect, it } from 'vitest';
import { convexHull, minAreaRect } from 'libopenlaser/geometry/hull';
import { apply, rotationAbout } from 'libopenlaser/geometry/mat2d';

function grid(w: number, h: number): { x: number; y: number }[] {
  const out = [];
  for (let x = 0; x <= w; x += 2) for (let y = 0; y <= h; y += 2) out.push({ x, y });
  return out;
}

describe('convex hull', () => {
  it('keeps only the corners of a filled rectangle', () => {
    const hull = convexHull(grid(10, 6));
    expect(hull).toHaveLength(4);
    expect(hull).toContainEqual({ x: 0, y: 0 });
    expect(hull).toContainEqual({ x: 10, y: 6 });
  });

  it('handles tiny inputs', () => {
    expect(convexHull([])).toEqual([]);
    expect(convexHull([{ x: 1, y: 1 }])).toEqual([{ x: 1, y: 1 }]);
  });
});

describe('minAreaRect', () => {
  it('finds an upright rectangle', () => {
    const r = minAreaRect(grid(40, 20))!;
    expect(r.center.x).toBeCloseTo(20);
    expect(r.center.y).toBeCloseTo(10);
    expect(r.width).toBeCloseTo(40);
    expect(r.height).toBeCloseTo(20);
    expect(r.angle).toBeCloseTo(0);
  });

  it('finds a turned rectangle and its angle', () => {
    const turn = rotationAbout(30, 20, 10);
    const r = minAreaRect(grid(40, 20).map((p) => apply(turn, { x: p.x + 100, y: p.y + 50 })))!;
    const c = apply(turn, { x: 120, y: 60 });
    expect(r.center.x).toBeCloseTo(c.x, 6);
    expect(r.center.y).toBeCloseTo(c.y, 6);
    expect(r.angle).toBeCloseTo(30, 6);
    expect(r.width).toBeCloseTo(40, 6);
    expect(r.height).toBeCloseTo(20, 6);
  });

  it('reports a steeply turned rectangle within ±45° by swapping its sides', () => {
    const r = minAreaRect(grid(40, 20).map((p) => apply(rotationAbout(80, 0, 0), p)))!;
    expect(r.angle).toBeCloseTo(-10, 6);
    expect(r.width).toBeCloseTo(20, 6);
    expect(r.height).toBeCloseTo(40, 6);
  });

  it('is null for no points', () => {
    expect(minAreaRect([])).toBeNull();
  });
});
