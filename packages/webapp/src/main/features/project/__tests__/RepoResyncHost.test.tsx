import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setPendingRepoResync } from '../../../shared/services/github/pendingRepoResync';
import { RepoResyncHost } from '../RepoResyncHost';

let openProject: { id: string } | null = { id: 'p-1' };
vi.mock('../../../app/store/hooks', () => ({ useAppSelector: () => openProject }));
vi.mock('../../../app/store/workspaceSlice', () => ({ selectProject: () => openProject }));
vi.mock('../ReSyncDialog', () => ({
  ReSyncDialog: ({ read, onOpenChange }: { read: { fileName: string }; onOpenChange: (open: boolean) => void }) => (
    <button data-testid="review" onClick={() => onOpenChange(false)}>{read.fileName}</button>
  ),
}));

const pending = (projectId: string) => ({ projectId, fileName: 'shop.sql', recordTrace: false, response: {} as never });

afterEach(() => {
  act(() => setPendingRepoResync(null));
  openProject = { id: 'p-1' };
});

describe('RepoResyncHost', () => {
  it('shows nothing until a merge waits', () => {
    const { container } = render(<RepoResyncHost />);
    expect(container.innerHTML).toBe('');
  });

  it('opens the review once the project the merge was computed for is the open one, and closes it for good', () => {
    openProject = { id: 'other' };
    const { rerender } = render(<RepoResyncHost />);
    act(() => setPendingRepoResync(pending('p-1')));
    expect(screen.queryByTestId('review')).toBeNull();
    openProject = { id: 'p-1' };
    rerender(<RepoResyncHost />);
    expect(screen.getByTestId('review')).toHaveTextContent('shop.sql');
    act(() => screen.getByTestId('review').click());
    expect(screen.queryByTestId('review')).toBeNull();
  });
});
