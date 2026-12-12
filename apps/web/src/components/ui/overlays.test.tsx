// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Button, Dialog } from './index.ts';

// jsdom has `<dialog>` but not its modal methods. These do what the browser does to `open`; the
// focus trap and the inert page are the browser's, and e2e/overlays.spec.ts checks them.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

afterEach(cleanup);

function Rename({ onOpenChange }: { onOpenChange?: (open: boolean) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        onClick={() => {
          setOpen(true);
        }}
      >
        Rename
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          onOpenChange?.(next);
          setOpen(next);
        }}
        title="Rename TODO"
        description="Shown in the sidebar"
      >
        <input aria-label="Title" />
      </Dialog>
    </>
  );
}

describe('Dialog', () => {
  it('is named by its title and described by its description', () => {
    render(<Rename />);
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    const dialog = screen.getByRole('dialog', { name: 'Rename TODO' });
    expect(dialog.hasAttribute('open')).toBe(true);
    const description = document.getElementById(dialog.getAttribute('aria-describedby') ?? '');
    expect(description?.textContent).toBe('Shown in the sidebar');
  });

  it('renders nothing inside while closed', () => {
    render(<Rename />);
    expect(screen.queryByRole('textbox', { name: 'Title' })).toBeNull();
  });

  it('closes from its close button', () => {
    render(<Rename />);
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('asks its caller before Escape closes it', () => {
    const onOpenChange = vi.fn();
    render(<Rename onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    const dialog = screen.getByRole('dialog');
    const cancel = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('tells its caller when the browser closes it on its own', () => {
    const onOpenChange = vi.fn();
    render(<Rename onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    const dialog = screen.getByRole('dialog');
    dialog.removeAttribute('open');
    dialog.dispatchEvent(new Event('close'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('puts its content before Close, so the first field is focused when it opens', () => {
    render(<Rename />);
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    const close = screen.getByRole('button', { name: 'Close' });
    const title = screen.getByRole('textbox', { name: 'Title' });
    expect(title.compareDocumentPosition(close) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('closes on a press on the scrim, not on its content', () => {
    render(<Rename />);
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    fireEvent.mouseDown(screen.getByRole('textbox', { name: 'Title' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.mouseDown(screen.getByRole('dialog'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
