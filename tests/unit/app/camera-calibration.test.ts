import { describe, expect, it } from 'vitest';
import { lensToFrame } from 'libopenlaser/geometry';
import {
  cameraFit,
  cameraModel,
  DEFAULT_IMAGE_POINTS,
  fitsFrame,
  isConvexQuad,
  parseCalibration,
  type CameraCalibration,
} from '$app/lib/camera-calibration';
import { warpSize } from '$app/canvas/camera-warp';

/** A camera above a 400 × 400 mm bed, tilted so the far edge looks shorter. */
const calibration: CameraCalibration = {
  image: [
    { x: 0.22, y: 0.12 },
    { x: 0.79, y: 0.1 },
    { x: 0.86, y: 0.9 },
    { x: 0.14, y: 0.92 },
  ],
  bed: [
    { x: 48, y: 352 },
    { x: 352, y: 352 },
    { x: 352, y: 48 },
    { x: 48, y: 48 },
  ],
  aspect: 16 / 9,
};

describe('camera calibration', () => {
  it('maps each mark on the bed to its spot in the frame', () => {
    const model = cameraModel(calibration)!;
    calibration.bed.forEach((b, k) => {
      const i = lensToFrame(model, calibration.aspect, b);
      expect(i.x).toBeCloseTo(calibration.image[k].x, 6);
      expect(i.y).toBeCloseTo(calibration.image[k].y, 6);
    });
    expect(cameraFit(calibration)!.rmsMm).toBeCloseTo(0, 6);
  });

  it('finds the bed centre inside the quad', () => {
    const c = lensToFrame(cameraModel(calibration)!, calibration.aspect, { x: 200, y: 200 });
    expect(c.x).toBeGreaterThan(0.4);
    expect(c.x).toBeLessThan(0.6);
    expect(c.y).toBeGreaterThan(0.4);
    expect(c.y).toBeLessThan(0.6);
  });

  it('fits a grid of marks seen through a bent lens', () => {
    const truth = { ...cameraModel(calibration)!, k1: -0.08, k2: 0.01 };
    const bed = [];
    for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) bed.push({ x: 48 + c * 76, y: 352 - r * 76 });
    const grid = { bed, image: bed.map((b) => lensToFrame(truth, 16 / 9, b)), aspect: 16 / 9 };
    const fit = cameraFit(grid)!;
    expect(fit.rmsMm).toBeLessThan(0.05);
    const mid = lensToFrame(fit.model, 16 / 9, { x: 200, y: 200 });
    const want = lensToFrame(truth, 16 / 9, { x: 200, y: 200 });
    expect(mid.x).toBeCloseTo(want.x, 4);
    expect(mid.y).toBeCloseTo(want.y, 4);
  });

  it('spots swapped points', () => {
    expect(isConvexQuad(calibration.image)).toBe(true);
    expect(isConvexQuad(DEFAULT_IMAGE_POINTS)).toBe(true);
    const [a, b, c, d] = calibration.image;
    expect(isConvexQuad([a, c, b, d])).toBe(false);
    expect(isConvexQuad([a, a, c, d])).toBe(false);
    expect(isConvexQuad([a, b, c])).toBe(false);
  });

  it('reads back only well-formed calibrations', () => {
    expect(parseCalibration(JSON.parse(JSON.stringify(calibration)))).toEqual(calibration);
    expect(parseCalibration(null)).toBeNull();
    expect(parseCalibration({ ...calibration, aspect: 0 })).toBeNull();
    expect(parseCalibration({ ...calibration, image: calibration.image.slice(0, 3) })).toBeNull();
    expect(
      parseCalibration({ ...calibration, bed: [{ x: 'a', y: 1 }, ...calibration.bed.slice(1)] }),
    ).toBeNull();
    const line = [0, 1, 2, 3].map((x) => ({ x, y: x }));
    expect(parseCalibration({ ...calibration, bed: line })).toBeNull();
  });

  it('applies to frames of the same shape at any resolution', () => {
    expect(fitsFrame(calibration, 1920, 1080)).toBe(true);
    expect(fitsFrame(calibration, 640, 360)).toBe(true);
    expect(fitsFrame(calibration, 640, 480)).toBe(false);
  });

  it('sizes the straightened image to the bed, capped', () => {
    expect(warpSize(400, 400)).toEqual({ width: 1200, height: 1200, pxPerMm: 3 });
    const big = warpSize(1300, 900);
    expect(big.width).toBe(2048);
    expect(big.height).toBeLessThan(2048);
  });
});
