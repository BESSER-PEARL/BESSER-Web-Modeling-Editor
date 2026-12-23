import { Circuit, CircuitColumn, Gate } from './types';
import { GATES } from './constants';
import { downloadJson } from '../../../shared/utils/download';

/** The wires a circuit grows to at most for a gate that needs more than it has, as when one is dropped on it. */
const MAX_ADDED_WIRES = 16;

/**
 * Restores gate definitions from GATES constant to ensure drawer functions and other
 * properties are present after deserialization from JSON
 */
function restoreGateDefinition(gate: any): Gate {
    // Find the full gate definition from GATES
    const gateDefinition = GATES.find(g => g.type === gate.type);
    
    if (gateDefinition) {
        // Merge the serialized properties with the full definition
        return {
            ...gateDefinition,
            ...gate,
            // Ensure drawer comes from definition (can't be serialized)
            drawer: gateDefinition.drawer,
            // Ensure isControl comes from definition (critical for control/anti-control rendering)
            isControl: gateDefinition.isControl,
            // Preserve these from serialized gate if they exist
            id: gate.id,
            label: gate.label || gateDefinition.label,
            height: gate.height || gateDefinition.height,
            nestedCircuit: gate.nestedCircuit, // Will be restored recursively if needed
        };
    }
    
    // Fallback if gate type not found in GATES
    return gate;
}

/**
 * Recursively restores gate definitions in a circuit's nested circuits
 */
function restoreCircuitGateDefinitions(circuit: Circuit): Circuit {
    // Guard against undefined or invalid circuit structure
    if (!circuit || !circuit.columns || !Array.isArray(circuit.columns)) {
        return {
            columns: [],
            qubitCount: circuit?.qubitCount || 5
        };
    }

    const restoredColumns = circuit.columns.map(column => ({
        gates: (column?.gates || []).map(gate => {
            if (!gate) return null;
            
            // Restore the gate definition
            const restoredGate = restoreGateDefinition(gate);
            
            // If gate has nested circuit, restore it recursively
            if (restoredGate.nestedCircuit) {
                restoredGate.nestedCircuit = restoreCircuitGateDefinitions(restoredGate.nestedCircuit);
            }
            
            return restoredGate;
        })
    }));
    
    return {
        ...circuit,
        columns: restoredColumns
    };
}

export function trimCircuit(circuit: Circuit): Circuit {
    const columns = circuit.columns;

    // Find first non-empty column
    let firstNonEmpty = 0;
    while (firstNonEmpty < columns.length && isColumnEmpty(columns[firstNonEmpty])) {
        firstNonEmpty++;
    }

    // If all empty, return empty circuit (but keep qubit count)
    if (firstNonEmpty === columns.length) {
        return {
            ...circuit,
            columns: []
        };
    }

    // Find last non-empty column
    let lastNonEmpty = columns.length - 1;
    while (lastNonEmpty >= 0 && isColumnEmpty(columns[lastNonEmpty])) {
        lastNonEmpty--;
    }

    // Slice the columns to keep only the range [firstNonEmpty, lastNonEmpty]
    // This removes leading empty columns (gravity to left) and trailing empty columns
    // But preserves internal empty columns (gaps)
    const newColumns = columns.slice(firstNonEmpty, lastNonEmpty + 1);

    // Trim unused qubits (rows)
    const { columns: trimmedColumns, qubitCount: trimmedQubitCount } = trimUnusedQubits({
        ...circuit,
        columns: newColumns
    });

    return {
        ...circuit,
        columns: trimmedColumns,
        qubitCount: trimmedQubitCount,
        initialStates: circuit.initialStates?.slice(0, trimmedQubitCount) || Array(trimmedQubitCount).fill('|0⟩')
    };
}

function isColumnEmpty(column: CircuitColumn): boolean {
    return column.gates.every(g => g === null);
}

/**
 * Trims trailing empty qubit rows from the circuit
 */
function trimUnusedQubits(circuit: Circuit): { columns: CircuitColumn[]; qubitCount: number } {
    if (circuit.columns.length === 0) {
        return { columns: [], qubitCount: Math.max(3, circuit.qubitCount) }; // Keep minimum 3 qubits
    }

    // Find the last used qubit row across all columns
    // Must account for gate height (multi-qubit gates span multiple rows)
    let lastUsedQubit = 0;
    for (const column of circuit.columns) {
        for (let row = 0; row < column.gates.length; row++) {
            const gate = column.gates[row];
            if (gate && gate.type !== 'OCCUPIED') {
                // Calculate the last row this gate occupies based on its height
                const gateHeight = gate.height || 1;
                const gateEndRow = row + gateHeight - 1;
                lastUsedQubit = Math.max(lastUsedQubit, gateEndRow);
            }
        }
    }

    // Keep at least 1 qubit, or up to the last used qubit + 1
    const newQubitCount = Math.max(1, lastUsedQubit + 1);

    // If no trimming needed, return as-is
    if (newQubitCount >= circuit.qubitCount) {
        return { columns: circuit.columns, qubitCount: circuit.qubitCount };
    }

    // Trim each column to the new qubit count
    const trimmedColumns = circuit.columns.map(column => ({
        gates: column.gates.slice(0, newQubitCount)
    }));

    return { columns: trimmedColumns, qubitCount: newQubitCount };
}

/**
 * Serializes the circuit to Quirk's JSON format
 * @param circuit The circuit to serialize
 * @returns Quirk-compatible JSON object
 */
export function serializeCircuit(circuit: Circuit): any {
    //console.log('[serializeCircuit] Starting serialization, circuit:', circuit);
    const cols: any[] = [];
    const gateMetadata: Record<string, any> = {}; // Store additional gate data

    for (let colIndex = 0; colIndex < circuit.columns.length; colIndex++) {
        const column = circuit.columns[colIndex];
        const col: any[] = [];

        for (let row = 0; row < column.gates.length; row++) {
            const gate = column.gates[row];

            // Empty or occupied cells are encoded as identity (1)
            if (!gate || gate.type === 'OCCUPIED') {
                col.push(1);
                continue;
            }

            const gateHeight = gate.height || 1;
            const symbol = mapGateToQuirkSymbol(gate);
            const metadataKey = `${colIndex}_${row}`;
            const symbolGate = mapQuirkSymbolToGate(symbol);

            if (isUnchangedStoredGate(gate)) {
                if (gateHeight > 1) gateMetadata[metadataKey] = { type: symbol, height: gateHeight };
            } else if (gate.isFunctionGate || gate.nestedCircuit) {
                // Store metadata for ALL function gates, including nested circuits and custom labels
                // Serialize nested circuit recursively to Quirk format
                const serializedNested = gate.nestedCircuit ? serializeCircuit(gate.nestedCircuit) : undefined;
                gateMetadata[metadataKey] = {
                    nestedCircuit: serializedNested,
                    label: gate.label,
                    type: gate.type,
                    isFunctionGate: gate.isFunctionGate,
                    height: gateHeight,
                    backgroundColor: gate.backgroundColor,
                };
            } else if (gateHeight > 1 || symbolGate?.type !== gate.type || (symbolGate.height ?? 1) !== gateHeight) {
                // What the symbol does not say: the wires a gate spans, and which of two gates with one label it is.
                gateMetadata[metadataKey] = { type: gate.type, height: gateHeight };
            }

            col.push(symbol);
        }

        cols.push(col);
    }

    const result = {
        cols,
        gates: [], // Custom gates would go here
        gateMetadata, // Store our additional metadata
        initialStates: circuit.initialStates, // Preserve initial states
        qubitCount: circuit.qubitCount, // Columns do not hold wires added below the last gate
        classicalBitCount: circuit.classicalBitCount || 0, // Preserve classical bit count
    };
    //console.log('[serializeCircuit] Serialization complete, result:', result);
    //console.log('[serializeCircuit] gateMetadata:', gateMetadata);
    return result;
}

/**
 * Maps our internal gate type to Quirk's gate symbol
 */
function mapGateToQuirkSymbol(gate: any): string | number {
    if (isUnchangedStoredGate(gate)) return gate.storedSymbol;

    // Control gates
    if (gate.isControl) {
        return gate.type === 'ANTI_CONTROL' ? '◦' : '•';
    }

    // Function gates - prefix with __FUNC__ to avoid conflicts with standard gates
    if (gate.isFunctionGate || gate.type === 'FUNCTION' || gate.type === 'ORACLE' || gate.type === 'UNITARY') {
        // Use __FUNC__ prefix with the gate's label (e.g., __FUNC__Uf, __FUNC__V)
        // This prevents conflicts if user names a function "Measure", "H", etc.
        const label = gate.label || gate.type;
        return `__FUNC__${label}`;
    }

    // OCCUPIED gates should be treated as identity (1) if encountered
    if (gate.type === 'OCCUPIED') {
        return 1;
    }

    // Standard gates - map to Quirk symbols
    const typeMap: Record<string, string> = {
        'H': 'H',
        'X': 'X',
        'Y': 'Y',
        'Z': 'Z',
        'S': 'Z^½',
        'S_DAG': 'Z^-½',
        'T': 'Z^¼',
        'T_DAG': 'Z^-¼',
        'V': 'X^½',
        'V_DAG': 'X^-½',
        'SQRT_Y': 'Y^½',
        'SQRT_Y_DAG': 'Y^-½',
        'MEASURE': 'Measure',
        'SWAP': 'Swap',
        'QFT': 'QFT',
        'QFT_DAG': 'QFT†',
        'POST_SELECT_OFF': '|0⟩⟨0|',
        'POST_SELECT_ON': '|1⟩⟨1|',
        'BLOCH': 'Bloch',
        'DENSITY': 'Density',
        'PROB': 'Chance',
        'AMPLITUDE': 'Amps',
        'CHANCE': 'Chance',
        'INC': '+=1',
        'DEC': '-=1',
        'ADD': '+=A',
        'SUB': '-=A',
        'MUL': '*=A',
        // Its label, 1, is the empty cell of a column
        'ONE': 'ONE',
    };

    return typeMap[gate.type] || gate.label || gate.type;
}

/**
 * Downloads the circuit as a JSON file
 * @param circuit The circuit to export
 * @param filename The name of the file to download
 */
export function downloadCircuitAsJSON(circuit: Circuit, filename: string = 'quantum-circuit.json') {
    const data = serializeCircuit(circuit);
    downloadJson(data, filename);
}

/**
 * Deserializes Quirk's JSON format back into a Circuit
 * @param data The parsed JSON data from a Quirk file
 * @returns Reconstructed Circuit object
 */
export function deserializeCircuit(data: any): Circuit {
    //console.log('[deserializeCircuit] Starting deserialization, data:', data);
    if (!data || !data.cols || !Array.isArray(data.cols)) {
        throw new Error("Invalid Quirk JSON format: missing 'cols' array");
    }

    const cols = data.cols;
    const gateMetadata = data.gateMetadata || {};
    //console.log('[deserializeCircuit] gateMetadata:', gateMetadata);
    const initialStates = data.initialStates;
    const columns: CircuitColumn[] = [];
    let maxWires = 0;
    let neededWires = 0; // The assistant can store a function of two wires on the last one

    // First pass: determine the number of wires (qubits)
    cols.forEach((col: any[], colIndex: number) => {
        if (Array.isArray(col)) {
            maxWires = Math.max(maxWires, col.length);
            col.forEach((symbol, row) => {
                if (symbol === 1) return;
                neededWires = Math.max(neededWires, row + (storedHeight(symbol, gateMetadata[`${colIndex}_${row}`]) ?? 1));
            });
        }
    });

    // Ensure at least 1 qubit or enough to fit the circuit
    const qubitCount = Math.max(
        1, maxWires, Number.isInteger(data.qubitCount) ? data.qubitCount : 0, Math.min(MAX_ADDED_WIRES, neededWires));

    // Second pass: reconstruct columns and gates
    cols.forEach((colData: any[], colIndex: number) => {
        const gates: (Gate | null)[] = Array(qubitCount).fill(null);

        if (Array.isArray(colData)) {
            const swapHeights = pairSwapCells(colData, colIndex, gateMetadata);
            for (let row = 0; row < colData.length; row++) {
                const symbol = colData[row];

                // Skip empty cells (1) and the second cell of a swap
                if (symbol === 1 || swapHeights.get(row) === 0) continue;

                const metadata = gateMetadata[`${colIndex}_${row}`];
                const isFunction = Boolean(metadata?.isFunctionGate || metadata?.nestedCircuit);
                const gate = isFunction ? functionGate(String(symbol)) : (storedGate(symbol, metadata) ?? mapQuirkSymbolToGate(symbol));
                if (gate) {
                    // Assign a unique ID for React
                    gate.id = `${gate.type}-${Date.now()}-${Math.random()}`;

                    // Restore metadata (nested circuits, custom labels, function gate flags)
                    if (isFunction) {
                        if (metadata.nestedCircuit) {
                            try {
                                const nestedCircuit = deserializeCircuit(metadata.nestedCircuit);
                                // Restore gate definitions in nested circuit (including drawer functions)
                                gate.nestedCircuit = restoreCircuitGateDefinitions(nestedCircuit);
                            } catch (err) {
                                console.error('[deserializeCircuit] Failed to restore nested circuit metadata', err);
                            }
                        }
                        if (metadata.label) {
                            gate.label = metadata.label;
                        }
                        if (metadata.height) {
                            gate.height = metadata.height;
                        }
                        if (metadata.backgroundColor) {
                            gate.backgroundColor = metadata.backgroundColor;
                        }
                    }
                    gate.height = swapHeights.get(row) ?? gate.height;
                    if (!swapHeights.has(row) && storedHeight(symbol, metadata) === undefined) {
                        // The palette's height, on the wires that are free, as the backend reads it
                        let free = 1;
                        while (free < (gate.height ?? 1) && row + free < qubitCount && (colData[row + free] ?? 1) === 1) free++;
                        gate.height = free;
                    }

                    gates[row] = gate;

                    // Handle multi-wire gates (occupy subsequent rows)
                    if (gate.height && gate.height > 1) {
                        for (let i = 1; i < gate.height; i++) {
                            if (row + i < qubitCount) {
                                gates[row + i] = {
                                    type: 'OCCUPIED',
                                    id: `${gate.id}_occupied_${i}`,
                                    label: '',
                                    height: 1,
                                    width: 1
                                };
                            }
                        }
                    }
                }
            }
        }

        columns.push({ gates });
    });

    return {
        columns,
        qubitCount,
        classicalBitCount: data.classicalBitCount || 0,
        initialStates: [...(initialStates ?? []), ...Array(Math.max(0, qubitCount - (initialStates?.length ?? 0))).fill('|0⟩')],
    };
}

/** The gate each written symbol stands for. The gates' display symbols are not unique (X and XOR both show ⊕). */
const GATE_BY_SYMBOL = new Map<string | number, Gate>();
for (const gate of GATES) {
    const symbol = mapGateToQuirkSymbol(gate);
    if (!GATE_BY_SYMBOL.has(symbol)) GATE_BY_SYMBOL.set(symbol, gate);
}

/**
 * The gate a cell's metadata names, with its height. Undefined when the metadata is not about this symbol:
 * the assistant can put another gate in a cell and leave the old metadata.
 */
function storedGate(symbol: string | number, metadata: any): Gate | undefined {
    if (metadata && metadata.type === symbol && !GATE_BY_SYMBOL.has(symbol)) {
        const gate = mapQuirkSymbolToGate(symbol);
        return gate ? { ...gate, height: metadata.height || gate.height } : undefined;
    }
    const definition = metadata && GATES.find(g => g.type === metadata.type);
    if (!definition || mapGateToQuirkSymbol(definition) !== symbol) return undefined;
    return { ...definition, height: metadata.height || definition.height };
}

/** The wires a cell's metadata gives its gate; undefined when it gives none or is not about this symbol. */
function storedHeight(symbol: string | number, metadata: any): number | undefined {
    if (!Number.isInteger(metadata?.height) || metadata.height < 1) return undefined;
    return metadata.isFunctionGate || metadata.nestedCircuit || storedGate(symbol, metadata) ? metadata.height : undefined;
}

/**
 * The assistant and older B-UML imports write a swap as a 'Swap' cell on each of its two wires. Returns the height
 * of such a swap at its first wire and 0 at its second; a 'Swap' cell with stored metadata is a gate of its own.
 */
function pairSwapCells(col: any[], colIndex: number, gateMetadata: Record<string, any>): Map<number, number> {
    const rows = col.flatMap((symbol, row) =>
        symbol === 'Swap' && !storedGate(symbol, gateMetadata[`${colIndex}_${row}`]) ? [row] : []);
    const heights = new Map<number, number>();
    for (let i = 0; i + 1 < rows.length; i += 2) {
        heights.set(rows[i], rows[i + 1] - rows[i] + 1);
        heights.set(rows[i + 1], 0);
    }
    return heights;
}

/** A gate the palette lacks that the user did not turn into a function of their own. */
function isUnchangedStoredGate(gate: Gate): boolean {
    return gate.storedSymbol !== undefined && !gate.nestedCircuit && gate.label === gate.storedSymbol;
}

/** A function gate; its metadata, when there is any, gives its label, height and nested circuit. */
function functionGate(symbol: string): Gate {
    return {
        ...GATES.find(g => g.type === 'FUNCTION')!,
        label: symbol.startsWith('__FUNC__') ? symbol.substring(8) : symbol,
        isFunctionGate: true,
        height: 1,
    };
}

/**
 * Maps a Quirk symbol to a Gate object
 */
function mapQuirkSymbolToGate(symbol: string | number): Gate | null {
    if (symbol === 1) return null;

    if (typeof symbol === 'string' && symbol.startsWith('__FUNC__')) return functionGate(symbol);

    // Interleave and Deinterleave were both saved as <<N, N being the height.
    const interleave = typeof symbol === 'string' ? /^<<(\d+)$/.exec(symbol) : null;
    if (interleave) return { ...GATES.find(g => g.type === 'INTERLEAVE')!, height: Number(interleave[1]) };

    // The symbol the editor writes first, then the names other tools give the gate.
    const match = GATE_BY_SYMBOL.get(symbol)
        ?? GATES.find(g => g.symbol === symbol)
        ?? GATES.find(g => g.label === symbol)
        ?? GATES.find(g => g.type === symbol);
    if (match) return { ...match };

    // Fallback: a short unknown symbol is shown as a function gate with that label (like "Uf", "Rx", "Oracle", etc.)
    if (typeof symbol === 'string' && symbol.length <= 20) return { ...functionGate(symbol), storedSymbol: symbol };

    // Final fallback: Create a mystery gate for truly unknown symbols
    return {
        type: 'MYSTERY',
        id: 'unknown',
        label: symbol.toString(),
        symbol: symbol.toString(),
        description: 'Unknown Gate',
        isControl: false,
        width: 1,
        height: 1
    };
}
