import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('the agents are listed, and pass axe', async ({ page }) => {
  await page.goto('/#/agents');
  await expect(page.getByRole('heading', { level: 1, name: 'Agents' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: /^Researcher/ })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Editor answers' })).not.toBeChecked();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('add an agent, turn it off, and delete it', async ({ page }) => {
  // Its own handle, so runs and other sessions sharing the mock don't collide.
  const handle = `planner-${String(Date.now() % 100000)}`;
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?token=e2e#/agents');
  await page.getByRole('button', { name: 'Add an agent' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add an agent' });
  await dialog.getByRole('textbox', { name: /Name/ }).fill('Planner');
  await dialog.getByRole('textbox', { name: /Handle/ }).fill(handle);
  await dialog
    .getByRole('textbox', { name: 'Instructions' })
    .fill('Break big ideas into small tasks.');
  expect((await new AxeBuilder({ page }).include('dialog').analyze()).violations).toEqual([]);
  await dialog.getByRole('button', { name: 'Add' }).click();
  await expect(dialog).toBeHidden();

  const row = page.getByRole('listitem').filter({ hasText: `@${handle}` });
  await expect(row).toBeVisible();
  await row.getByRole('switch', { name: 'Planner answers' }).click();
  await expect(row.getByRole('switch', { name: 'Planner answers' })).not.toBeChecked();

  await row.getByRole('button', { name: 'More for Planner' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page
    .getByRole('dialog', { name: 'Delete Planner?' })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(row).toBeHidden();
});
