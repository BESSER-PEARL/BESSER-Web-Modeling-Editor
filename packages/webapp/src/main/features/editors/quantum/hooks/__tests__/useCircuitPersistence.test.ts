/* @vitest-environment jsdom */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { track } from '../../../../../shared/services/analytics/events';
import { ProjectStorageRepository } from '../../../../../shared/services/storage/ProjectStorageRepository';
import { useCircuitPersistence } from '../useCircuitPersistence';

vi.mock('../../../../../shared/services/analytics/events', () => ({ track: vi.fn(), trackFailure: vi.fn() }));
vi.mock('../../../../../shared/services/storage/ProjectStorageRepository', () => ({
  ProjectStorageRepository: { loadProject: vi.fn(), getCurrentProject: vi.fn(), updateDiagram: vi.fn() },
}));
vi.mock('../../../../../shared/traceability/traceStore', () => ({ recordDiagramUpdate: vi.fn() }));

describe('useCircuitPersistence', () => {
  // develop reported this save as failed (updateDiagram returned false); the slot guard must too.
  it('reports a save failure when the project has no quantum circuit slot', () => {
    vi.mocked(ProjectStorageRepository.loadProject).mockReturnValue({
      id: 'p1',
      diagrams: { QuantumCircuitDiagram: [] },
      currentDiagramIndices: { QuantumCircuitDiagram: 0 },
    } as never);
    const { result } = renderHook(() => useCircuitPersistence({ id: 'p1' } as never, { autoSaveIntervalMs: 1e9 }));

    act(() => result.current.saveCircuit({ columns: [], qubitCount: 1 } as never));

    expect(result.current.saveStatus).toBe('error');
    expect(ProjectStorageRepository.updateDiagram).not.toHaveBeenCalled();
    expect(track).toHaveBeenCalledWith('editor_action_failed', {
      editor: 'quantum',
      action: 'save',
      reason: 'storage',
    });
  });
});
