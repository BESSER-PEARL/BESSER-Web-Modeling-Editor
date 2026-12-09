import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AssistantViewSwitch } from '../AssistantViewSwitch';

describe('AssistantViewSwitch', () => {
  it('marks the view in front and opens or closes the assistant', () => {
    const onChange = vi.fn();
    const { rerender } = render(<AssistantViewSwitch isAssistantOpen={false} onAssistantOpenChange={onChange} />);

    expect(screen.getByRole('group', { name: 'View' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Model' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Describe' })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Describe' }));
    expect(onChange).toHaveBeenLastCalledWith(true);

    rerender(<AssistantViewSwitch isAssistantOpen onAssistantOpenChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Describe' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Model' }));
    expect(onChange).toHaveBeenLastCalledWith(false);
  });
});
