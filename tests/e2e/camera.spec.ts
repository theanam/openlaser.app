import { expect, test } from '@playwright/test';
import { alignCameraAndSeeIt, connectVirtual, dragOnCanvas, newProject, prepare } from './helpers';

// Chromium's built-in fake camera: a 640 × 480 test pattern, allowed without a prompt.
test.use({
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
  permissions: ['camera'],
});

test.beforeEach(async ({ page }) => {
  await prepare(page);
});

test('turns the camera on, adds marks, aligns it and remembers the alignment', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('camera-button').click();
  const menu = page.getByTestId('camera-menu');
  await menu.getByTestId('camera-on').click();
  await expect(menu.getByTestId('camera-status')).toHaveText('Not aligned');

  await menu.getByTestId('camera-add-marks').click();
  await expect(page.getByTestId('layer-row').filter({ hasText: 'Camera marks' })).toHaveCount(1);

  await page.getByTestId('camera-button').click();
  await page.getByTestId('camera-menu').getByTestId('camera-align').click();
  const dialog = page.getByTestId('camera-align-dialog');
  await expect(dialog).toBeVisible();

  // Drag point 1 a little and nudge it with the keyboard.
  const point = dialog.getByTestId('camera-point-1');
  const box = (await point.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2 + 10, { steps: 4 });
  await page.mouse.up();
  await point.press('ArrowLeft');
  await dialog.getByTestId('camera-align-save').click();
  await expect(dialog).toBeHidden();

  await page.getByTestId('camera-button').click();
  await expect(page.getByTestId('camera-menu').getByTestId('camera-status')).toHaveText('Aligned');
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('openlaser.camera.v1') ?? '{}'));
  expect(Object.keys(stored.calibrations)).toHaveLength(1);
});

test('refuses an alignment with swapped points', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('camera-button').click();
  await page.getByTestId('camera-menu').getByTestId('camera-on').click();
  await page.getByTestId('camera-menu').getByTestId('camera-align').click();
  const dialog = page.getByTestId('camera-align-dialog');
  const p1 = (await dialog.getByTestId('camera-point-1').boundingBox())!;
  const p2 = (await dialog.getByTestId('camera-point-2').boundingBox())!;
  // Drag point 1 past point 2, so the quad crosses itself.
  await page.mouse.move(p1.x + p1.width / 2, p1.y + p1.height / 2);
  await page.mouse.down();
  await page.mouse.move(p2.x + p2.width / 2 + 60, p2.y + p2.height / 2 + 5, { steps: 6 });
  await page.mouse.up();
  await expect(dialog.getByTestId('camera-align-invalid')).toBeVisible();
  await expect(dialog.getByTestId('camera-align-save')).toBeDisabled();
});

test('parks the head in the middle of the bed, out of the way of the marks', async ({ page }) => {
  await newProject(page);
  await connectVirtual(page);
  await page.getByTestId('camera-button').click();
  const menu = page.getByTestId('camera-menu');
  await menu.getByTestId('camera-on').click();
  await menu.getByTestId('camera-park').click();
  await expect(page.getByTestId('position')).toContainText('X 200.000', { timeout: 15_000 });
  await expect(page.getByTestId('position')).toContainText('Y 200.000');
});

test('draws the camera image on the bed once aligned', async ({ page }) => {
  await newProject(page);
  await alignCameraAndSeeIt(page);
});

test('batch: places a copy of the design on each item the camera finds', async ({ page }) => {
  await newProject(page);
  await alignCameraAndSeeIt(page);
  await page.getByTestId('tool-rect').click();
  await dragOnCanvas(page, [0.45, 0.45], [0.5, 0.5]);
  await expect(page.getByTestId('status-bar')).toContainText('1 object');

  // Frozen, the bed looks the same as the empty-bed photo: nothing to find.
  await page.getByTestId('camera-button').click();
  const menu = page.getByTestId('camera-menu');
  await menu.getByTestId('camera-freeze').click();
  await expect(menu.getByTestId('camera-place')).toBeDisabled();
  await menu.getByTestId('camera-empty-bed').click();
  await menu.getByTestId('camera-place').click();
  await expect(page.getByText('No items found')).toBeVisible();

  // Live again, the fake camera's turning disc has moved: that change is an item.
  await menu.getByTestId('camera-freeze').click();
  await page.waitForTimeout(1500);
  await menu.getByTestId('camera-place').click();
  await expect(page.getByText(/Placed on \d+ items?/)).toBeVisible();
});

test('lens grid: finds the other marks from the four corners and saves them with the alignment', async ({
  page,
}) => {
  await newProject(page);
  await page.getByTestId('camera-button').click();
  const menu = page.getByTestId('camera-menu');
  await menu.getByTestId('camera-on').click();
  await menu.getByTestId('camera-add-grid').click();
  await expect(page.getByTestId('layer-row').filter({ hasText: 'Camera marks' })).toHaveCount(1);

  await page.getByTestId('camera-button').click();
  await page.getByTestId('camera-menu').getByTestId('camera-align').click();
  const dialog = page.getByTestId('camera-align-dialog');
  await expect(dialog.getByTestId('camera-grid-hint')).toBeVisible();
  await dialog.getByTestId('camera-find-marks').click();
  const dots = dialog.getByTestId('camera-grid-point');
  await expect(dots).toHaveCount(21);

  // Placing a dot by hand counts it in.
  const hollow = dialog.locator('.dot.hollow');
  if ((await hollow.count()) > 0) await hollow.first().press('ArrowRight');
  const kept = 4 + (await dots.count()) - (await hollow.count());
  await dialog.getByTestId('camera-align-save').click();
  await expect(dialog).toBeHidden();

  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('openlaser.camera.v1') ?? '{}'));
  const saved = Object.values(stored.calibrations)[0] as { image: unknown[]; bed: unknown[] };
  expect(saved.image).toHaveLength(kept);
  expect(saved.bed).toHaveLength(kept);
  expect(kept).toBeGreaterThan(4);
});
