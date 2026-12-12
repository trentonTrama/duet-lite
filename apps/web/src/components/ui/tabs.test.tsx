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

  it('reads a count as a separate word', () => {
    render(<Views />);
    // The hidden " 4" for screen readers, then the pill's "4". e2e/overlays.spec.ts checks the
    // name a browser gives it.
    expect(tab(/Thread/).textContent).toBe('Thread 44');
  });

  it('points a tab at its panel, even one that renders later, and not at one that isn’t there', () => {
    function Late({ loaded }: { loaded: boolean }) {
      return (
        <Tabs value="links" onValueChange={() => undefined}>
          <TabList label="Views">
            <Tab value="links">Links</Tab>
            <Tab value="other">Other</Tab>
          </TabList>
          {loaded && <TabPanel value="links">Links found</TabPanel>}
        </Tabs>
      );
    }
    const { rerender } = render(<Late loaded={false} />);
    expect(tab(/Links/).hasAttribute('aria-controls')).toBe(false);
    rerender(<Late loaded />);
    expect(tab(/Links/).getAttribute('aria-controls')).toBe(screen.getByRole('tabpanel').id);
  });

  it('keeps the list reachable when no enabled tab is selected', () => {
    render(
      <Tabs value="approvals" onValueChange={() => undefined}>
        <TabList label="Views">
          <Tab value="thread" disabled>
            Thread
          </Tab>
          <Tab value="links">Links</Tab>
        </TabList>
      </Tabs>,
    );
    expect(tab(/Links/).tabIndex).toBe(0);
    expect(tab(/Thread/).tabIndex).toBe(-1);
  });

  it('gives values that differ only in punctuation their own ids', () => {
    render(
      <Tabs value="q&a" onValueChange={() => undefined}>
        <TabList label="Views">
          <Tab value="q&a">One</Tab>
          <Tab value="q_a">Two</Tab>
        </TabList>
      </Tabs>,
    );
    expect(tab(/One/).id).not.toBe(tab(/Two/).id);
  });
});
