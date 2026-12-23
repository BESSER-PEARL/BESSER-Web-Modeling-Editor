/**
 * Closing a dialog or menu with the mouse hands the focus back to its button, and the button's tooltip then stayed
 * open until the focus moved on. Only a focus the browser shows (`:focus-visible`) opens it.
 */
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../tooltip';

/** jsdom does not track the input device, so each test says what the browser would answer. */
const focusFile = (focusVisible: boolean) => {
  const file = screen.getByRole('button', { name: 'File' });
  const matches = file.matches.bind(file);
  vi.spyOn(file, 'matches').mockImplementation((selector) => (selector === ':focus-visible' ? focusVisible : matches(selector)));
  act(() => file.focus());
};

describe('tooltip of a focused button', () => {
  const onFocus = vi.fn();
  const App = () => (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger onFocus={onFocus}>File</TooltipTrigger>
        <TooltipContent>File menu</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
  afterEach(() => onFocus.mockClear());

  it('stays closed when the focus comes back after a mouse click', () => {
    render(<App />);
    focusFile(false);

    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('opens on keyboard focus', () => {
    render(<App />);
    focusFile(true);

    expect(screen.getByRole('tooltip')).toHaveTextContent('File menu');
    fireEvent.blur(screen.getByRole('button', { name: 'File' }));
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
