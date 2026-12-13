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

test('no mic where the browser has no speech recognition, as in Firefox', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { webkitSpeechRecognition: undefined, SpeechRecognition: undefined });
  });
  await page.goto('/#/conversations/5');
  await page.getByRole('textbox', { name: 'Message' }).waitFor();
  await expect(page.getByRole('button', { name: /Dictate/ })).toHaveCount(0);
});
