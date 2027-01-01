/**
 * The run card speaks the user's language: every text it shows comes from the locale files, except what the
 * run itself sent (its sentences, file names, model names). The test language marks each locale text with
 * brackets, so a text written into the card is the one that stands outside them.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import en from '../../../../../../i18n/en/webapp.json';
import i18n from '@/main/shared/i18n';
import type { SpecDrivenMessageState, SpecDrivenVerificationItemView } from '@/main/features/spec-driven/types';
import { SPEC_DRIVEN_PHASE_LABELS } from '@/main/features/spec-driven/state/specDrivenSlice';
import { ChatMessage } from '../chat-message';

const mark = (value: unknown): unknown =>
  typeof value === 'string'
    ? `⟦${value}⟧`
    : Object.fromEntries(Object.entries(value as object).map(([key, inner]) => [key, mark(inner)]));

beforeAll(async () => {
  i18n.addResourceBundle('fr', 'translation', mark(en), true, true);
  await i18n.changeLanguage('fr');
});
afterEach(cleanup);
afterAll(async () => {
  await i18n.changeLanguage('en');
  i18n.removeResourceBundle('fr', 'translation');
});

// What a run sends is written in capitals here, so it is not mistaken for a text of the card.
const item = (id: string): SpecDrivenVerificationItemView => ({ kind: 'requirement', id, what: 'WHAT', how: 'HOW', why: 'WHY' });
const phase = (name: keyof typeof SPEC_DRIVEN_PHASE_LABELS) => ({
  phase: name,
  label: SPEC_DRIVEN_PHASE_LABELS[name],
  message: SPEC_DRIVEN_PHASE_LABELS[name],
  toolCalls: [],
});
const done: SpecDrivenMessageState = {
  runId: 'F'.repeat(32),
  phases: [
    phase('select'), phase('generate'), phase('gap'), phase('customize'), phase('validate'),
    { phase: 'working', label: 'Working', message: '', toolCalls: [] },
    {
      phase: 'model',
      label: 'Switched to NEXT-MODEL',
      message: 'The primary model was unavailable.',
      modelSwitch: { model: 'NEXT-MODEL', reason: 'primary_unavailable' },
      toolCalls: [],
    },
  ],
  warnings: [],
  text: '',
  status: 'done',
  fileName: 'APP.ZIP',
  isZip: true,
  needsDownload: true,
  fileCount: 12,
  detPct: 60,
  modPct: 25,
  aiPct: 15,
  costUsd: 0.4,
  tokenUsage: { input: 1200, output: 300, cacheRead: 9000, total: 10500 },
  verification: {
    verified: [item('A')], foundInCode: [item('B')], notVerified: [item('C')], shippedUnenforced: [], failed: [item('D')],
    counts: { verified: 1, foundInCode: 1, notVerified: 3, shippedUnenforced: 0, failed: 1 },
  },
};
const unenforced = {
  ...done.verification!,
  foundInCode: undefined,
  shippedUnenforced: [item('E')],
  counts: { verified: 1, notVerified: 3, shippedUnenforced: 2 },
};

/** Texts, tooltips and labels of the card with nothing of the locale files and nothing the run sent left in them. */
function writtenIntoTheCard(root: HTMLElement): string[] {
  const texts: string[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) texts.push(walker.currentNode.textContent ?? '');
  root.querySelectorAll('[title], [aria-label], [placeholder]').forEach((element) => {
    for (const name of ['title', 'aria-label', 'placeholder']) texts.push(element.getAttribute(name) ?? '');
  });
  return texts
    .map((text) => {
      let rest = text;
      while (/⟦[^⟦⟧]*⟧/.test(rest)) rest = rest.replace(/⟦[^⟦⟧]*⟧/g, '');
      // A name, the same in every language.
      return rest.replaceAll('Spec-Driven Agent', '').trim();
    })
    // Two small letters in a row are a word; units such as "s", "m" and "k" are not.
    .filter((text) => /\p{Ll}{2,}/u.test(text));
}

const states: Record<string, SpecDrivenMessageState> = {
  'before its first event': { phases: [], warnings: [], text: '', status: 'running' },
  'at work': { ...done, status: 'running', fileName: undefined, needsDownload: undefined, verification: undefined },
  ready: done,
  'built without a model': { ...done, phases: [], costUsd: 0, detPct: 100, tokenUsage: undefined, generatorUsed: 'DJANGO' },
  incomplete: { ...done, incomplete: true, incompleteReason: 'REASON' },
  'not verified': { ...done, unverified: true, unverifiedReason: 'REASON' },
  'an edit not verified': { ...done, runMode: 'modify', unverified: true },
  'with blockers': { ...done, blockerCount: 2, unresolvedBlockerCount: 2, notConfirmedCount: 1 },
  'an edit with blockers': { ...done, runMode: 'modify', blockerCount: 1, unresolvedBlockerCount: 1 },
  'with rules not enforced': { ...done, verification: unenforced },
  'from an older server': { ...done, blockerCount: 2 },
  failed: { ...done, status: 'error', fileName: undefined, needsDownload: undefined },
};

describe('the language of the run card', () => {
  it.each(Object.entries(states))('writes no text of its own into a card %s', (_name, specDriven) => {
    const { container } = render(
      <ChatMessage id="m1" role="assistant" content="" specDriven={specDriven} isStreaming={false} />,
    );
    expect(writtenIntoTheCard(container)).toEqual([]);
    // Then with everything that opens opened: once each, as some of them are inside another.
    const opened = new Set<string>();
    for (;;) {
      const closed = screen.queryAllByRole('button').find((button) =>
        button.getAttribute('aria-expanded') === 'false' && !opened.has(button.outerHTML));
      if (!closed) break;
      opened.add(closed.outerHTML);
      fireEvent.click(closed);
    }
    expect(writtenIntoTheCard(container)).toEqual([]);
  });

  it('names the step in the user\'s language and keeps a name only the server knows', () => {
    render(
      <ChatMessage
        id="m1"
        role="assistant"
        content=""
        isStreaming={false}
        specDriven={{
          ...done,
          status: 'running',
          fileName: undefined,
          phases: [phase('customize'), { phase: 'gap', label: 'Choosing the framework', message: '', toolCalls: [] }],
        }}
      />,
    );
    expect(screen.getByText('⟦Customising output⟧')).toBeTruthy();
    expect(screen.getByText('Choosing the framework')).toBeTruthy();
  });
});
