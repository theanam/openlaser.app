import { expect, test } from '@playwright/test';
import { connectVirtual, newProject, prepare } from './helpers';

test.beforeEach(async ({ page }) => {
  await prepare(page);
});

test('adds a labelled material test grid, one layer per square', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-material-test').click();
  const menu = page.getByTestId('material-test-menu');
  await expect(menu).toContainText('16 squares');
  await menu.getByTestId('mt-rows').fill('3');
  await menu.getByTestId('mt-rows').press('Enter');
  await expect(menu).toContainText('12 squares');
  await expect(menu.getByTestId('mt-size')).toContainText('mm');
  await menu.getByTestId('mt-apply').click();
  await expect(menu).toBeHidden();
  await expect(page.getByTestId('status-bar')).toContainText('13 objects');
  await expect(page.getByTestId('layer-row')).toHaveCount(13);
  await expect(page.getByTestId('layer-row').filter({ hasText: 'Test labels' })).toHaveCount(1);
  await expect(page.getByTestId('layer-row').filter({ hasText: '22.5% 4000' })).toHaveCount(1);
});

test('deleting the grid removes its layers, and undo brings them back', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-material-test').click();
  await page.getByTestId('material-test-menu').getByTestId('mt-apply').click();
  await expect(page.getByTestId('layer-row')).toHaveCount(17);
  await page.keyboard.press('Delete');
  await expect(page.getByTestId('status-bar')).toContainText('0 objects');
  await expect(page.getByTestId('layer-row')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByTestId('layer-row')).toHaveCount(17);
});

test('a test grid bigger than the bed cannot be added', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-material-test').click();
  const menu = page.getByTestId('material-test-menu');
  await menu.getByTestId('mt-cell').fill('150');
  await menu.getByTestId('mt-cell').press('Enter');
  await expect(menu.getByTestId('mt-size')).toContainText('bigger than the bed');
  await expect(menu.getByTestId('mt-apply')).toBeDisabled();
});

test('a LaserPecker gets a grid in depth, labelled as the device burns it', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('change-machine').click();
  await page.getByTestId('preset-search').fill('laserpecker lp2');
  await page.getByRole('radio', { name: /LP2/ }).click();
  await expect(page.getByTestId('machine-name')).toHaveText('LaserPecker LP2');

  await page.getByTestId('tool-material-test').click();
  const menu = page.getByTestId('material-test-menu');
  await expect(menu).toContainText('depth across the columns');
  await expect(menu.getByText('Depth from')).toBeVisible();
  await expect(menu).not.toContainText('mm/min');
  // The defaults (2000 to 5000 mm/min) read as depth 12 to 5.
  await expect(menu.getByTestId('mt-speed-min')).toHaveValue('12');
  await menu.getByTestId('mt-speed-min').fill('10');
  await menu.getByTestId('mt-speed-min').press('Enter');
  await menu.getByTestId('mt-speed-max').fill('40');
  await menu.getByTestId('mt-speed-max').press('Enter');
  // Depth stops at 100, as on the device.
  await menu.getByTestId('mt-speed-max').fill('400');
  await menu.getByTestId('mt-speed-max').press('Enter');
  await expect(menu.getByTestId('mt-speed-max')).toHaveValue('100');
  await menu.getByTestId('mt-speed-max').fill('40');
  await menu.getByTestId('mt-speed-max').press('Enter');
  await menu.getByTestId('mt-apply').click();

  await expect(page.getByTestId('layer-row')).toHaveCount(17);
  for (const name of ['15% 10', '15% 20', '20% 30', '30% 40'])
    await expect(page.getByTestId('layer-row').filter({ hasText: name })).toHaveCount(1);
  // The square's layer shows the same depth in its settings.
  await page.getByTestId('layer-row').filter({ hasText: '30% 40' }).click();
  await expect(page.getByTestId('layer-settings').getByTestId('layer-speed')).toHaveValue('40');

  // It burns on the virtual LaserPecker, one file per square.
  await page.getByTestId('lp-connect-virtual').click();
  await expect(page.getByTestId('lp-state')).toHaveText('Idle');
  await page.getByTestId('lp-start').click();
  const dialog = page.getByTestId('safety-dialog');
  await expect(dialog).toContainText('17 layers');
  await expect(dialog.getByTestId('safety-check')).toHaveCount(4);
  for (const box of await dialog.getByTestId('safety-check').all()) await box.click();
  await page.getByTestId('safety-confirm').click();
  await expect(page.getByTestId('lp-progress')).toContainText('Engraving', { timeout: 10_000 });
  await page.keyboard.press('Escape');
  await expect(page.getByText('Job stopped')).toBeVisible();
});

test('speeds stop at what the connected machine can do', async ({ page }) => {
  await newProject(page);
  await connectVirtual(page);
  await page.getByTestId('tool-material-test').click();
  const menu = page.getByTestId('material-test-menu');
  await menu.getByTestId('mt-speed-max').fill('999999');
  await menu.getByTestId('mt-speed-max').press('Enter');
  const capped = Number(await menu.getByTestId('mt-speed-max').inputValue());
  expect(capped).toBeLessThan(999999);
  await menu.getByTestId('mt-apply').click();
  await expect(page.getByTestId('layer-row').filter({ hasText: `15% ${capped}` })).toHaveCount(1);
});
