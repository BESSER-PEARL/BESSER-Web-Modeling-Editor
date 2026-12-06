import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from 'styled-components';
import { SidebarComponent } from '../../../../../../editor/src/main/components/sidebar/sidebar-component';
import { ApollonMode, ApollonView } from '../../../../../../editor/src/main/services/editor/editor-types';


describe('user palette initial width', () => {
  it('updates when the widest preview arrives and preserves a manual resize', () => {
    const props: any = { readonly: false, mode: ApollonMode.Modelling, view: ApollonView.Exporting, diagramType: 'UserDiagram', selected: [], palette: [], changeView: vi.fn(), layout: vi.fn(), translate: (key: string) => key };
    const wrap = (palette: any[]) => <ThemeProvider theme={{ color: { gray: '#aaa', primary: '#000' } }}><SidebarComponent {...props} palette={palette} /></ThemeProvider>;
    const { rerender } = render(wrap([]));
    const palette = document.getElementById('modeling-editor-sidebar')!;
    const item = (width: number, owner?: string) => ({ bounds: { width }, owner });
    rerender(wrap([item(340), item(600, 'child')]));
    expect(palette.style.width).toBe('364px');
    const handle = screen.getByRole('separator');
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(palette.style.width).toBe('380px');
    rerender(wrap([item(500)]));
    expect(palette.style.width).toBe('380px');
  });
});
