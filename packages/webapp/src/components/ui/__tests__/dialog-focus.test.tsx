/**
 * Radix returns the focus to a `DialogTrigger` only. Closing a dialog opened from a menu item or from state left the
 * focus on the page body, and a keyboard user started again at the top of the page.
 */
import React, { useEffect, useRef, useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

/**
 * "New Project > Start describing > Create" opens the assistant and focuses its prompt. The closing dialog took the
 * focus back to the File button, and what the user typed went to the menu bar.
 */
describe('focus when the confirmed action moves it', () => {
  const Describe: React.FC = () => {
    const [open, setOpen] = useState(false);
    const [describing, setDescribing] = useState(false);
    const prompt = useRef<HTMLTextAreaElement>(null);
    useEffect(() => {
      if (describing) prompt.current?.focus();
    }, [describing]);
    return (
      <>
        <button onClick={() => setOpen(true)}>File</button>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogTitle>New project</DialogTitle>
            <DialogDescription>About it</DialogDescription>
            <button onClick={() => { setOpen(false); setDescribing(true); }}>Create</button>
          </DialogContent>
        </Dialog>
        <textarea ref={prompt} aria-label="Prompt" />
      </>
    );
  };

  it('stays where the action put it', async () => {
    render(<Describe />);
    screen.getByRole('button', { name: 'File' }).focus();
    fireEvent.click(screen.getByRole('button', { name: 'File' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Create' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // Radix hands the focus back in a timeout after the dialog is gone.
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

    expect(screen.getByRole('textbox', { name: 'Prompt' })).toHaveFocus();
  });
});
