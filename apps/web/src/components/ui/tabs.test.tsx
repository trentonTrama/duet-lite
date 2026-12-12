// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Tab, TabList, TabPanel, Tabs } from './index.ts';

afterEach(cleanup);

function Views({ onChange }: { onChange?: (value: string) => void }) {
  const [view, setView] = useState('thread');
  return (
    <Tabs
      value={view}
      onValueChange={(next) => {
        onChange?.(next);
        setView(next);
      }}
    >
      <TabList label="TODO views">
        <Tab value="thread" count={4}>
          Thread
        </Tab>
        <Tab value="artifacts">Artifacts</Tab>
        <Tab value="links">Links</Tab>
      </TabList>
      <TabPanel value="thread">Messages</TabPanel>
      <TabPanel value="artifacts">Files</TabPanel>
      <TabPanel value="links">Links found</TabPanel>
    </Tabs>
  );
}

const tab = (name: RegExp) => screen.getByRole('tab', { name });

describe('Tabs', () => {
  it('shows the selected tab’s panel, named by its tab', () => {
    render(<Views />);
    expect(tab(/Thread/).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel', { name: /Thread/ }).textContent).toBe('Messages');
    expect(screen.queryByText('Files')).toBeNull();
  });

  it('is one stop for Tab: only the selected tab is focusable', () => {
    render(<Views />);
    expect(tab(/Thread/).tabIndex).toBe(0);
    expect(tab(/Artifacts/).tabIndex).toBe(-1);
  });

  it('selects with a click and with the arrows, wrapping, and Home and End', () => {
    const onChange = vi.fn();
    render(<Views onChange={onChange} />);
    fireEvent.click(tab(/Links/));
    expect(screen.getByRole('tabpanel').textContent).toBe('Links found');
    tab(/Links/).focus();
    fireEvent.keyDown(tab(/Links/), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tab(/Thread/));
    expect(tab(/Thread/).getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tab(/Thread/), { key: 'End' });
    expect(onChange).toHaveBeenLastCalledWith('links');
    fireEvent.keyDown(tab(/Links/), { key: 'Home' });
    expect(onChange).toHaveBeenLastCalledWith('thread');
  });

  it('shows a count beside the label', () => {
    render(<Views />);
    expect(tab(/Thread/).textContent).toBe('Thread4');
  });

  it('points a tab at its panel, and not at one that isn’t there', () => {
    render(
      <>
        <Views />
        <Tabs value="day" onValueChange={() => undefined} variant="pills">
          <TabList label="Range">
            <Tab value="day">Day</Tab>
          </TabList>
        </Tabs>
      </>,
    );
    expect(tab(/Thread/).getAttribute('aria-controls')).toBe(screen.getByRole('tabpanel').id);
    expect(tab(/Day/).hasAttribute('aria-controls')).toBe(false);
  });
});
