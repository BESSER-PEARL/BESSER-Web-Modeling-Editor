import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Popover, PopoverContent, PopoverTrigger } from '../popover';
import { ScrollArea } from '../scroll-area';
import { Sheet, SheetContent, SheetTitle } from '../sheet';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '../command';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '../context-menu';

describe('Popover', () => {
  it('opens from its trigger on the popover surface', () => {
    render(
      <Popover>
        <PopoverTrigger>Filters</PopoverTrigger>
        <PopoverContent>Panel body</PopoverContent>
      </Popover>,
    );
    expect(screen.queryByText('Panel body')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    const content = screen.getByRole('dialog');
    expect(content).toHaveTextContent('Panel body');
    expect(content.className).toContain('bg-popover');
  });
});

describe('ScrollArea', () => {
  it('renders its children in a viewport and keeps className on the root', () => {
    const { container } = render(<ScrollArea className="h-40">Long list</ScrollArea>);
    expect(screen.getByText('Long list')).toBeInTheDocument();
    expect(container.firstElementChild).toHaveClass('h-40', 'overflow-hidden');
  });
});

describe('Sheet', () => {
  it('slides in from the requested side with a labelled close button first', () => {
    const onOpenChange = vi.fn();
    render(
      <Sheet open onOpenChange={onOpenChange}>
        <SheetContent side="left" closeLabel="Close navigation" aria-describedby={undefined}>
          <SheetTitle>Navigation</SheetTitle>
          <button type="button">First link</button>
        </SheetContent>
      </Sheet>,
    );
    const sheet = screen.getByRole('dialog', { name: 'Navigation' });
    expect(sheet.className).toContain('slide-in-from-left');
    const close = screen.getByRole('button', { name: 'Close navigation' });
    expect(sheet.querySelector('button')).toBe(close);
    fireEvent.click(close);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('leaves the close button out when closeLabel is null', () => {
    render(
      <Sheet open>
        <SheetContent closeLabel={null} aria-describedby={undefined}>
          <SheetTitle>Details</SheetTitle>
        </SheetContent>
      </Sheet>,
    );
    expect(screen.getByRole('dialog').className).toContain('slide-in-from-right');
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('Command', () => {
  // cmdk measures its list and scrolls the active item into view; jsdom has neither.
  beforeAll(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it('filters its items by the typed query', () => {
    const onSelect = vi.fn();
    render(
      <Command>
        <CommandInput placeholder="Search diagrams" />
        <CommandList>
          <CommandEmpty>No match</CommandEmpty>
          <CommandGroup heading="Diagrams">
            <CommandItem onSelect={onSelect}>Class Diagram</CommandItem>
            <CommandItem>State Machine</CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>,
    );
    fireEvent.change(screen.getByPlaceholderText('Search diagrams'), { target: { value: 'class' } });
    expect(screen.getByText('Class Diagram')).toBeInTheDocument();
    expect(screen.queryByText('State Machine')).toBeNull();
    fireEvent.click(screen.getByText('Class Diagram'));
    expect(onSelect).toHaveBeenCalledWith('Class Diagram');

    fireEvent.change(screen.getByPlaceholderText('Search diagrams'), { target: { value: 'zzz' } });
    expect(screen.getByText('No match')).toBeInTheDocument();
  });
});

describe('ContextMenu', () => {
  it('opens on a right click with the dropdown styling', () => {
    const onSelect = vi.fn();
    render(
      <ContextMenu>
        <ContextMenuTrigger>Canvas</ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem onSelect={onSelect}>Delete</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>,
    );
    fireEvent.contextMenu(screen.getByText('Canvas'));
    const menu = screen.getByRole('menu');
    expect(menu.className).toContain('bg-popover');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(onSelect).toHaveBeenCalled();
  });
});
