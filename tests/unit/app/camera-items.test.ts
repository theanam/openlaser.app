import { describe, expect, it } from 'vitest';
import { apply, transformRect } from 'libopenlaser/geometry';
import { findItems, type BedRaster } from '$app/lib/camera-items';
import { placementFor } from '$app/camera-batch';

const PX = 2;

/** A 200 × 150 mm bed at 2 px/mm, plain grey with a little noise, plus shapes painted on top. */
function bed(paint: (x: number, y: number) => number | null = () => null): BedRaster {
  const width = 200 * PX;
  const height = 150 * PX;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const k = (y * width + x) * 4;
      const v = paint(x / PX, y / PX) ?? 90 + ((x * 7 + y * 13) % 9);
      data[k] = data[k + 1] = data[k + 2] = v;
      data[k + 3] = 255;
    }
  }
  return { width, height, pxPerMm: PX, data };
}

/** Inside a rectangle centred on (cx, cy), w × h, turned by `deg`. */
function inRect(x: number, y: number, cx: number, cy: number, w: number, h: number, deg: number): boolean {
  const t = (-deg * Math.PI) / 180;
  const dx = x - cx;
  const dy = y - cy;
  const u = dx * Math.cos(t) - dy * Math.sin(t);
  const v = dx * Math.sin(t) + dy * Math.cos(t);
  return Math.abs(u) <= w / 2 && Math.abs(v) <= h / 2;
}

describe('findItems', () => {
  const empty = bed();

  it('finds nothing on the empty bed', () => {
    expect(findItems(bed(), empty)).toEqual([]);
  });

  // Within a millimetre: the painted shapes include their edge pixels.
  it('finds two items with their centre, size and angle', () => {
    const items = findItems(
      bed((x, y) => {
        if (inRect(x, y, 60, 50, 60, 40, 0)) return 220;
        if (inRect(x, y, 150, 100, 50, 30, 25)) return 30;
        return null;
      }),
      empty,
    );
    expect(items).toHaveLength(2);
    const [big, small] = items;
    expect(Math.abs(big.center.x - 60)).toBeLessThan(1);
    expect(Math.abs(big.center.y - 50)).toBeLessThan(1);
    expect(Math.abs(big.width - 60)).toBeLessThan(1);
    expect(Math.abs(big.height - 40)).toBeLessThan(1);
    expect(Math.abs(big.angle)).toBeLessThan(1);
    expect(Math.abs(small.center.x - 150)).toBeLessThan(1);
    expect(Math.abs(small.center.y - 100)).toBeLessThan(1);
    expect(small.angle).toBeGreaterThan(22);
    expect(small.angle).toBeLessThan(28);
  });

  it('ignores specks smaller than the minimum area', () => {
    const items = findItems(
      bed((x, y) => (inRect(x, y, 100, 75, 4, 4, 0) ? 250 : null)),
      empty,
    );
    expect(items).toEqual([]);
  });

  it('ignores parts the camera does not see', () => {
    const current = bed((x, y) => (inRect(x, y, 100, 75, 40, 40, 0) ? 250 : null));
    for (let k = 3; k < current.data.length; k += 4) current.data[k] = 0;
    expect(findItems(current, empty)).toEqual([]);
  });

  it('gives up on a photo of another size', () => {
    const small = { ...empty, width: 10, height: 10, data: new Uint8ClampedArray(400) };
    expect(findItems(empty, small)).toEqual([]);
  });
});

describe('placementFor', () => {
  const design = { center: { x: 10, y: 5 }, width: 20, height: 10 };
  const box = { minX: 0, minY: 0, maxX: 20, maxY: 10 };

  it('centres the design on the item', () => {
    const m = placementFor({ center: { x: 100, y: 80 }, width: 60, height: 40, angle: 0 }, design, {
      rotate: true,
      fit: false,
      margin: 2,
    });
    expect(transformRect(m, box)).toEqual({ minX: 90, minY: 75, maxX: 110, maxY: 85 });
  });

  it('turns the long side along the item and scales to fit inside', () => {
    // A tall item: 30 wide, 80 high, turned 10°. The wide design turns a further 90°, which reads
    // as −80° (the turn closest to upright).
    const item = { center: { x: 50, y: 50 }, width: 30, height: 80, angle: 10 };
    const m = placementFor(item, design, { rotate: true, fit: true, margin: 2 });
    const right = apply(m, { x: 20, y: 5 });
    const angle = (Math.atan2(right.y - 50, right.x - 50) * 180) / Math.PI;
    expect(angle).toBeCloseTo(-80, 6);
    // Long side gets 80 − 4 = 76 mm, short side 30 − 4 = 26 mm: scale min(76/20, 26/10) = 2.6.
    expect(Math.hypot(right.x - 50, right.y - 50)).toBeCloseTo(26, 6);
  });

  it('keeps the design upright when turning is off', () => {
    const item = { center: { x: 50, y: 50 }, width: 60, height: 40, angle: 20 };
    const m = placementFor(item, design, { rotate: false, fit: false, margin: 2 });
    expect(m[1]).toBeCloseTo(0);
    expect(m[2]).toBeCloseTo(0);
  });
});
