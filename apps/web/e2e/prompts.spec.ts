import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Against the mock, whose answers are the spec's examples: prompts 1 to 3.

test('lists the prompts, and one opens in the form to edit', async ({ page }) => {
  await page.goto('/?token=e2e#/prompts');
  const list = page.getByRole('list', { name: 'Prompts' });
  await expect(list.getByRole('listitem').first()).toContainText('new TODO · asks first');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await list
    .getByRole('button', { name: /^Edit / })
    .first()
    .click();
  const form = page.getByRole('dialog');
  // Done fading in, or axe measures colors half-way.
  await expect(form).toHaveCSS('opacity', '1');
  await expect(form.getByRole('textbox', { name: /Prompt for Claude/ })).not.toBeEmpty();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved')).toBeVisible();
});

test('a new prompt is made from the form', async ({ page }) => {
  await page.goto('/?token=e2e#/prompts');
  await page.getByRole('button', { name: 'New prompt' }).click();
  const form = page.getByRole('dialog', { name: 'New prompt' });
  await form.getByRole('textbox', { name: /Button label/ }).fill('Weekly recap');
  await form.getByRole('textbox', { name: /Prompt for Claude/ }).fill('Sum up my week.');
  await form.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByText('Prompt created')).toBeVisible();
  await expect(form).toBeHidden();
});

test('a project’s prompt asks first, then opens the TODO it made', async ({ page }) => {
  await page.goto('/?token=e2e#/p/3');
  const prompts = page.getByRole('group', { name: 'Prompts' });
  await prompts.getByRole('button', { name: /After a meeting/ }).click();
  const ask = page.getByRole('dialog');
  await expect(ask).toHaveCSS('opacity', '1');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await ask.getByRole('textbox').fill('The board review');
  await ask.getByRole('button', { name: /Run/ }).click();
  // Which TODO depends on the mock's answer.
  await expect(page).toHaveURL(/#\/t\/\d+$/);
});

test('A opens the palette from anywhere, and Escape closes it', async ({ page }) => {
  await page.goto('/#/p');
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.keyboard.press('a');
  const palette = page.getByRole('dialog', { name: 'Run a prompt' });
  await expect(palette.getByRole('combobox', { name: 'Prompt' })).toBeFocused();
  await expect(palette.getByRole('option')).not.toHaveCount(0);
  await expect(palette).toHaveCSS('opacity', '1');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();
});
