import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';

const toastMock = vi.hoisted(() => {
  const fn: any = vi.fn();
  for (const k of ['success', 'error', 'warning', 'info', 'loading', 'dismiss']) fn[k] = vi.fn();
  return fn;
});
vi.mock('react-toastify', () => ({ toast: toastMock }));

import { validateDiagram } from '../validateDiagram';
import { getValidationFindings, setValidationFindings } from '../validationFindings';

// Issue #896: the check's results were plain text with no link to the elements they are about.
// A backend that sends `findings` gets one summary toast that opens the findings panel.
const model = {
  version: '4.0.0',
  type: 'ClassDiagram',
  nodes: [{ id: 'c1', type: 'class', position: { x: 0, y: 0 }, data: { name: 'Book' } }],
  edges: [],
};

const ERROR = { message: "Duplicate attribute name 'title' found in class 'Book'", severity: 'error', elementIds: ['a2', 'c1'] };
const WARNING = { message: "Isolated class: 'Empty' has no attributes", severity: 'warning', elementIds: ['c2'] };
const INFO = { message: "✅ [Book inv a] 'context Book inv a: self.title <> ''x'''", severity: 'info', elementIds: ['k1', 'c1'] };

const shownToasts = () =>
  (['success', 'error', 'warning', 'info'] as const).flatMap((kind) =>
    toastMock[kind].mock.calls.map((call: any[]) => ({ kind, content: call[0], options: call[1] ?? {} })),
  );

const run = async (result: Record<string, unknown>, options?: { onlyProblems?: boolean; generator?: string }) => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => result })));
  return validateDiagram(null, 'D', { ...model }, options);
};

describe('validateDiagram with findings', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    Object.values(toastMock).forEach((f: any) => f.mockClear?.());
    setValidationFindings([]);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('tells the backend which generator is about to run, and nothing for a check on its own', async () => {
    const sent = () => JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string);
    await run({ isValid: true, errors: [], warnings: [] }, { generator: 'python' });
    expect(sent().generator).toBe('python');
    await run({ isValid: true, errors: [], warnings: [] });
    expect(sent()).not.toHaveProperty('generator');
  });

  it('shows one summary toast whose button opens the findings panel', async () => {
    await run({
      isValid: false,
      errors: [ERROR.message],
      warnings: [WARNING.message],
      valid_constraints: [INFO.message],
      findings: [ERROR, WARNING, INFO],
    });

    const toasts = shownToasts();
    expect(toasts).toHaveLength(1);
    expect(toasts[0].kind).toBe('error');
    expect(typeof toasts[0].content).not.toBe('string');
    expect(getValidationFindings()).toEqual({ findings: [ERROR, WARNING, INFO], open: false });

    render(toasts[0].content as ReactElement);
    expect(screen.getByText('The quality check found 1 error, 1 warning.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show details' }));
    expect(getValidationFindings().open).toBe(true);
  });

  it('a result with warnings only raises a warning toast', async () => {
    await run({ isValid: true, errors: [], warnings: [WARNING.message], findings: [WARNING] }, { onlyProblems: true });

    expect(shownToasts().map((t) => t.kind)).toEqual(['warning']);
    expect(getValidationFindings().findings).toEqual([WARNING]);
  });

  it('a valid result keeps the success toast and leaves no findings', async () => {
    await run({ isValid: true, errors: [], warnings: [], valid_constraints: [INFO.message], findings: [INFO] });

    const toasts = shownToasts();
    expect(toasts.map((t) => t.kind)).toEqual(['success']);
    expect(typeof toasts[0].content).toBe('string');
    expect(getValidationFindings().findings).toEqual([]);
  });

  it('a result from an older backend (no findings) keeps the full-text toast', async () => {
    await run({ isValid: false, errors: ['e1'], warnings: [] });

    const toasts = shownToasts();
    expect(toasts).toHaveLength(1);
    expect(toasts[0].content).toContain('e1');
    expect(getValidationFindings().findings).toEqual([]);
  });

  it('a new check drops the findings of the previous one', async () => {
    await run({ isValid: false, errors: [ERROR.message], findings: [ERROR] });
    expect(getValidationFindings().findings).toHaveLength(1);

    await run({ isValid: true, errors: [], warnings: [], findings: [] });

    expect(getValidationFindings().findings).toEqual([]);
  });
});
