import { describe, expect, it } from 'vitest';
import { compileJob } from 'libopenlaser/cam';
import { pathsBounds } from 'libopenlaser/geometry';
import type { PathData, Rect } from 'libopenlaser/geometry';
import {
  clampMaterialTest,
  DEFAULT_MATERIAL_TEST,
  MATERIAL_TEST_LABEL_LAYER,
  materialTest,
  testSteps,
} from 'libopenlaser/project/material-test';
import { strokeLabelPaths, strokeLabelWidth, STROKE_LABEL_CHARS } from 'libopenlaser/project/stroke-label';
import { compileInput, profile, project } from '../cam/fixtures';

let n = 0;
const pathBounds = (p: PathData): Rect => pathsBounds([p])!;
const id = () => `id${n++}`;

describe('testSteps', () => {
  it('spreads values evenly from min to max', () => {
    expect(testSteps(15, 30, 4, 1)).toEqual([15, 20, 25, 30]);
    expect(testSteps(2000, 5000, 4)).toEqual([2000, 3000, 4000, 5000]);
    expect(testSteps(10, 20, 3, 1)).toEqual([10, 15, 20]);
  });

  it('allows descending ranges and a single step', () => {
    expect(testSteps(30, 15, 4, 1)).toEqual([30, 25, 20, 15]);
    expect(testSteps(20, 80, 1)).toEqual([20]);
  });

  it('rounds to the given decimals', () => {
    expect(testSteps(10, 20, 4, 1)).toEqual([10, 13.3, 16.7, 20]);
  });
});

describe('clampMaterialTest', () => {
  it('keeps steps, power and sizes within limits', () => {
    const o = clampMaterialTest({
      ...DEFAULT_MATERIAL_TEST,
      rows: 40,
      columns: 0,
      powerMax: 150,
      cellSize: -2,
      passes: 2.6,
    });
    expect(o.rows).toBe(10);
    expect(o.columns).toBe(1);
    expect(o.powerMax).toBe(100);
    expect(o.cellSize).toBe(1);
    expect(o.passes).toBe(3);
  });
});

describe('materialTest', () => {
  it('makes one fill layer per square with its own power and speed, then a labels layer', () => {
    const test = materialTest(DEFAULT_MATERIAL_TEST, { id });
    expect(test.layers).toHaveLength(17);
    const cells = test.layers.slice(0, 16);
    expect(cells.every((l) => l.mode === 'fill' && l.fill?.interval === 0.1 && l.passes === 1)).toBe(true);
    expect(cells.map((l) => l.power)).toEqual([
      15, 15, 15, 15, 20, 20, 20, 20, 25, 25, 25, 25, 30, 30, 30, 30,
    ]);
    expect(cells.slice(0, 4).map((l) => l.speed)).toEqual([2000, 3000, 4000, 5000]);
    expect(cells[6].name).toBe('20% 4000');
    const labels = test.layers[16];
    expect(labels.name).toBe(MATERIAL_TEST_LABEL_LAYER);
    expect(labels.mode).toBe('line');
    expect(test.objects).toHaveLength(17);
    expect(test.objects.every((o, i) => o.layerId === test.layers[i].id)).toBe(true);
    expect(test.layers.every((l) => l.testGrid)).toBe(true);
  });

  it('lays squares out row by row, power down and speed across, inside the reported size', () => {
    const o = { ...DEFAULT_MATERIAL_TEST, labelSize: 0 };
    const test = materialTest(o, { id });
    expect(test.width).toBeCloseTo(4 * 10 + 3 * 2);
    expect(test.height).toBeCloseTo(4 * 10 + 3 * 2);
    const box = (i: number) => pathsBounds(test.objects[i].paths, test.objects[i].transform)!;
    // Top-left square sits at the top-left corner (Y-up, so the top is at `height`).
    expect(box(0)).toMatchObject({ minX: 0, maxX: 10, maxY: test.height });
    // Next column moves right, next row moves down.
    expect(box(1).minX).toBeCloseTo(12);
    expect(box(4).maxY).toBeCloseTo(test.height - 12);
    expect(box(15)).toMatchObject({ maxX: test.width, minY: 0 });
  });

  it('keeps labels in the margin left of and above the squares', () => {
    const test = materialTest(DEFAULT_MATERIAL_TEST, { id });
    const labels = test.objects[16];
    const firstCell = pathsBounds(test.objects[0].paths, test.objects[0].transform)!;
    const bounds = labels.paths.map((p) => pathBounds(p));
    expect(Math.min(...bounds.map((b) => b.minX))).toBeGreaterThanOrEqual(-1e-9);
    expect(Math.max(...bounds.map((b) => b.maxY))).toBeLessThanOrEqual(test.height + 1e-9);
    // Every label is either left of the first column or above the first row.
    for (const b of bounds) expect(b.maxX <= firstCell.minX || b.minY >= firstCell.maxY).toBe(true);
  });

  it('applies the placement transform to every object', () => {
    const test = materialTest(DEFAULT_MATERIAL_TEST, { id, place: [1, 0, 0, 1, 100, 50] });
    const box = pathsBounds(test.objects[0].paths, test.objects[0].transform)!;
    expect(box.minX).toBeCloseTo(100 + (test.width - 46));
    expect(test.objects[16].transform).toEqual([1, 0, 0, 1, 100, 50]);
  });

  it('labels speeds in mm/s for machines shown in mm/s', () => {
    const test = materialTest(
      { ...DEFAULT_MATERIAL_TEST, columns: 2, speedMin: 600, speedMax: 1200 },
      { id, speedUnit: 'mm/s' },
    );
    expect(test.layers[0].name).toBe('15% 10');
    expect(test.layers[1].speed).toBe(1200);
  });

  it('steps evenly in depth and labels whole depths and percents on depth machines', () => {
    const test = materialTest(
      { ...DEFAULT_MATERIAL_TEST, rows: 3, powerMin: 10, powerMax: 25, speedMin: 2400, speedMax: 600 },
      { id, speedUnit: 'depth' },
    );
    // 2400 mm/min is depth 10 and 600 is depth 40: columns at 10, 20, 30 and 40.
    expect(test.layers.slice(0, 4).map((l) => l.name)).toEqual(['10% 10', '10% 20', '10% 30', '10% 40']);
    expect(test.layers.slice(0, 4).map((l) => l.speed)).toEqual([2400, 1200, 800, 600]);
    // The device takes whole percents: 10, 17.5 and 25 burn and read as 10, 18 and 25.
    expect([0, 4, 8].map((i) => test.layers[i].power)).toEqual([10, 18, 25]);
    expect(test.layers[4].name).toBe('18% 10');
  });

  it('compiles to G-code with each square at its own S and F', () => {
    const test = materialTest(DEFAULT_MATERIAL_TEST, { id, place: [1, 0, 0, 1, 20, 20] });
    const plan = compileJob(
      compileInput(project(test.layers, test.objects), { profile: profile({ maxS: 1000 }) }),
    );
    expect(plan.warnings.filter((w) => w.blocking)).toEqual([]);
    const text = plan.gcode.join('\n');
    // 20 % of $30=1000 is S200; 4000 mm/min is F4000.
    expect(text).toMatch(/S200/);
    expect(text).toMatch(/F4000/);
    expect(text).toMatch(/S300/);
    expect(text).toMatch(/F2000/);
    expect(text).toMatch(/^M4/m);
  });
});

describe('stroke labels', () => {
  it('draws every supported character and measures text', () => {
    for (const ch of STROKE_LABEL_CHARS) expect(strokeLabelPaths(ch, 3).length).toBeGreaterThan(0);
    expect(strokeLabelWidth('', 3)).toBe(0);
    expect(strokeLabelWidth('20%', 3)).toBeCloseTo((3 * 0.6 + 2 * 0.3) * 3);
  });

  it('stays inside its measured box', () => {
    const paths = strokeLabelPaths('1234567890.%', 4, { x: 5, y: 7 });
    const bounds = paths.map((p) => pathBounds(p));
    expect(Math.min(...bounds.map((b) => b.minX))).toBeGreaterThanOrEqual(5);
    expect(Math.max(...bounds.map((b) => b.maxX))).toBeLessThanOrEqual(
      5 + strokeLabelWidth('1234567890.%', 4) + 1e-9,
    );
    expect(Math.min(...bounds.map((b) => b.minY))).toBeCloseTo(7);
    expect(Math.max(...bounds.map((b) => b.maxY))).toBeCloseTo(11);
  });
});
