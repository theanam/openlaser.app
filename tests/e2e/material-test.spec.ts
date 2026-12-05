import { expect, test } from '@playwright/test';
import { newProject, prepare } from './helpers';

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

test('a test grid bigger than the bed cannot be added', async ({ page }) => {
  await newProject(page);
  await page.getByTestId('tool-material-test').click();
  const menu = page.getByTestId('material-test-menu');
  await menu.getByTestId('mt-cell').fill('150');
  await menu.getByTestId('mt-cell').press('Enter');
  await expect(menu.getByTestId('mt-size')).toContainText('bigger than the bed');
  await expect(menu.getByTestId('mt-apply')).toBeDisabled();
});
