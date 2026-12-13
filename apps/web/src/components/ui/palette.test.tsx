// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Palette } from './index.ts';

const fruit = ['Apple', 'Banana', 'Cherry'];
const scrolled = vi.fn();

beforeAll(() => {
  // jsdom lays nothing out, so this only records what would be brought into sight.
  Element.prototype.scrollIntoView = function scrollIntoView(this: Element) {
    scrolled(this.textContent);
  };
});
afterEach(() => {
  cleanup();
  scrolled.mockClear();
});

function show(props: Partial<Parameters<typeof Palette<string>>[0]> = {}) {
  const onPick = vi.fn();
  render(
    <Palette<string>
      label="Fruit"
      listLabel="Fruits"
      placeholder="Type…"
      results={(query) => fruit.filter((name) => name.toLowerCase().includes(query.toLowerCase()))}
      itemKey={(name) => name}
      renderItem={(name) => <span>{name}</span>}
      onPick={onPick}
      empty="Nothing matches."
      {...props}
    />,
  );
  return { onPick, box: screen.getByRole('combobox', { name: 'Fruit' }) };
}

describe('Palette', () => {
  it('moves with the arrows, keeps the highlighted one in sight, and picks with Enter', () => {
    const { onPick, box } = show();
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(screen.getByRole('option', { selected: true }).textContent).toBe('Cherry');
    expect(scrolled).toHaveBeenLastCalledWith('Cherry');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onPick).toHaveBeenCalledWith('Cherry');
  });

  it('picks the first nine with 1–9 while nothing is typed, when numbered', () => {
    const { onPick, box } = show({ numbered: true });
    fireEvent.keyDown(box, { key: '2' });
    expect(onPick).toHaveBeenCalledWith('Banana');
    fireEvent.change(box, { target: { value: 'a' } });
    fireEvent.keyDown(box, { key: '1' });
    expect(onPick).toHaveBeenCalledOnce();
  });

  it('picks with a click', () => {
    const { onPick } = show();
    fireEvent.click(screen.getByRole('option', { name: 'Banana' }));
    expect(onPick).toHaveBeenCalledWith('Banana');
  });

  it('says when nothing matches, and shows a status instead of the list', () => {
    const { box } = show();
    fireEvent.change(box, { target: { value: 'kiwi' } });
    expect(screen.getByText('Nothing matches.')).toBeTruthy();
    expect(box.getAttribute('aria-expanded')).toBe('false');
    cleanup();
    show({ status: 'Loading…' });
    expect(screen.getByText('Loading…')).toBeTruthy();
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});
