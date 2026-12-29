import { describe, expect, it } from 'vitest';
import {
  encodeGcodeFile,
  laserPeckerEncoder,
  sendsVectorLines,
  takesVectorLines,
  TAG_GCODE,
  vectorizeJob,
} from 'libopenlaser/cam/laserpecker';
import { compileInput, layer, profile, project, rectPath, vectorObject } from '../fixtures';

const lp4 = profile({
  name: 'LaserPecker LP4 Bluetooth',
  controller: 'laserpecker',
  originCorner: 'tl',
  bedWidth: 160,
  bedHeight: 120,
  speedUnit: 'depth',
});
const line = (id: string, over = {}) => layer({ id, mode: 'line', power: 40, speed: 2400, ...over });
const fill = (id: string, over = {}) => layer({ id, mode: 'fill', power: 40, speed: 2400, ...over });
const encode = (layers: ReturnType<typeof layer>[], lines?: 'vector' | 'image', machine = lp4) =>
  laserPeckerEncoder.encode(
    compileInput(
      project(
        layers,
        layers.map((l, i) => vectorObject(`o${i}`, l.id, [rectPath(10 + i * 20, 10, 10, 5)])),
        lines ? { lines } : {},
      ),
      { profile: machine },
    ),
    { dpi: 254, px: 4, packed: false },
  );
const header = (data: Uint8Array) => new DataView(data.buffer, data.byteOffset, 64);
const text = (data: Uint8Array) => new TextDecoder().decode(data.subarray(64));

describe('LaserPecker G-code files', () => {
  it('only LP4 and LP5 take them', () => {
    expect(takesVectorLines({ name: 'LaserPecker LP4 Bluetooth' })).toBe(true);
    expect(takesVectorLines({ name: 'LaserPecker LP5' })).toBe(true);
    expect(takesVectorLines({ name: 'LaserPecker LP2' })).toBe(false);
  });

  it('writes a rectangle as G-code in device mm, laser off between shapes', () => {
    const job = vectorizeJob(
      compileInput(project([line('a')], [vectorObject('o', 'a', [rectPath(10, 20, 30, 15)])]), {
        profile: lp4,
      }),
      40,
    );
    expect(job.gcode?.slice(0, 2)).toEqual(['G90', 'G21']);
    expect(job.gcode?.filter((l) => l.startsWith('M3'))).toEqual(['M3 S102']);
    expect(job.gcode?.at(-1)).toBe('M5');
    expect(job.gcode?.filter((l) => l.startsWith('G1'))).toHaveLength(4);
    // The bed is homed top-left: y runs down from the top edge, as on the device.
    expect(job.bounds).toEqual({ minX: 10, minY: 20, maxX: 40, maxY: 35 });
  });

  it('mirrors into the device frame when the profile homes elsewhere', () => {
    const job = vectorizeJob(
      compileInput(project([line('a')], [vectorObject('o', 'a', [rectPath(10, 20, 30, 15)])]), {
        profile: { ...lp4, originCorner: 'bl' },
      }),
      40,
    );
    expect(job.bounds).toEqual({ minX: 10, minY: 85, maxX: 40, maxY: 100 });
  });

  it('builds the 0x20 header: box in 0.1 mm, line count, 254 dpi, id from content', () => {
    const gcode = ['G90', 'G21', 'G0 X1 Y2', 'M3 S10', 'G1 X3.25 Y2 F600', 'M5'];
    const file = encodeGcodeFile(gcode, { minX: 1, minY: 2, maxX: 3.25, maxY: 2.04 }, 'Box');
    const view = header(file.data);
    expect(file.data[0]).toBe(TAG_GCODE);
    expect([view.getUint16(1), view.getUint16(3)]).toEqual([23, 1]);
    expect(view.getUint32(5)).toBe(file.id);
    expect(view.getUint32(9)).toBe(6);
    expect([view.getUint16(13), view.getUint16(15), view.getUint16(17)]).toEqual([10, 20, 254]);
    expect([file.x, file.y]).toEqual([10, 20]);
    expect(new TextDecoder().decode(file.data.subarray(34, 37))).toBe('Box');
    expect(text(file.data)).toBe(gcode.join('\n'));
    const box = { minX: 1, minY: 2, maxX: 3.25, maxY: 2.04 };
    expect(encodeGcodeFile(gcode, box, 'Other').id).toBe(file.id);
    expect(encodeGcodeFile([...gcode, 'M5'], box, 'Box').id).not.toBe(file.id);
  });

  it('sends line layers as G-code at the layer speed, and fills as a bitmap first', () => {
    const { payload, warnings } = encode([line('cut'), fill('engrave')]);
    expect(payload!.parts.map((p) => [p.vector, p.file.data[0], p.speed])).toEqual([
      [false, 0x10, 0],
      [true, TAG_GCODE, 40],
    ]);
    expect(payload!.layers).toBe(2);
    expect(warnings.some((w) => w.code === 'line-as-raster')).toBe(false);
    // The frame covers both: the line at x 10–20, the fill at x 30–40.
    expect(payload!.frame.x).toBeCloseTo(10, 1);
    expect(payload!.frame.x + payload!.frame.width).toBeCloseTo(40, 1);
  });

  it('keeps one file per setting and repeats passes on the device', () => {
    const { payload } = encode([line('a', { passes: 3 }), line('b', { power: 80 })]);
    expect(payload!.parts.map((p) => [p.power, p.passes, p.vector])).toEqual([
      [40, 3, true],
      [80, 1, true],
    ]);
    const first = text(payload!.parts[0].file.data);
    expect(first.match(/^M3/gm)).toHaveLength(1);
  });

  it('follows the lines unless the project says image', () => {
    expect(sendsVectorLines(lp4, undefined)).toBe(true);
    expect(sendsVectorLines(lp4, { lines: 'vector' })).toBe(true);
    expect(sendsVectorLines(lp4, { lines: 'image' })).toBe(false);
    expect(sendsVectorLines({ name: 'LaserPecker LP2' }, { lines: 'vector' })).toBe(false);
    expect(encode([line('cut')], 'vector').payload!.parts.map((p) => p.vector)).toEqual([true]);
  });

  it('scans lines on a machine that takes no vector files, whatever the project says', () => {
    const lp2 = { ...lp4, name: 'LaserPecker LP2' };
    expect(encode([line('cut')], 'vector', lp2).payload!.parts.map((p) => p.vector)).toEqual([false]);
  });

  it('scans lines into the bitmap when the project says image', () => {
    const { payload, warnings } = encode([line('cut')], 'image');
    expect(payload!.parts.map((p) => p.vector)).toEqual([false]);
    expect(warnings).toContainEqual(expect.objectContaining({ code: 'line-as-raster' }));
  });
});
