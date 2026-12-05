/**
 * A tiny single-stroke font for burned number labels (material tests). It needs no font loading,
 * so labels are ready the moment they are made, and burns as thin lines in one quick pass.
 */
import type { PathData, Vec2 } from './types';

/** Glyph box width as a fraction of the label height. */
const GLYPH_WIDTH = 0.6;
/** Space between glyphs as a fraction of the label height. */
const GLYPH_GAP = 0.3;

/** x, y pairs. */
type Stroke = readonly number[];

/** Strokes on a 0.6 × 1 box, Y-up, baseline at 0, as x, y pairs. */
const GLYPHS: Record<string, readonly Stroke[]> = {
  '0': [[0, 0, 0.6, 0, 0.6, 1, 0, 1, 0, 0]],
  '1': [
    [0.12, 0.8, 0.3, 1, 0.3, 0],
    [0.1, 0, 0.5, 0],
  ],
  '2': [[0, 1, 0.6, 1, 0.6, 0.5, 0, 0.5, 0, 0, 0.6, 0]],
  '3': [
    [0, 1, 0.6, 1, 0.6, 0, 0, 0],
    [0.1, 0.5, 0.6, 0.5],
  ],
  '4': [
    [0, 1, 0, 0.5, 0.6, 0.5],
    [0.6, 1, 0.6, 0],
  ],
  '5': [[0.6, 1, 0, 1, 0, 0.5, 0.6, 0.5, 0.6, 0, 0, 0]],
  '6': [[0.6, 1, 0, 1, 0, 0, 0.6, 0, 0.6, 0.5, 0, 0.5]],
  '7': [[0, 1, 0.6, 1, 0.6, 0]],
  '8': [
    [0, 0, 0.6, 0, 0.6, 1, 0, 1, 0, 0],
    [0, 0.5, 0.6, 0.5],
  ],
  '9': [[0.6, 0.5, 0, 0.5, 0, 1, 0.6, 1, 0.6, 0, 0, 0]],
  '.': [[0.25, 0, 0.35, 0, 0.35, 0.1, 0.25, 0.1, 0.25, 0]],
  '%': [
    [0, 0, 0.6, 1],
    [0, 0.8, 0.2, 0.8, 0.2, 1, 0, 1, 0, 0.8],
    [0.4, 0, 0.6, 0, 0.6, 0.2, 0.4, 0.2, 0.4, 0],
  ],
};

/** Characters the label font can draw. */
export const STROKE_LABEL_CHARS = Object.keys(GLYPHS).join('');

/** Width of `text` set at `height` mm, in mm. Unknown characters take a glyph's space. */
export function strokeLabelWidth(text: string, height: number): number {
  if (!text) return 0;
  return (text.length * GLYPH_WIDTH + (text.length - 1) * GLYPH_GAP) * height;
}

/**
 * Open line paths for `text`, `height` mm tall, with the bottom-left of the first glyph at
 * `origin` (Y-up). Characters outside {@link STROKE_LABEL_CHARS} leave a blank.
 */
export function strokeLabelPaths(text: string, height: number, origin: Vec2 = { x: 0, y: 0 }): PathData[] {
  const paths: PathData[] = [];
  const advance = (GLYPH_WIDTH + GLYPH_GAP) * height;
  [...text].forEach((char, i) => {
    const x0 = origin.x + i * advance;
    for (const stroke of GLYPHS[char] ?? []) {
      const points: Vec2[] = [];
      for (let k = 0; k < stroke.length; k += 2)
        points.push({ x: x0 + stroke[k] * height, y: origin.y + stroke[k + 1] * height });
      const [first, ...rest] = points;
      const last = rest[rest.length - 1];
      const closed = rest.length > 2 && last.x === first.x && last.y === first.y;
      paths.push({ closed, start: first, segments: rest.map((to) => ({ type: 'L' as const, to })) });
    }
  });
  return paths;
}
