// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Badge, Button, IconButton, Tag } from './index.ts';

afterEach(cleanup);

describe('Button', () => {
  it("doesn't submit a form unless asked", () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' }).getAttribute('type')).toBe('button');
  });

  it('keeps an explicit type', () => {
    render(<Button type="submit">Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' }).getAttribute('type')).toBe('submit');
  });
});

describe('IconButton', () => {
  it('is named by its label, for screen readers and as a tooltip', () => {
    render(<IconButton label="Delete">x</IconButton>);
    const button = screen.getByRole('button', { name: 'Delete' });
    expect(button.getAttribute('title')).toBe('Delete');
  });
});

describe('Tag', () => {
  function Toggle() {
    const [selected, setSelected] = useState(false);
    return (
      <Tag
        selected={selected}
        onClick={() => {
          setSelected(!selected);
        }}
      >
        Design
      </Tag>
    );
  }

  it('says whether it is selected', () => {
    render(<Toggle />);
    const tag = screen.getByRole('button', { name: 'Design' });
    expect(tag.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(tag);
    expect(tag.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('Badge', () => {
  it('reads as its label only, with the dot hidden', () => {
    render(
      <Badge tone="info" dot>
        Running
      </Badge>,
    );
    const badge = screen.getByText('Running');
    expect(badge.textContent).toBe('Running');
    expect(badge.querySelector('[aria-hidden]')).not.toBeNull();
  });
});
