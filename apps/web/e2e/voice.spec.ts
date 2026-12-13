import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// The browser's speech recognition, replaced by one that "hears" a sentence as soon as it starts,
// so the test doesn't need a microphone.
const fakeSpeech = () => {
  class FakeSpeech {
    onresult: ((event: unknown) => void) | null = null;
    onerror = null;
    onend: (() => void) | null = null;
    start() {
      setTimeout(() => {
        const result = Object.assign([{ transcript: 'Book the lake house' }], { isFinal: true });
        this.onresult?.({ resultIndex: 0, results: [result] });
      }, 50);
    }
    stop() {
      this.onend?.();
    }
  }
  Object.assign(window, { webkitSpeechRecognition: FakeSpeech, SpeechRecognition: FakeSpeech });
};

test('the mic dictates into a conversation’s box, and stops on a second click', async ({
  page,
}) => {
  await page.addInitScript(fakeSpeech);
  await page.goto('/#/conversations/5');
  const box = page.getByRole('textbox', { name: 'Message' });
  await box.waitFor();
  // Named Dictate, then Stop dictating while it listens.
  const mic = page.getByRole('button', { name: /^(Dictate|Stop dictating)$/ });
  await mic.click();
  await expect(box).toBeFocused();
  await expect(box).toHaveValue('Book the lake house');
  await expect(mic).toHaveAttribute('aria-pressed', 'true');
  expect((await new AxeBuilder({ page }).include('main').analyze()).violations).toEqual([]);
  await expect(mic).toHaveAccessibleName('Stop dictating');
  await mic.click();
  await expect(mic).toHaveAttribute('aria-pressed', 'false');
});

test('an "ask first" box takes voice too', async ({ page }) => {
  await page.addInitScript(fakeSpeech);
  await page.goto('/#/p/3');
  await page
    .getByRole('group', { name: 'Prompts' })
    .getByRole('button', { name: /After a meeting/ })
    .click();
  const ask = page.getByRole('dialog');
  await ask.getByRole('button', { name: 'Dictate' }).click();
  await expect(ask.getByRole('textbox')).toHaveValue('Book the lake house');
});

test('no mic where the browser has no speech recognition, as in Firefox', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { webkitSpeechRecognition: undefined, SpeechRecognition: undefined });
  });
  await page.goto('/#/conversations/5');
  await page.getByRole('textbox', { name: 'Message' }).waitFor();
  await expect(page.getByRole('button', { name: /Dictate/ })).toHaveCount(0);
});

test('V starts a new TODO by voice, dictating into its description', async ({ page }) => {
  await page.addInitScript(fakeSpeech);
  await page.goto('/#/c');
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.keyboard.press('v');
  const form = page.getByRole('dialog', { name: 'New TODO' });
  await expect(form.getByRole('textbox', { name: 'Description' })).toHaveValue(
    'Book the lake house',
  );
  await expect(form.getByRole('button', { name: 'Listening…' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // The New TODO button afterwards opens a form that isn't listening.
  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();
  await page.getByRole('button', { name: 'New TODO' }).click();
  await expect(form.getByRole('button', { name: 'Dictate' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(form.getByRole('textbox', { name: 'Description' })).toHaveValue('');
});

test('wrap-up notes and an open question’s answer take voice too', async ({ page }) => {
  await page.addInitScript(fakeSpeech);
  await page.goto('/#/t/12');
  const question = page.getByRole('textbox', { name: /^Answer: / }).first();
  await question.waitFor();
  await question.locator('..').getByRole('button', { name: 'Dictate' }).click();
  await expect(question).toHaveValue('Book the lake house');

  await page.getByRole('combobox', { name: 'Status' }).selectOption('done');
  const wrapUp = page.getByRole('dialog', { name: /^Wrap up #12/ });
  await wrapUp.getByRole('button', { name: 'Dictate' }).click();
  await expect(wrapUp.getByRole('textbox', { name: 'Final notes' })).toHaveValue(
    'Book the lake house',
  );
  expect((await new AxeBuilder({ page }).include('dialog').analyze()).violations).toEqual([]);
});
