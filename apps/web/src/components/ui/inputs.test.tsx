// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Field, Input, Select, Textarea } from './index.ts';

afterEach(cleanup);

// The text a control's aria-describedby points at.
const description = (element: HTMLElement) =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent)
    .join(' ');

describe('Field', () => {
  it('names its control and describes it with the hint', () => {
    render(
      <Field label="Title" hint="Shown in the sidebar">
        <Input />
      </Field>,
    );
    const input = screen.getByLabelText('Title');
    expect(description(input)).toBe('Shown in the sidebar');
    expect(input.getAttribute('aria-invalid')).toBeNull();
  });

  it('marks its control invalid and describes it with the error, in place of the hint', () => {
    render(
      <Field label="Folder" hint="Where Claude works" error="That folder doesn’t exist">
        <Textarea />
      </Field>,
    );
    const textarea = screen.getByLabelText('Folder');
    expect(textarea.getAttribute('aria-invalid')).toBe('true');
    expect(description(textarea)).toBe('That folder doesn’t exist');
    expect(screen.queryByText('Where Claude works')).toBeNull();
  });

  it('makes its control required, and keeps the star out of the name', () => {
    render(
      <Field label="Title" required>
        <Select>
          <option>One</option>
        </Select>
      </Field>,
    );
    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Title' });
    expect(select.required).toBe(true);
  });

  it('keeps a description the control brings itself', () => {
    render(
      <>
        <p id="extra">Saved as you type</p>
        <Field label="Title" hint="Shown in the sidebar">
          <Input aria-describedby="extra" />
        </Field>
      </>,
    );
    expect(description(screen.getByLabelText('Title'))).toBe(
      'Shown in the sidebar Saved as you type',
    );
  });
});

describe('Input', () => {
  it('hides its icon from screen readers, since the label names it', () => {
    render(<Input aria-label="Search" leading={<svg data-testid="icon" />} />);
    expect(screen.getByTestId('icon').parentElement?.getAttribute('aria-hidden')).toBe('true');
  });
});
