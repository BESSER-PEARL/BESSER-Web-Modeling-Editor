import { useState, useRef, useEffect, useCallback } from 'react';
import { Circuit } from '../types';
import { serializeCircuit, deserializeCircuit } from '../utils';
import { ProjectStorageRepository } from '../../../../shared/services/storage/ProjectStorageRepository';
import { track, trackFailure } from '../../../../shared/services/analytics/events';
import { QuantumCircuitData, isQuantumCircuitData, BesserProject, getActiveDiagram } from '../../../../shared/types/project';
import { recordDiagramUpdate } from '../../../../shared/traceability/traceStore';

export type SaveStatus = 'saved' | 'saving' | 'error';

interface UseCircuitPersistenceOptions {
    debounceMs?: number;
    autoSaveIntervalMs?: number;
}

interface UseCircuitPersistenceReturn {
    saveStatus: SaveStatus;
    saveCircuit: (circuit: Circuit) => void;
    loadCircuit: () => Circuit;
    /** The stored circuit when something else than this editor changed it (a template, the assistant, another tab). */
    loadExternalChange: () => Circuit | null;
}

/**
 * Two circuits with the same snapshot are the same circuit; gate ids differ on every load. Taken in the form
 * storage gives back: loading fills in the initial states that a wire added by a gate does not have yet.
 */
const snapshot = (circuit: Circuit): string =>
    JSON.stringify(serializeCircuit(deserializeCircuit(serializeCircuit(circuit))));

/**
 * Custom hook to handle circuit persistence (load/save to project storage)
 */
export function useCircuitPersistence(
    currentProject?: BesserProject | null,
    options: UseCircuitPersistenceOptions = {}
): UseCircuitPersistenceReturn {
    const {
        debounceMs = 1000,
        autoSaveIntervalMs = 30000,
    } = options;

    const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
    // The diagram this editor shows and the snapshot storage holds of it, as of the last load or save.
    const diagramIdRef = useRef<string | undefined>(undefined);
    const storedSnapshotRef = useRef<string | null>(null);

    const saveCircuit = useCallback((circuitData: Circuit) => {
        try {
            const circuitSnapshot = snapshot(circuitData);
            if (circuitSnapshot === storedSnapshotRef.current) return;

            setSaveStatus('saving');
            const project = currentProject?.id
                ? ProjectStorageRepository.loadProject(currentProject.id)
                : ProjectStorageRepository.getCurrentProject();

            if (!project) {
                console.error('[saveCircuit] No project found');
                setSaveStatus('error');
                track('editor_action_failed', { editor: 'quantum', action: 'save', reason: 'no_project' });
                return;
            }

            // The editor's own diagram, not the active one: the user may be on another tab already.
            const diagrams = project.diagrams.QuantumCircuitDiagram;
            const diagramId = diagramIdRef.current;
            const diagramIndex = diagramId
                ? diagrams.findIndex((diagram) => diagram.id === diagramId)
                : project.currentDiagramIndices.QuantumCircuitDiagram;
            if (diagramIndex === -1) {
                setSaveStatus('saved'); // the diagram was deleted or replaced: nothing to save to
                return;
            }

            const activeDiagram = diagrams[diagramIndex];
            if (!activeDiagram) {
                console.error('[saveCircuit] No active QuantumCircuitDiagram slot found');
                setSaveStatus('error');
                track('editor_action_failed', { editor: 'quantum', action: 'save', reason: 'storage' });
                return;
            }

            // Serialize to Quirk format for compact storage
            const quirkData = serializeCircuit(circuitData);

            // console.log('[saveCircuit] Saving circuit with', circuitData.columns.length, 'columns');
            // console.log('[saveCircuit] gateMetadata keys:', Object.keys(quirkData.gateMetadata || {}));

            const quantumData: QuantumCircuitData = {
                ...quirkData,
                version: '1.0.0'
            };

            const previous = activeDiagram;
            const saved = {
                ...previous,
                model: quantumData,
                lastUpdate: new Date().toISOString(),
            };
            const updated = ProjectStorageRepository.updateDiagram(
                project.id,
                'QuantumCircuitDiagram',
                saved,
                diagramIndex,
            );

            if (updated) {
                storedSnapshotRef.current = circuitSnapshot;
                // The circuit editor saves straight to storage: its edits are recorded here.
                recordDiagramUpdate(project, 'QuantumCircuitDiagram', { ...previous, ...saved }, previous.model, quantumData, 'user');
                // Redux sync happens automatically via useStorageSync
                setSaveStatus('saved');
            } else {
                console.error('[saveCircuit] updateDiagram returned false');
                setSaveStatus('error');
                track('editor_action_failed', { editor: 'quantum', action: 'save', reason: 'storage' });
            }
        } catch (error) {
            console.error('[useCircuitPersistence] Error saving circuit:', error);
            setSaveStatus('error');
            trackFailure('editor_action_failed', error, { editor: 'quantum', action: 'save', reason: 'exception' });
        }
    }, [currentProject?.id]);

    const readCircuit = useCallback((): { circuit: Circuit; diagramId?: string } => {
        let diagramId: string | undefined;
        try {
            const project = currentProject?.id
                ? ProjectStorageRepository.loadProject(currentProject.id)
                : ProjectStorageRepository.getCurrentProject();
            const quantumDiagram = project ? getActiveDiagram(project, 'QuantumCircuitDiagram') : undefined;
            const model = quantumDiagram?.model;
            diagramId = quantumDiagram?.id;

            if (isQuantumCircuitData(model) && (model.cols.length > 0 || model.qubitCount)) {
                return { circuit: deserializeCircuit(model), diagramId };
            }
        } catch (error) {
            console.error('[useCircuitPersistence] Error loading circuit:', error);
        }

        // Return default empty circuit
        return { circuit: { columns: [], qubitCount: 5 }, diagramId };
    }, [currentProject?.id]);

    const loadCircuit = useCallback((): Circuit => {
        const { circuit, diagramId } = readCircuit();
        diagramIdRef.current = diagramId;
        storedSnapshotRef.current = snapshot(circuit);
        return circuit;
    }, [readCircuit]);

    const loadExternalChange = useCallback((): Circuit | null => {
        const { circuit, diagramId } = readCircuit();
        if (diagramId === diagramIdRef.current && snapshot(circuit) === storedSnapshotRef.current) return null;
        return loadCircuit();
    }, [readCircuit, loadCircuit]);

    return {
        saveStatus,
        saveCircuit,
        loadCircuit,
        loadExternalChange,
    };
}

/**
 * Hook to handle auto-save functionality
 */
export function useAutoSave(
    circuit: Circuit,
    saveCircuit: (circuit: Circuit) => void,
    projectId: string | undefined,
    options: { debounceMs?: number; intervalMs?: number } = {}
) {
    const { debounceMs = 1000, intervalMs = 30000 } = options;
    const [isInitialized, setIsInitialized] = useState(false);
    const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const autoSaveIntervalRef = useRef<NodeJS.Timeout | null>(null);
    const lastProjectIdRef = useRef<string | undefined>(projectId);
    const isProjectSwitchingRef = useRef(false);
    const projectSwitchTimerRef = useRef<NodeJS.Timeout | null>(null);

    // Keep a ref to the latest circuit and saveCircuit so interval/unload
    // always use current values without restarting the interval.
    const circuitRef = useRef(circuit);
    circuitRef.current = circuit;
    const saveCircuitRef = useRef(saveCircuit);
    saveCircuitRef.current = saveCircuit;

    // Track project changes to prevent saving stale data
    useEffect(() => {
        if (lastProjectIdRef.current !== projectId) {
            isProjectSwitchingRef.current = true;
            lastProjectIdRef.current = projectId;

            // Clear any pending save
            if (saveTimeoutRef.current) {
                clearTimeout(saveTimeoutRef.current);
                saveTimeoutRef.current = null;
            }

            // Clear any previous project switch timer
            if (projectSwitchTimerRef.current) {
                clearTimeout(projectSwitchTimerRef.current);
            }

            // Re-enable auto-save after a delay to let the circuit state fully update
            projectSwitchTimerRef.current = setTimeout(() => {
                isProjectSwitchingRef.current = false;
            }, 2000);
        }

        return () => {
            if (projectSwitchTimerRef.current) {
                clearTimeout(projectSwitchTimerRef.current);
                projectSwitchTimerRef.current = null;
            }
        };
    }, [projectId]);

    // Debounced save on circuit changes
    useEffect(() => {
        if (!isInitialized) {
            setIsInitialized(true);
            return;
        }

        // Don't save during project switch
        if (isProjectSwitchingRef.current) {
            return;
        }

        if (saveTimeoutRef.current) {
            clearTimeout(saveTimeoutRef.current);
        }

        saveTimeoutRef.current = setTimeout(() => {
            // Double-check we're not in a project switch
            if (!isProjectSwitchingRef.current) {
                saveCircuitRef.current(circuitRef.current);
            }
        }, debounceMs);

        return () => {
            if (saveTimeoutRef.current) {
                clearTimeout(saveTimeoutRef.current);
            }
        };
    }, [circuit, isInitialized, debounceMs, projectId]);

    // Periodic auto-save — uses refs so the interval doesn't need to restart
    // on every circuit change.
    useEffect(() => {
        if (!isInitialized) return;

        autoSaveIntervalRef.current = setInterval(() => {
            if (!isProjectSwitchingRef.current) {
                saveCircuitRef.current(circuitRef.current);
            }
        }, intervalMs);

        return () => {
            if (autoSaveIntervalRef.current) {
                clearInterval(autoSaveIntervalRef.current);
                autoSaveIntervalRef.current = null;
            }
        };
    }, [isInitialized, intervalMs, projectId]);

    // Save before unload
    useEffect(() => {
        const handleBeforeUnload = () => {
            if (isInitialized && !isProjectSwitchingRef.current) {
                saveCircuitRef.current(circuitRef.current);
            }
        };

        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => {
            window.removeEventListener('beforeunload', handleBeforeUnload);
        };
    }, [isInitialized]);

    // Leaving the editor cancels the debounced save: save now, unless the project changed (saving a project
    // makes it the latest one again).
    const projectIdRef = useRef(projectId);
    projectIdRef.current = projectId;
    useEffect(() => () => {
        const sameProject = !projectIdRef.current
            || projectIdRef.current === ProjectStorageRepository.getLatestProjectId();
        if (sameProject && !isProjectSwitchingRef.current) {
            saveCircuitRef.current(circuitRef.current);
        }
    }, []);

    return { isInitialized };
}
