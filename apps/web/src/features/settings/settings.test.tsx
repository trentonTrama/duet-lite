// @vitest-environment jsdom
import type { Settings } from '@duet-lite/contract/types';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { fakeApi, findElsewhere, pending, renderPage } from '../../lib/testing.tsx';
import { SettingsPage } from './index.ts';

// Invented, like the spec's examples.
const settings = (over: Partial<Settings> = {}): Settings => ({
  aboutMe: 'I run the events team.',
  isMemoryAutoSaveOn: true,
  calendarSyncMinutes: 60,
  ...over,
});
const forbidden = {
  status: 403,
  body: {
    error: { code: 'forbidden', message: 'Only the duet-lite app can do this.', details: {} },
  },
};

afterEach(cleanup);

const minutesBox = () =>
  screen.findByRole<HTMLInputElement>('textbox', { name: 'Sync a week again after (minutes)' });
const patches = (calls: { method: string; body: unknown }[]) =>
  calls.filter(({ method }) => method === 'PATCH').map(({ body }) => body);

describe('the settings page', () => {
  it('says when it’s loading and when loading fails', async () => {
    fakeApi({ 'GET /api/settings': pending });
    renderPage(SettingsPage, '/settings');
    expect(await screen.findByText('Loading your settings…')).toBeTruthy();
    cleanup();
    fakeApi({ 'GET /api/settings': { status: 500, body: {} } });
    renderPage(SettingsPage, '/settings');
    expect(await screen.findByText('Couldn’t load your settings.')).toBeTruthy();
  });

  it('sends About me to Context & memory, where it is edited', async () => {
    fakeApi({ 'GET /api/settings': { body: settings() } });
    renderPage(SettingsPage, '/settings');
    fireEvent.click(await screen.findByRole('link', { name: 'Edit it in Context & memory' }));
    expect(await findElsewhere('/mem')).toBeTruthy();
  });

  it('offers to write About me when it’s empty', async () => {
    fakeApi({ 'GET /api/settings': { body: settings({ aboutMe: '' }) } });
    renderPage(SettingsPage, '/settings');
    expect(await screen.findByRole('link', { name: 'Write it in Context & memory' })).toBeTruthy();
  });

  it('turns auto-save off', async () => {
    const api = fakeApi({
      'GET /api/settings': { body: settings() },
      'PATCH /api/settings': { body: settings({ isMemoryAutoSaveOn: false }) },
    });
    renderPage(SettingsPage, '/settings');
    const toggle = await screen.findByRole<HTMLInputElement>('switch', {
      name: 'Let Claude save memories as it works',
    });
    fireEvent.click(toggle);
    await waitFor(() => {
      expect(toggle.checked).toBe(false);
    });
    expect(patches(api.calls)).toEqual([{ isMemoryAutoSaveOn: false }]);
  });

  it('saves calendar sync, and 0 turns it off', async () => {
    const api = fakeApi({
      'GET /api/settings': { body: settings() },
      'PATCH /api/settings': { body: settings({ calendarSyncMinutes: 0 }) },
    });
    renderPage(SettingsPage, '/settings');
    const box = await minutesBox();
    expect(box.value).toBe('60');
    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Save' });
    expect(save.disabled).toBe(true);
    fireEvent.change(box, { target: { value: '0' } });
    fireEvent.click(save);
    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(patches(api.calls)).toEqual([{ calendarSyncMinutes: 0 }]);
    expect(box.value).toBe('0');
  });

  it('refuses minutes that aren’t a whole number', async () => {
    const api = fakeApi({ 'GET /api/settings': { body: settings() } });
    renderPage(SettingsPage, '/settings');
    fireEvent.change(await minutesBox(), { target: { value: '1.5' } });
    expect(screen.getByText('A whole number of minutes, 0 or more.')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true);
    expect(patches(api.calls)).toEqual([]);
  });

  it('says to open the app when the page may not change settings', async () => {
    fakeApi({ 'GET /api/settings': { body: settings() }, 'PATCH /api/settings': forbidden });
    renderPage(SettingsPage, '/settings');
    fireEvent.change(await minutesBox(), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Only the duet-lite app can change settings/)).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: 'Let Claude save memories as it works' }));
    await waitFor(() => {
      expect(screen.getAllByText(/Only the duet-lite app can change settings/)).toHaveLength(2);
    });
  });

  it('shows the API’s reason when saving fails', async () => {
    fakeApi({
      'GET /api/settings': { body: settings() },
      'PATCH /api/settings': {
        status: 400,
        body: { error: { code: 'invalid', message: 'That is too long.', details: {} } },
      },
    });
    renderPage(SettingsPage, '/settings');
    fireEvent.change(await minutesBox(), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('That is too long.')).toBeTruthy();
  });

  it('says where the desktop app’s own settings are', async () => {
    fakeApi({ 'GET /api/settings': { body: settings() } });
    renderPage(SettingsPage, '/settings');
    expect(
      await screen.findByText(/in the menu-bar menu of the duet-lite desktop app/),
    ).toBeTruthy();
  });
});
