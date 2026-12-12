// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Button, Dialog, Menu, MenuItem } from './index.ts';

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

function Actions({ onSelect }: { onSelect: (name: string) => void }) {
  return (
    <Menu trigger={(props) => <Button {...props}>Actions</Button>}>
      <MenuItem
        onSelect={() => {
          onSelect('archive');
        }}
      >
        Archive
      </MenuItem>
      <MenuItem disabled onSelect={() => undefined}>
        Move
      </MenuItem>
      <MenuItem
        onSelect={() => {
          onSelect('delete');
        }}
      >
        Delete
      </MenuItem>
    </Menu>
  );
}

const trigger = () => screen.getByRole('button', { name: 'Actions' });
const item = (name: string) => screen.getByRole('menuitem', { name });

describe('Menu', () => {
  it('says it has a menu, and whether it is open', () => {
    render(<Actions onSelect={vi.fn()} />);
    expect(trigger().getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(trigger());
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('menu').id).toBe(trigger().getAttribute('aria-controls'));
  });

  it('focuses the first item when it opens, and the last after ArrowUp', () => {
    render(<Actions onSelect={vi.fn()} />);
    fireEvent.click(trigger());
    expect(document.activeElement).toBe(item('Archive'));
    fireEvent.keyDown(item('Archive'), { key: 'Escape' });
    fireEvent.keyDown(trigger(), { key: 'ArrowUp' });
    expect(document.activeElement).toBe(item('Delete'));
  });

  it('moves with the arrows, wraps, and skips a disabled item', () => {
    render(<Actions onSelect={vi.fn()} />);
    fireEvent.click(trigger());
    fireEvent.keyDown(item('Archive'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(item('Delete'));
    fireEvent.keyDown(item('Delete'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(item('Archive'));
    fireEvent.keyDown(item('Archive'), { key: 'ArrowUp' });
    expect(document.activeElement).toBe(item('Delete'));
  });

  it('jumps to the item a letter starts', () => {
    render(<Actions onSelect={vi.fn()} />);
    fireEvent.click(trigger());
    fireEvent.keyDown(item('Archive'), { key: 'd' });
    expect(document.activeElement).toBe(item('Delete'));
  });

  it('chooses an item, closes, and puts focus back on its button', () => {
    const onSelect = vi.fn();
    render(<Actions onSelect={onSelect} />);
    fireEvent.click(trigger());
    fireEvent.click(item('Delete'));
    expect(onSelect).toHaveBeenCalledWith('delete');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it("doesn't choose a disabled item", () => {
    const onSelect = vi.fn();
    render(<Actions onSelect={onSelect} />);
    fireEvent.click(trigger());
    fireEvent.click(item('Move'));
    expect(onSelect).not.toHaveBeenCalled();
    expect(item('Move').getAttribute('aria-disabled')).toBe('true');
  });

  it('closes on Escape with focus on its button, and on a press outside', () => {
    render(<Actions onSelect={vi.fn()} />);
    fireEvent.click(trigger());
    fireEvent.keyDown(item('Archive'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger());
    fireEvent.click(trigger());
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('Tab puts focus back on its button first, so the browser moves on from there', () => {
    render(<Actions onSelect={vi.fn()} />);
    fireEvent.click(trigger());
    fireEvent.keyDown(item('Archive'), { key: 'Tab' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it('starts ArrowUp at the last item from a clicked disabled one', () => {
    render(<Actions onSelect={vi.fn()} />);
    fireEvent.click(trigger());
    item('Move').focus();
    fireEvent.keyDown(item('Move'), { key: 'ArrowUp' });
    expect(document.activeElement).toBe(item('Delete'));
  });

  it("keeps Escape to itself, so a page's own Escape doesn't act on it", () => {
    const pageEscape = vi.fn();
    document.addEventListener('keydown', pageEscape);
    render(<Actions onSelect={vi.fn()} />);
    fireEvent.click(trigger());
    fireEvent.keyDown(item('Archive'), { key: 'Escape' });
    document.removeEventListener('keydown', pageEscape);
    expect(pageEscape).not.toHaveBeenCalled();
  });

  it('focuses itself when nothing in it can be chosen, so Escape still closes it', () => {
    render(
      <Menu trigger={(props) => <Button {...props}>Actions</Button>}>
        <MenuItem disabled onSelect={() => undefined}>
          Move
        </MenuItem>
      </Menu>,
    );
    fireEvent.click(trigger());
    expect(document.activeElement).toBe(screen.getByRole('menu'));
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes when the page scrolls, which would leave it behind its button', () => {
    render(<Actions onSelect={vi.fn()} />);
    fireEvent.click(trigger());
    fireEvent.scroll(document);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
