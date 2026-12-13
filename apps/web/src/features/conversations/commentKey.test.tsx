// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ToastProvider } from '../../components/ui/index.ts';
import { runCommand } from '../../lib/commands.ts';
import { MessageBox } from './index.ts';

const send = () => Promise.resolve(true);

beforeAll(() => {
  // jsdom lays nothing out, so it has nothing to scroll.
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(cleanup);

describe('C', () => {
  it('goes to the page’s main box, not a thread’s reply box', () => {
    render(
      <ToastProvider>
        <MessageBox send={send} isSending={false} label="New thread" />
        <MessageBox send={send} isSending={false} label="Reply" primary={false} />
      </ToastProvider>,
    );
    expect(runCommand('comment')).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'New thread' }));
  });
});
