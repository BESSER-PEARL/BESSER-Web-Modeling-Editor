/** An empty circuit is not sent to the backend, which could only answer that the diagram is missing. */
import { act, renderHook } from '@testing-library/react';
import { toast } from 'react-toastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createDefaultProject } from '../../../shared/types/project';
import { useGeneratorExecution } from '../useGeneratorExecution';

const generateCode = vi.hoisted(() => vi.fn());
const project = vi.hoisted(() => ({ current: null as any }));

vi.mock('react-router-dom', () => ({ useLocation: () => ({ pathname: '/' }), useNavigate: () => vi.fn() }));
vi.mock('react-toastify', () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() } }));
vi.mock('../../../app/store/hooks', () => ({ useAppDispatch: () => vi.fn(() => ({ unwrap: () => Promise.resolve() })), useAppSelector: vi.fn() }));
vi.mock('../../../app/hooks/useProject', () => ({ useProject: () => ({ currentProject: project.current }) }));
vi.mock('../hooks/useGenerateCode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../hooks/useGenerateCode')>()),
  useGenerateCode: () => generateCode,
}));
vi.mock('../hooks/useDeployLocally', () => ({ useDeployLocally: () => vi.fn() }));

const generateQiskit = async () => {
  const { result } = renderHook(() => useGeneratorExecution(undefined));
  await act(async () => {
    result.current.configState.onQiskitGenerate();
  });
};

describe('useGeneratorExecution Qiskit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    generateCode.mockResolvedValue({ ok: true, filename: 'qiskit_circuit.py' });
    project.current = createDefaultProject('Circuits', '', '');
    project.current.currentDiagramType = 'QuantumCircuitDiagram';
  });

  it('says that the circuit is empty', async () => {
    await generateQiskit();

    expect(generateCode).not.toHaveBeenCalled();
    expect(vi.mocked(toast.error).mock.calls.map(([message]) => message)).toEqual([
      'The circuit is empty. Add a gate, then generate again.',
    ]);
  });

  it('generates a circuit with a gate', async () => {
    project.current.diagrams.QuantumCircuitDiagram[0].model = { cols: [['H']] };
    await generateQiskit();

    expect(generateCode).toHaveBeenCalledTimes(1);
    expect(generateCode.mock.calls[0][1]).toBe('qiskit');
    expect(toast.error).not.toHaveBeenCalled();
  });
});
