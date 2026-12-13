// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { showUnread } from './index.ts';

it('puts the unread count in the title, as today, and leaves it plain at none', () => {
  showUnread(2);
  expect(document.title).toBe('(2) duet-lite');
  showUnread(0);
  expect(document.title).toBe('duet-lite');
});
