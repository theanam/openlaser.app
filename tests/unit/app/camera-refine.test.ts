import { describe, expect, it } from 'vitest';
import { refineMark, toGray, type GrayImage } from '$app/lib/camera-refine';

/** A 200 × 160 sheet with a cross and ring centred at (cx, cy), `ink` on `paper`. */
function still(cx: number, cy: number, paper: number, ink: number): GrayImage {
  const width = 200;
  const height = 160;
  const data = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const r = Math.hypot(dx, dy);
      const bar = (Math.abs(dx) < 1.5 && Math.abs(dy) < 15) || (Math.abs(dy) < 1.5 && Math.abs(dx) < 15);
      const ring = Math.abs(r - 9) < 1;
      // A little texture, like cardboard.
      data[y * width + x] = bar || ring ? ink : paper + ((x * 31 + y * 17) % 7) - 3;
    }
  }
  return { width, height, data };
}

describe('refineMark', () => {
  it('pulls a rough guess onto a dark mark', () => {
    const p = refineMark(still(101.3, 77.6, 200, 40), { x: 94, y: 83 }, 22)!;
    expect(p.x).toBeCloseTo(101.3, 0);
    expect(p.y).toBeCloseTo(77.6, 0);
  });

  it('works for light marks on dark material too', () => {
    const p = refineMark(still(60, 60, 50, 230), { x: 66, y: 55 }, 22)!;
    expect(p.x).toBeCloseTo(60, 0);
    expect(p.y).toBeCloseTo(60, 0);
  });

  it('gives up where there is no mark', () => {
    const blank = still(-100, -100, 128, 128);
    expect(refineMark(blank, { x: 100, y: 80 }, 22)).toBeNull();
  });

  it('turns RGBA into gray', () => {
    const g = toGray(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]), 2, 1);
    expect([...g.data]).toEqual([255, 0]);
  });
});
