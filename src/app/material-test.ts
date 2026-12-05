/** Material test: adds a grid of test squares, one layer each, centred on the bed. */
import { addLayer, addObjects, materialTest, type MaterialTestOptions } from 'libopenlaser/project';
import { toast } from '$lib/ui/toasts.svelte';
import { uprightIn } from './lib/placement';
import { editor } from './state/editor.svelte';
import { profiles } from './state/profiles.svelte';
import { currentBed } from './state/work-area';

/** The grid's size in mm, for the tool's summary. */
export function materialTestSize(options: MaterialTestOptions): { width: number; height: number } {
  const { width, height } = materialTest(options, { id: () => '' });
  return { width, height };
}

/** Adds the grid as one undo step and selects it. False when it cannot be added. */
export function addMaterialTest(options: MaterialTestOptions): boolean {
  if (!editor.project) return false;
  const bed = currentBed();
  const { width, height } = materialTestSize(options);
  if (width > bed.width || height > bed.height) {
    toast.warning('The grid is bigger than the bed. Use fewer or smaller squares.');
    return false;
  }
  const x = (bed.width - width) / 2;
  const y = (bed.height - height) / 2;
  const place = uprightIn(bed, { minX: x, minY: y, maxX: x + width, maxY: y + height });
  const test = materialTest(options, { place, speedUnit: profiles.active.speedUnit });
  editor.commit((p) =>
    addObjects(
      test.layers.reduce((acc, layer) => addLayer(acc, layer), p),
      test.objects,
    ),
  );
  editor.select(test.objects.map((o) => o.id));
  return true;
}
