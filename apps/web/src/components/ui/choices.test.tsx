// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Checkbox, Radio, RadioGroup, Switch } from './index.ts';

afterEach(cleanup);

describe('Checkbox', () => {
  it('toggles from its label', () => {
    render(<Checkbox label="Remind me" />);
    const box = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Remind me' });
    fireEvent.click(screen.getByText('Remind me'));
    expect(box.checked).toBe(true);
  });

  it('sets the indeterminate property, which has no attribute', () => {
    render(<Checkbox label="Every TODO" indeterminate />);
    const box = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Every TODO' });
    expect(box.indeterminate).toBe(true);
  });
});

describe('RadioGroup', () => {
  function Group() {
    const [value, setValue] = useState('draft');
    return (
      <RadioGroup legend="When it finishes" name="end" value={value} onValueChange={setValue}>
        <Radio value="draft" label="Leave a draft" />
        <Radio value="notify" label="Notify me" />
      </RadioGroup>
    );
  }

  it('is a group named by its legend, with one answer on', () => {
    render(<Group />);
    expect(screen.getByRole('group', { name: 'When it finishes' })).toBeTruthy();
    const notify = screen.getByRole<HTMLInputElement>('radio', { name: 'Notify me' });
    fireEvent.click(notify);
    expect(notify.checked).toBe(true);
    expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Leave a draft' }).checked).toBe(
      false,
    );
  });
});

describe('Switch', () => {
  it('is a switch, named by its label', () => {
    render(<Switch label="Notifications" />);
    const toggle = screen.getByRole<HTMLInputElement>('switch', { name: 'Notifications' });
    fireEvent.click(toggle);
    expect(toggle.checked).toBe(true);
  });
});
