import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-toastify', () => {
  const toast: any = vi.fn();
  for (const k of ['success', 'error', 'warning', 'info', 'loading', 'dismiss']) toast[k] = vi.fn();
  return { toast };
});

import { toast } from 'react-toastify';
import { validateDiagram } from '../validateDiagram';

const model = {
  version: '4.0.0',
  type: 'ClassDiagram',
  nodes: [{ id: 'a', type: 'class', position: { x: 0, y: 0 }, data: { name: 'A' } }],
  edges: [],
  _suppressToasts: true,
};

// The backend reports model errors with a 200; a non-2xx means the check itself
// failed, and the assistant's auto-repair must not ask the agent to fix it.
describe('validateDiagram on a non-2xx response', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('a proxy 502 with an HTML body is a failed check', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 502,
        json: async () => {
          throw new SyntaxError('Unexpected token <');
        },
      }),
    );
    const result: any = await validateDiagram(null, 'P', { ...model });
    expect(result.checkFailed).toBe(true);
  });

  it('a 422 request error is a failed check', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 422, json: async () => ({ detail: [{ msg: 'field required' }] }) }),
    );
    const result: any = await validateDiagram(null, 'P', { ...model });
    expect(result.checkFailed).toBe(true);
  });
});

describe('the message of a check that failed', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.unstubAllGlobals());
  const timeOut = () => vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('Request timed out after 120000ms', 'TimeoutError')));
  const { _suppressToasts, ...shownModel } = model;

  it('leaves a time-out to the caller when the caller asked for no messages', async () => {
    timeOut();
    const result = await validateDiagram(null, 'P', { ...model });
    expect(result.checkFailed).toBe(true);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('says once what to do after a time-out', async () => {
    timeOut();
    await validateDiagram(null, 'P', shownModel);
    expect(vi.mocked(toast.error).mock.calls).toEqual([['The server took too long to answer. Try again in a few minutes.']]);
  });

  it("keeps the server's text under Details", async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({ detail: "'NoneType' object has no attribute 'name'" }) }));
    await validateDiagram(null, 'P', shownModel);
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(vi.mocked(toast.error).mock.calls[0][0]).toMatchObject({
      props: { message: expect.stringMatching(/^Something went wrong on the server/), details: "'NoneType' object has no attribute 'name'" },
    });
  });
});
