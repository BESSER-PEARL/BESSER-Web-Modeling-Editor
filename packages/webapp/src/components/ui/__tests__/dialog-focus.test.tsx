/**
 * Radix returns the focus to a `DialogTrigger` only. Closing a dialog opened from a menu item or from state left the
 * focus on the page body, and a keyboard user started again at the top of the page.
 */
import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ConfirmDialog } from '../confirm-dialog';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '../dropdown-menu';

const App: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger>File</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onClick={() => setOpen(true)}>Export</DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Import</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem onClick={() => setOpen(true)}>Project file</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>
      <button onClick={() => setConfirming(true)}>Delete</button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>A dialog</DialogTitle>
          <DialogDescription>About it</DialogDescription>
        </DialogContent>
      </Dialog>
      <ConfirmDialog open={confirming} onConfirm={() => {}} onCancel={() => setConfirming(false)} title="Sure?" description="Really" />
    </>
  );
};

const press = (role: string, name: string, key: string) => {
  const element = screen.getByRole(role, { name });
  element.focus();
  fireEvent.keyDown(element, { key });
};
const closeDialog = async () => {
  await waitFor(() => expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement));
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
};

describe('focus after a dialog closes', () => {
  it('goes back to the menu button when a menu item opened the dialog', async () => {
    render(<App />);
    press('button', 'File', 'Enter');
    press('menuitem', 'Export', 'Enter');
    await closeDialog();

    await waitFor(() => expect(screen.getByRole('button', { name: 'File' })).toHaveFocus());
  });

  it('goes back to the menu button from a submenu item', async () => {
    render(<App />);
    press('button', 'File', 'Enter');
    press('menuitem', 'Import', 'ArrowRight');
    press('menuitem', 'Project file', 'Enter');
    await closeDialog();

    await waitFor(() => expect(screen.getByRole('button', { name: 'File' })).toHaveFocus());
  });

  it('goes back to the button that opened a confirmation', async () => {
    render(<App />);
    screen.getByRole('button', { name: 'Delete' }).focus();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await closeDialog();

    await waitFor(() => expect(screen.getByRole('button', { name: 'Delete' })).toHaveFocus());
  });
});
