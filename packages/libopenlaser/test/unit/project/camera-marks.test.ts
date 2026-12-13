import { describe, expect, it } from 'vitest';
import { compileJob } from 'libopenlaser/cam';
import { apply, pathsBounds } from 'libopenlaser/geometry';
import {
  CAMERA_MARKS_LAYER,
  cameraMarkCentres,
  cameraMarkPointsOf,
  cameraMarks,
} from 'libopenlaser/project/camera-marks';
import { compileInput, profile, project } from '../cam/fixtures';

let n = 0;
const id = () => `id${n++}`;

describe('camera marks', () => {
  it('puts four crosses clockwise from the top-left, inset from the edges', () => {
    expect(cameraMarkCentres(400, 300, 0.1)).toEqual([
      { x: 40, y: 270 },
      { x: 360, y: 270 },
      { x: 360, y: 30 },
      { x: 40, y: 30 },
    ]);
  });

  it('returns bed points through the placement', () => {
    // A top-left origin machine: the upright placement flips y.
    const place: [number, number, number, number, number, number] = [1, 0, 0, -1, 0, 300];
    const marks = cameraMarks(400, 300, { inset: 0.1 }, { place, id });
    expect(marks.points[0]).toEqual({ x: 40, y: 30 });
    expect(marks.points[2]).toEqual({ x: 360, y: 270 });
    expect(marks.object.transform).toEqual(place);
  });

  it('is one line layer with every stroke on the bed', () => {
    const marks = cameraMarks(400, 400, {}, { id });
    expect(marks.layer.mode).toBe('line');
    expect(marks.layer.name).toBe(CAMERA_MARKS_LAYER);
    expect(marks.object.layerId).toBe(marks.layer.id);
    const b = pathsBounds(marks.object.paths)!;
    const lo = apply(marks.object.transform, { x: b.minX, y: b.minY });
    const hi = apply(marks.object.transform, { x: b.maxX, y: b.maxY });
    expect(Math.min(lo.x, hi.x)).toBeGreaterThan(0);
    expect(Math.max(lo.x, hi.x)).toBeLessThan(400);
    expect(Math.min(lo.y, hi.y)).toBeGreaterThan(0);
    expect(Math.max(lo.y, hi.y)).toBeLessThan(400);
  });

  it('keeps the inset sensible', () => {
    const tight = cameraMarks(200, 200, { inset: 0 }, { id });
    expect(tight.points[3]).toEqual({ x: 4, y: 4 });
    const wide = cameraMarks(200, 200, { inset: 0.9 }, { id });
    expect(wide.points[0].x).toBeLessThan(wide.points[1].x);
  });

  it('compiles to a job at the chosen power and speed', () => {
    const marks = cameraMarks(300, 300, { power: 15, speed: 1200 }, { id });
    const plan = compileJob(
      compileInput(project([marks.layer], [marks.object]), { profile: profile({ maxS: 1000 }) }),
    );
    expect(plan.warnings.filter((w) => w.blocking)).toEqual([]);
    const text = plan.gcode.join('\n');
    expect(text).toMatch(/S150/);
    expect(text).toMatch(/F1200/);
  });
});

describe('camera mark points of a placed object', () => {
  it('finds the crosses where the marks were moved and scaled to', () => {
    const marks = cameraMarks(400, 400, { inset: 0.1 }, { id });
    expect(cameraMarkPointsOf(marks.object)).toEqual(marks.points);
    // Half size, moved 30 mm towards the front (lower y) and 20 mm right.
    const moved = { ...marks.object, transform: [0.5, 0, 0, 0.5, 20, -30] as typeof marks.object.transform };
    expect(cameraMarkPointsOf(moved)).toEqual([
      { x: 40, y: 150 },
      { x: 200, y: 150 },
      { x: 200, y: -10 },
      { x: 40, y: -10 },
    ]);
  });

  it('is null for other art', () => {
    const marks = cameraMarks(400, 400, {}, { id });
    expect(cameraMarkPointsOf({ ...marks.object, paths: marks.object.paths.slice(0, 5) })).toBeNull();
  });
});

describe('lens grid marks', () => {
  it('puts the numbered corners first, then the rest of the grid row by row', () => {
    const c = cameraMarkCentres(400, 400, 0.1, 3);
    expect(c).toHaveLength(9);
    expect(c.slice(0, 4)).toEqual(cameraMarkCentres(400, 400, 0.1));
    expect(c.slice(4)).toEqual([
      { x: 200, y: 360 },
      { x: 40, y: 200 },
      { x: 200, y: 200 },
      { x: 360, y: 200 },
      { x: 200, y: 40 },
    ]);
  });

  it('finds every cross of a 5 × 5 grid again', () => {
    const marks = cameraMarks(400, 400, { grid: 5 }, { id });
    expect(marks.points).toHaveLength(25);
    expect(cameraMarkPointsOf(marks.object)).toEqual(marks.points);
  });
});
