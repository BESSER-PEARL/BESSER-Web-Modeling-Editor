/**
 * The backend's `failure` (BESSER `ValidationResponse.failure`) says a check could not run to
 * the end; it is the same `failure` the editor sets when the request itself fails. Callers
 * test `failure !== undefined`, so the `null` the backend sends for a check that ran must not
 * reach them as a value.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-toastify', () => ({
  toast: {
    info: vi.fn(),
    loading: vi.fn(),
    update: vi.fn(),
    dismiss: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    success: vi.fn(),
  },
}));
vi.mock('../../../api/validation', () => ({ postValidateDiagram: vi.fn() }));

import { postValidateDiagram } from '../../../api/validation';
import { validateDiagram } from '../validateDiagram';

const MODEL = {
  type: 'ClassDiagram',
  nodes: [{ id: 'c', type: 'class', position: { x: 0, y: 0 }, data: { name: 'Book' } }],
  edges: [],
};
const RESPONSE = {
  isValid: true,
  errors: [],
  warnings: [],
  message: 'Diagram is valid',
  valid_constraints: [],
  invalid_constraints: [],
  ocl_message: '',
  missing_user_name_fields: [],
  contract_warnings: [],
  failure: null,
};

const validate = () => validateDiagram(null, 'Diagram', { ...MODEL, _suppressToasts: true });

describe('validateDiagram and the backend failure', () => {
  it('leaves `failure` out when the backend checked the diagram to the end', async () => {
    vi.mocked(postValidateDiagram).mockResolvedValueOnce(RESPONSE as any);

    const result = await validate();

    expect(result.isValid).toBe(true);
    expect('failure' in result).toBe(false);
  });

  it('returns the backend failure code when a check could not run to the end', async () => {
    vi.mocked(postValidateDiagram).mockResolvedValueOnce({ ...RESPONSE, failure: 'timeout' } as any);

    const result = await validate();

    expect(result.failure).toBe('timeout');
  });
});
