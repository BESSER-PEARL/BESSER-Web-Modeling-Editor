import React, { useRef, useCallback, useState, useEffect, useMemo } from 'react';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { GATES } from './constants';
import { Circuit, InitialState } from './types';
import { trimCircuit } from './utils';
import { GatePalette, CircuitGrid, Gate, TooltipProvider, EditorToolbar, NestedCircuitModal } from './components';
import { useProject } from '../../../app/hooks/useProject';
import {
    useUndoRedo,
    useCircuitPersistence,
    useAutoSave,
    useCircuitDragDrop,
    useGateResize,
    useCircuitIO,
    useKeyboardShortcuts,
    useArmedGate,
} from './hooks';
import {
    EditorContainer,
    Workspace,
    PaletteContainer,
    CircuitContainer,
    DragGhost,
} from './styles';

/**
 * Main Quantum Circuit Editor Component
 * 
 * This component provides a visual drag-and-drop interface for building
 * quantum circuits. It uses several custom hooks to separate concerns:
 * 
 * - useCircuitPersistence: Handles loading/saving to project storage
 * - useAutoSave: Manages debounced and periodic auto-saving
 * - useCircuitDragDrop: Handles all drag and drop interactions
 * - useGateResize: Handles resizable gate operations
 * - useCircuitIO: Handles import/export to JSON files
 * - useUndoRedo: Provides undo/redo functionality
 */
export function QuantumEditorComponent(): JSX.Element {
    const circuitGridRef = useRef<HTMLDivElement>(null);

    // Project context - also get currentDiagram to react to template loads
    const { currentProject, currentDiagram } = useProject();
    
    // Persistence
    const { saveStatus, saveCircuit, loadCircuit, loadExternalChange } = useCircuitPersistence(currentProject);

    // Load initial circuit - reload when project changes
    const initialCircuit = useMemo(() => {
        return loadCircuit();
    }, [currentProject?.id, loadCircuit]);

    // Circuit state with undo/redo
    const {
        state: circuit,
        setState: setCircuit,
        reset: resetCircuit,
        undo,
        redo,
        canUndo,
        canRedo,
    } = useUndoRedo(initialCircuit, currentProject?.id);

    // React to external circuit updates (e.g., loading a template while on quantum editor)
    // This is needed because templates update the storage directly via Redux thunks
    useEffect(() => {
        // Check if currentDiagram contains quantum circuit data that differs from current state
        const model = currentDiagram?.model;
        if (model && 'cols' in model && Array.isArray((model as any).cols)) {
            // The editor's own saves come back here too: they are no change and must not touch the undo history.
            const externalCircuit = loadExternalChange();
            if (externalCircuit) {
                resetCircuit(externalCircuit);
            }
        }
    }, [currentDiagram]); // Only react to currentDiagram changes

    // Auto-save - pass project ID to prevent saving stale data during project switch
    useAutoSave(circuit, saveCircuit, currentProject?.id);

    // Drag and drop
    const {
        draggedGate,
        mousePos,
        previewPosition,
        handleDragStart,
        handleMouseMove,
        handleMouseUp,
        placeGateAt,
    } = useCircuitDragDrop({
        circuit,
        setCircuit,
        circuitGridRef,
    });

    // Click-to-place: arm a palette gate, then click a cell
    const { armedGate, setArmedGate } = useArmedGate();
    const handlePlaceArmedGate = useCallback((clientX: number, clientY: number) => {
        if (armedGate && placeGateAt(armedGate, clientX, clientY)) {
            setArmedGate(null);
        }
    }, [armedGate, placeGateAt, setArmedGate]);

    // Gate resize
    const { handleGateResize } = useGateResize({ setCircuit });

    // Import/Export
    const {
        fileInputRef,
        handleExportJSON,
        handleImportJSON,
        handleFileChange,
    } = useCircuitIO(circuit, { setCircuit });

    // Selected gate state (moved before keyboard shortcuts for copy/paste support)
    const [selectedGate, setSelectedGate] = useState<{ col: number; row: number } | null>(null);

    // Keyboard shortcuts (undo/redo, copy/paste, delete)
    useKeyboardShortcuts(undo, redo, canUndo, canRedo, {
        circuit,
        setCircuit,
        selectedGate,
        setSelectedGate,
    });

    // Modal state for editing nested circuits
    const [nestedCircuitModal, setNestedCircuitModal] = useState<{ col: number; row: number } | null>(null);

    // Handle gate selection
    const handleGateSelect = useCallback((col: number, row: number) => {
        if (col === -1 && row === -1) {
            setSelectedGate(null); // Deselect
        } else {
            setSelectedGate({ col, row });
        }
    }, []);

    // Handle gate double-click to open nested circuit editor
    const handleGateDoubleClick = useCallback((col: number, row: number) => {
        // Use current circuit state (already in memory and auto-saved)
        const gate = circuit.columns[col]?.gates[row];

        if (gate?.isFunctionGate) {
            setNestedCircuitModal({ col, row });
        }
    }, [circuit]);

    // Handle saving nested circuit
    const handleSaveNestedCircuit = useCallback((col: number, row: number, nestedCircuit: Circuit, name?: string, color?: string) => {
        //console.log('[QuantumEditor] handleSaveNestedCircuit called!');
        //console.log('[QuantumEditor] Saving nested circuit at col:', col, 'row:', row);
        //console.log('[QuantumEditor] Nested circuit to save:', JSON.stringify(nestedCircuit));
        //console.log('[QuantumEditor] Gate name:', name);
        //console.log('[QuantumEditor] Gate color:', color);

        setCircuit((prev) => {
            //console.log('[QuantumEditor] Previous circuit columns:', prev.columns);
            const newColumns = [...prev.columns];
            const gate = newColumns[col]?.gates[row];
            //console.log('[QuantumEditor] Current gate before update:', gate);
            //console.log('[QuantumEditor] Gate isFunctionGate:', gate?.isFunctionGate);

            if (gate && gate.isFunctionGate) {
                const newGates = [...newColumns[col].gates];
                const updatedGate = {
                    ...gate,
                    nestedCircuit,
                    label: name || gate.label, // Update label if name provided
                    backgroundColor: color || gate.backgroundColor // Update color if provided
                };
                newGates[row] = updatedGate;
                newColumns[col] = { ...newColumns[col], gates: newGates };
                //console.log('[QuantumEditor] Updated gate with nestedCircuit:', updatedGate);
                const updated = { ...prev, columns: newColumns };
                // Save immediately with the updated snapshot to persist nested edits
                saveCircuit(updated);
                return updated;
            }
            console.warn('[QuantumEditor] Gate not found or not a function gate');
            console.warn('[QuantumEditor] Gate:', gate);
            console.warn('[QuantumEditor] gate.isFunctionGate:', gate?.isFunctionGate);
            return prev;
        });
    }, [setCircuit, saveCircuit]);

    // Initial state cycling
    const INITIAL_STATES: InitialState[] = ['|0⟩', '|1⟩', '|+⟩', '|−⟩', '|i⟩', '|−i⟩'];

    const handleInitialStateChange = useCallback((row: number) => {
        setCircuit((prev) => {
            // Initialize initialStates array if it doesn't exist
            const currentStates = prev.initialStates || Array(prev.qubitCount).fill('|0⟩');
            const currentState = currentStates[row] || '|0⟩';

            // Find current state index and cycle to next
            const currentIndex = INITIAL_STATES.indexOf(currentState as InitialState);
            const nextIndex = (currentIndex + 1) % INITIAL_STATES.length;
            const newState = INITIAL_STATES[nextIndex];

            // Create new array with updated state
            const newStates = [...currentStates];
            newStates[row] = newState;

            return {
                ...prev,
                initialStates: newStates,
            };
        });
    }, [setCircuit]);

    // Handle Delete/Backspace key to delete selected gate
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if ((e.key === 'Delete' || e.key === 'Backspace') && selectedGate) {
                // Don't delete if focus is on an input field
                if ((e.target as HTMLElement).tagName === 'INPUT' ||
                    (e.target as HTMLElement).tagName === 'TEXTAREA') {
                    return;
                }

                e.preventDefault();

                // Delete the selected gate
                setCircuit((prev) => {
                    const newColumns = [...prev.columns];
                    if (newColumns[selectedGate.col]) {
                        const newGates = [...newColumns[selectedGate.col].gates];
                        const gate = newGates[selectedGate.row];
                        if (gate) {
                            const gateHeight = gate.height || 1;
                            // Remove the gate and any OCCUPIED cells
                            for (let i = 0; i < gateHeight; i++) {
                                if (selectedGate.row + i < newGates.length) {
                                    newGates[selectedGate.row + i] = null;
                                }
                            }
                            newColumns[selectedGate.col] = { ...newColumns[selectedGate.col], gates: newGates };
                        }
                    }
                    return trimCircuit({ ...prev, columns: newColumns });
                });

                setSelectedGate(null);
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [selectedGate, setCircuit]);

    // Manual save handler
    const handleManualSave = () => {
        //console.log('[QuantumEditor] Manual save triggered');
        saveCircuit(circuit);
    };

    // Load example circuit handler
    const handleLoadCircuit = useCallback((newCircuit: Circuit) => {
        setCircuit(() => newCircuit);
    }, [setCircuit]);

    // Add qubit handler
    const handleAddQubit = useCallback(() => {
        setCircuit((prev) => ({
            ...prev,
            qubitCount: prev.qubitCount + 1,
            // A gate is placed on a cell that is null, so the new wire needs its cells.
            columns: prev.columns.map((column) => ({ ...column, gates: [...column.gates, null] })),
            initialStates: [...(prev.initialStates || Array(prev.qubitCount).fill('|0⟩')), '|0⟩'],
        }));
    }, [setCircuit]);

    // Count measurement gates to auto-calculate classical bits
    const measurementCount = useMemo(() => {
        const MEASUREMENT_GATES = ['MEASURE', 'MEASURE_X', 'MEASURE_Y'];
        let count = 0;
        for (const column of circuit.columns) {
            for (const gate of column.gates) {
                if (gate && MEASUREMENT_GATES.includes(gate.type)) {
                    count++;
                }
            }
        }
        return count;
    }, [circuit.columns]);

    return (
        <TooltipProvider>
            <DndProvider backend={HTML5Backend}>
                <EditorContainer onMouseMove={handleMouseMove} onMouseUp={handleMouseUp}>
                    {/* <EditorToolbar
                        saveStatus={saveStatus}
                        canUndo={canUndo}
                        canRedo={canRedo}
                        onUndo={undo}
                        onRedo={redo}
                        onSave={handleManualSave}
                        onExport={handleExportJSON}
                        onImport={handleImportJSON}
                        onLoadCircuit={handleLoadCircuit}
                    /> */}
                    <input
                        type="file"
                        accept=".json"
                        ref={fileInputRef}
                        style={{ display: 'none' }}
                        onChange={handleFileChange}
                    />
                    <Workspace>
                        <PaletteContainer>
                            <GatePalette onDragStart={handleDragStart} armedGate={armedGate} onArmGate={setArmedGate} />
                        </PaletteContainer>
                        <CircuitContainer>
                            <CircuitGrid
                                ref={circuitGridRef}
                                circuit={{ ...circuit, classicalBitCount: measurementCount }}
                                onGateDrop={() => { }} // Handled by global mouse up
                                draggedGate={
                                    draggedGate
                                        ? { ...draggedGate, x: mousePos.x, y: mousePos.y }
                                        : null
                                }
                                onDragStart={handleDragStart}
                                onGateResize={handleGateResize}
                                onGateDoubleClick={handleGateDoubleClick}
                                previewPosition={previewPosition}
                                selectedGate={selectedGate}
                                onGateSelect={handleGateSelect}
                                onInitialStateChange={handleInitialStateChange}
                                onAddQubit={handleAddQubit}
                                armedGate={armedGate}
                                onPlaceArmedGate={handlePlaceArmedGate}
                            />
                        </CircuitContainer>
                    </Workspace>
                    {draggedGate && (
                        <DragGhost
                            $x={mousePos.x}
                            $y={mousePos.y}
                            $offsetX={draggedGate.offset.x}
                            $offsetY={draggedGate.offset.y}
                        >
                            <Gate gate={GATES.find((g) => g.type === draggedGate.gate)!} isDragging />
                        </DragGhost>
                    )}
                    {nestedCircuitModal && circuit.columns[nestedCircuitModal.col]?.gates[nestedCircuitModal.row] && (
                        <NestedCircuitModal
                            key={`${nestedCircuitModal.col}-${nestedCircuitModal.row}`}
                            gate={circuit.columns[nestedCircuitModal.col].gates[nestedCircuitModal.row]!}
                            onClose={() => setNestedCircuitModal(null)}
                            onSave={(nestedCircuit: Circuit, name?: string, color?: string) => {
                                handleSaveNestedCircuit(nestedCircuitModal.col, nestedCircuitModal.row, nestedCircuit, name, color);
                                setNestedCircuitModal(null);
                            }}
                        />
                    )}
                </EditorContainer>
            </DndProvider>
        </TooltipProvider>
    );
}
