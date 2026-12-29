import { describe, expect, it } from 'vitest';
import { defaultLayer } from 'libopenlaser/project';
import { createProject } from 'libopenlaser/project';
import { rectanglePath } from 'libopenlaser/project';
import { designPrintSvg } from '$app/lib/print-svg';

const profile = { bedWidth: 400, bedHeight: 400, originCorner: 'bl' as const };

describe('print template SVG', () => {
  it('returns null for an empty design', () => {
    expect(designPrintSvg(createProject(), profile, () => '')).toBeNull();
  });

  it('draws true vector paths in millimetres at 1:1', () => {
    const project = createProject({ name: 'Coaster' });
    project.layers.push(defaultLayer({ id: 'l', mode: 'line' }));
    project.objects.push({
      id: 'o',
      kind: 'vector',
      layerId: 'l',
      name: 'r',
      locked: false,
      visible: true,
      transform: [1, 0, 0, 1, 100, 100],
      paths: [rectanglePath(30, 20, 3)],
    });
    const out = designPrintSvg(project, profile, () => '')!;
    expect(out.width).toBeCloseTo(30 + 16);
    expect(out.svg).toContain('width="46mm"');
    // Rounded corners stay as cubic curves for the printer.
    expect(out.svg).toMatch(/<path d="M[^"]*C/);
    expect(out.svg).toContain('Coaster · 30.0 × 20.0 mm · 1:1');
  });

  it.each(['width', 'height'])('keeps markup in an image %s out of the page', (key) => {
    const project = createProject();
    project.layers.push(defaultLayer({ id: 'l', mode: 'image' }));
    const common = { layerId: 'l', name: 'n', locked: false, visible: true };
    project.objects.push(
      {
        ...common,
        id: 'v',
        kind: 'vector',
        transform: [1, 0, 0, 1, 0, 0],
        paths: [rectanglePath(10, 10)],
      },
      {
        ...common,
        id: 'i',
        kind: 'image',
        transform: [1, 0, 0, 1, 0, 0],
        assetId: 'a',
        width: 10,
        height: 10,
        [key]: '1"/><img src=x onerror=alert(1)>',
      },
    );
    project.assets.a = { id: 'a', mime: 'image/png', name: 'a', data: new Blob([]) };
    const { svg } = designPrintSvg(project, profile, () => 'blob:x')!;
    expect(svg).toContain('<image href="blob:x"');
    expect(svg).not.toContain('<img');
  });

  it('skips hidden layers', () => {
    const project = createProject();
    project.layers.push({ ...defaultLayer({ id: 'l', mode: 'line' }), visible: false });
    project.objects.push({
      id: 'o',
      kind: 'vector',
      layerId: 'l',
      name: 'r',
      locked: false,
      visible: true,
      transform: [1, 0, 0, 1, 0, 0],
      paths: [rectanglePath(10, 10)],
    });
    expect(designPrintSvg(project, profile, () => '')).toBeNull();
  });
});
