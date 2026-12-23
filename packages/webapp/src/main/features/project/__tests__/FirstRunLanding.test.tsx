import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Dialog, DialogContent } from '@/components/ui/dialog';
import i18n from '../../../shared/i18n';
import { FirstRunLanding, type FirstRunLandingExamples } from '../FirstRunLanding';
import { SoftwarePatternType } from '../create-diagram-from-template-modal/software-pattern/software-pattern-types';

const noExamples: FirstRunLandingExamples = { opening: null, onOpen: vi.fn(), onSeeAll: vi.fn() };

const renderLanding = (
  github: {
    connected: boolean;
    username: string | null;
    onConnect: () => void;
    onOpenRepository?: () => void;
  },
  examples = noExamples,
) =>
  render(
    <Dialog open>
      <DialogContent>
        <FirstRunLanding
          onChoose={vi.fn()}
          onMoreOptions={vi.fn()}
          examples={examples}
          github={{ onOpenRepository: vi.fn(), ...github }}
        />
      </DialogContent>
    </Dialog>,
  );

describe('FirstRunLanding GitHub row', () => {
  it('offers to connect GitHub when signed out', () => {
    const onConnect = vi.fn();
    renderLanding({ connected: false, username: null, onConnect });

    expect(screen.getByText('Keep your projects in your own GitHub repositories')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Connect GitHub' }));
    expect(onConnect).toHaveBeenCalledTimes(1);
  });

  it('shows the connected account instead of the button when signed in', () => {
    renderLanding({ connected: true, username: 'octocat', onConnect: vi.fn() });

    expect(screen.getByText('Connected as octocat')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Connect GitHub' })).toBeNull();
  });
});

describe('FirstRunLanding: starting from existing code', () => {
  it.each([
    ['signed out', false],
    ['signed in', true],
  ])('offers to open a repository and says a class diagram is proposed from its code, %s', (_label, connected) => {
    const onOpenRepository = vi.fn();
    renderLanding({ connected, username: connected ? 'octocat' : null, onConnect: vi.fn(), onOpenRepository });

    expect(
      screen.getByText('Already have code? Open a GitHub repository and BESSER proposes a class diagram from its data classes.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open a repository' }));
    expect(onOpenRepository).toHaveBeenCalledTimes(1);
  });
});

describe('FirstRunLanding examples', () => {
  const signedOut = { connected: false, username: null, onConnect: vi.fn() };

  it('opens an example with one click, and offers the others', () => {
    const examples = { opening: null, onOpen: vi.fn(), onSeeAll: vi.fn() };
    renderLanding(signedOut, examples);

    fireEvent.click(screen.getByRole('button', { name: 'Library app' }));
    fireEvent.click(screen.getByRole('button', { name: 'Museum guide' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bug-fixing agents' }));
    expect(examples.onOpen.mock.calls.flat()).toEqual([
      SoftwarePatternType.LIBRARY_FULL_STACK,
      SoftwarePatternType.MUSEUM_AGENT_GUI,
      SoftwarePatternType.MULTI_AGENT_BUG_FIXING,
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'See all' }));
    expect(examples.onSeeAll).toHaveBeenCalledTimes(1);
  });

  it('come after the two choices they are the alternative to', () => {
    renderLanding(signedOut);
    const label = screen.getByText('Or open an example:');
    for (const name of [/Model it/, /Describe it/]) {
      const choice = screen.getByRole('button', { name });
      expect(choice.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('takes no second click while one is opening', () => {
    renderLanding(signedOut, { ...noExamples, opening: SoftwarePatternType.LIBRARY_FULL_STACK });
    for (const name of ['Library app', 'Museum guide', 'Bug-fixing agents', 'See all']) {
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true);
    }
  });
});

describe('FirstRunLanding translations', () => {
  afterEach(async () => {
    await act(() => i18n.changeLanguage('en'));
  });

  it('renders every visible string in English by default', () => {
    renderLanding({ connected: false, username: null, onConnect: vi.fn() });

    expect(screen.getByRole('heading', { name: /How do you want to\s*start\s*\?/ })).toBeTruthy();
    expect(screen.getByText('Welcome to BESSER')).toBeTruthy();
    expect(screen.getByText('Start modelling')).toBeTruthy();
    expect(screen.getByText('Start describing')).toBeTruthy();
    expect(screen.getByText('Free · hosted model')).toBeTruthy();
    expect(screen.getByText('Remember my choice and skip this next time')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'More options' })).toBeTruthy();
  });

  it('follows the selected language, not only on the GitHub row (issue #742)', async () => {
    await act(() => i18n.changeLanguage('ca'));
    renderLanding({ connected: false, username: null, onConnect: vi.fn() });

    expect(screen.getByRole('heading', { name: /Com vols\s*començar\s*\?/ })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Modela-ho' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Descriu-ho' })).toBeTruthy();
    expect(screen.getByText('Comença a modelar')).toBeTruthy();
    expect(screen.getByText('Recorda la meva elecció i omet això la propera vegada')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Més opcions' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Guia de museu' })).toBeTruthy();
    expect(screen.queryByText('Model it')).toBeNull();
    expect(screen.queryByText('More options')).toBeNull();
  });
});
