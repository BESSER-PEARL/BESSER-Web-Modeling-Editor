import { value } from './modelDiff';
import type { FeatureValue, Snapshot } from './modelDiff';

const reference = (id: string | null | undefined, names: Map<string, string>): FeatureValue => ({
  key: id ?? '',
  display: (id && names.get(id)) || '',
});

/**
 * The trace builders of the two diagram types that are not UML models: a quantum circuit (`QuantumCircuitData`)
 * and a knowledge graph (`KnowledgeGraphData`). Split out of `diagramModelDiff.ts`, which dispatches to them.
 */

/* ------------------------------------------------------------------ quantum circuits */

export interface QuantumModelLike {
  cols?: unknown[][];
  gateMetadata?: Record<string, GateMetadata | undefined>;
  initialStates?: unknown[];
}

/** Symbols of a column that are no gate: the column's gates are controlled by them (`ControlState`). */
const CONTROL_SYMBOLS = new Set(['•', '◦']);

/** Two-wire gates: one gate over the first two wires of the column that carry its symbol, keyed on the first. */
const PAIR_GATES: Array<[string[], string]> = [
  [['Swap'], 'SwapGate'],
  [['RXX', 'rxx'], 'RXXGate'],
  [['RZZ', 'rzz'], 'RZZGate'],
  [['RZX', 'rzx'], 'RZXGate'],
  [['RYY', 'ryy'], 'RYYGate'],
  [['Bell', 'BELL'], 'BellGate'],
  [['iSwap', 'ISWAP'], 'iSwapGate'],
  [['SqrtSwap', 'SQRT_SWAP'], 'SqrtSwapGate'],
];
const PAIR_METACLASS = new Map(
  PAIR_GATES.flatMap(([symbols, metaclass]) => symbols.map((symbol) => [symbol, metaclass] as const)),
);

/** One-wire symbols -> metaclass, as `quantum_diagram_processor.py::_create_gate` builds them. */
const GATE_SYMBOLS: Array<[string[], string]> = [
  [['H'], 'HadamardGate'],
  [['X'], 'PauliXGate'],
  [['Y'], 'PauliYGate'],
  [['Z'], 'PauliZGate'],
  [['S', 'Z^½'], 'SGate'],
  [['T', 'Z^¼'], 'TGate'],
  [
    [
      'S_DAG',
      'Z^-½',
      'V',
      'X^½',
      'V_DAG',
      'X^-½',
      'SQRT_Y',
      'Y^½',
      'SQRT_Y_DAG',
      'Y^-½',
      'T_DAG',
      'Z^-¼',
      'SQRT_SQRT_X',
      'X^¼',
      'SQRT_SQRT_X_DAG',
      'X^-¼',
      'SQRT_SQRT_Y',
      'Y^¼',
      'SQRT_SQRT_Y_DAG',
      'Y^-¼',
    ],
    'ParametricGate',
  ],
  [['Phase', 'PHASE'], 'PhaseGate'],
  [['X_POW'], 'RXGate'],
  [['Y_POW'], 'RYGate'],
  [['Z_POW'], 'RZGate'],
  [
    [
      'EXP_X',
      'exp(iXt)',
      'EXP_Y',
      'exp(iYt)',
      'EXP_Z',
      'exp(iZt)',
      'Z_POW_T',
      'Z^t',
      'Z_POW_NEG_T',
      'Z^-t',
      'Y_POW_T',
      'Y^t',
      'Y_POW_NEG_T',
      'Y^-t',
      'X_POW_T',
      'X^t',
      'X_POW_NEG_T',
      'X^-t',
      'Z_FUNC_T',
      'RZ_FUNC_T',
      'Y_FUNC_T',
      'RY_FUNC_T',
      'X_FUNC_T',
      'RX_FUNC_T',
    ],
    'TimeDependentGate',
  ],
  [
    [
      'TIME_SHIFT',
      'TimeShift',
      'TIME_SHIFT_INV',
      'TimeShiftInv',
      'CYCLE_BITS',
      'Cycle',
      'INTERLEAVE',
      'Interleave',
      'DEINTERLEAVE',
      'Deinterleave',
      'REVERSE_BITS',
      'Reverse',
      'ROTATE_BITS_LEFT',
      'RotateLeft',
      'ROTATE_BITS_RIGHT',
      'RotateRight',
    ],
    'OrderGate',
  ],
  [
    [
      'Bloch',
      'BLOCH',
      'Density',
      'DENSITY',
      'Amps',
      'Amplitude',
      'AMPLITUDE',
      'AMP',
      'Chance',
      'CHANCE',
      'SAMPLE',
      'Sample',
      'DETECT',
      'Detect',
      'AXIS_SAMPLE',
      'AxisSample',
    ],
    'DisplayOperation',
  ],
  [['Measure', 'MEASURE', 'MEASURE_X', 'MeasureX', 'Measure X', 'MEASURE_Y', 'MeasureY', 'Measure Y'], 'Measurement'],
  [
    [
      'POST_SELECT_OFF',
      '|0⟩',
      'POST_SELECT_ON',
      '|1⟩',
      'POST_SELECT_X_OFF',
      '|+⟩',
      'POST_SELECT_X_ON',
      '|−⟩',
      'POST_SELECT_Y_OFF',
      '|i⟩',
      'POST_SELECT_Y_ON',
      '|-i⟩',
    ],
    'PostSelection',
  ],
  [['RANDOM', 'Random'], 'InputGate'],
  [['QFT', 'qft', 'QFT_DAG', 'qft†', 'QFT†'], 'QFTGate'],
  [
    [
      'PhaseGradient',
      'PHASE_GRADIENT',
      'PHASE_GRADIENT_DAG',
      'PhaseGradient†',
      'PHASE_GRADIENT_INV',
      'PhaseGradientInv',
      'PHASE_GRADIENT_INV_DAG',
      'PhaseGradientInv†',
    ],
    'PhaseGradientGate',
  ],
  [
    [
      '+1',
      'INC',
      'inc',
      '-1',
      'DEC',
      'dec',
      '+A',
      'ADD',
      'add',
      '-A',
      'SUB',
      'sub',
      '×A',
      'MUL',
      'mul',
      '+AB',
      'ADD_AB',
      '-AB',
      'SUB_AB',
      '×A⁻¹',
      'MUL_INV',
      'COUNT_1S',
      'Count',
      'XOR',
      'Xor',
    ],
    'ArithmeticGate',
  ],
  [
    [
      'MOD_INC',
      'ModInc',
      'MOD_DEC',
      'ModDec',
      'MOD_ADD',
      'ModAdd',
      'MOD_SUB',
      'ModSub',
      'MOD_MUL',
      'ModMul',
      'MOD_INV_MUL',
      'ModInvMul',
      'MOD_MUL_B',
      'ModMulB',
      'MOD_MUL_B_INV',
      'ModMulBInv',
    ],
    'ModularArithmeticGate',
  ],
  [
    [
      'COMPARE',
      'compare',
      '<',
      'GREATER_THAN',
      '>',
      'LESS_EQUAL',
      '<=',
      '≤',
      'GREATER_EQUAL',
      '>=',
      '≥',
      'EQUAL',
      '==',
      '=',
      'NOT_EQUAL',
      '!=',
      '≠',
      'COMPARE_A_LT',
      'A<',
      'COMPARE_A_GT',
      'A>',
      'COMPARE_A_EQ',
      'A=',
    ],
    'ComparisonGate',
  ],
  [
    ['ONE', '1', 'MINUS_ONE', 'PHASE_I', 'i', 'PHASE_MINUS_I', '-i', 'PHASE_SQRT_I', '√i', 'PHASE_SQRT_MINUS_I', '√-i'],
    'ScalarGate',
  ],
  [['SPACER', '…', 'spacer'], 'SpacerGate'],
];
const GATE_METACLASS = new Map(
  GATE_SYMBOLS.flatMap(([symbols, metaclass]) => symbols.map((symbol) => [symbol, metaclass] as const)),
);

/** The metaclass of a one-wire gate symbol, as `_create_gate` decides it (exact symbols, then prefixes); a symbol
 *  it does not know is a `CustomGate`. */
function gateMetaclass(symbol: string): string {
  const exact = GATE_METACLASS.get(symbol);
  if (exact) return exact;
  if (symbol.startsWith('Rx')) return 'RXGate';
  if (symbol.startsWith('Ry')) return 'RYGate';
  if (symbol.startsWith('Rz')) return 'RZGate';
  if (/^(input|Input|INPUT)/.test(symbol)) return 'InputGate';
  if (symbol.startsWith('<<') || symbol.startsWith('>>')) return 'OrderGate';
  return 'CustomGate';
}

/** A cell's gate metadata (`gateMetadata["<column>_<wire>"]`). */
interface GateMetadata {
  label?: unknown;
  type?: unknown;
  height?: unknown;
  isFunctionGate?: unknown;
  nestedCircuit?: unknown;
}

/**
 * The qubits and gates of a quantum circuit, as `quantum_diagram_processor.py` builds them. A circuit's cells have no
 * ids: a gate is known by its cell (column and wire, prefixed with the diagram id, as element ids are unique
 * project-wide), the cell the backend keys it on, so moving a gate is recorded as deleting it and creating it
 * elsewhere. A gate over several wires (a swap, a two-qubit rotation, a function gate of some height) is one gate,
 * at its first wire (`wires` lists them all); the control cells of a column are no gate but a feature (`controls`)
 * of each gate of the column. Qubits have no id in the backend: they are recorded for their initial state, never
 * linked to code.
 */
export function snapshotQuantumModel(
  model: QuantumModelLike | null | undefined,
  diagramId: string,
): Map<string, Snapshot> {
  const result = new Map<string, Snapshot>();
  const cols = Array.isArray(model?.cols) ? model!.cols : [];
  const wires = Math.max(
    0,
    ...cols.map((col) => (Array.isArray(col) ? col.length : 0)),
    model?.initialStates?.length ?? 0,
  );
  for (let wire = 0; wire < wires; wire += 1) {
    result.set(`${diagramId}:qubit:${wire}`, {
      elementType: 'Qubit',
      name: `q${wire}`,
      parentElementId: null,
      rank: 0,
      // An unset state is the editor's default, |0⟩, which it writes in on load.
      features: { initialState: value(model?.initialStates?.[wire], '|0⟩') },
    });
  }
  cols.forEach((col, column) => {
    if (!Array.isArray(col)) return;
    const symbols = col.map((cell) =>
      cell === 1 || cell === '1' || cell === null || cell === undefined || cell === ''
        ? null
        : typeof cell === 'string'
          ? cell
          : JSON.stringify(cell),
    );
    const controls = symbols.flatMap((symbol, wire) =>
      symbol && CONTROL_SYMBOLS.has(symbol) ? [`q${wire} ${symbol}`] : [],
    );
    const covered = new Set<number>();
    const gate = (wire: number, metaclass: string, symbol: string, gateWires: number[]) => {
      gateWires.forEach((w) => covered.add(w));
      const metadata = model?.gateMetadata?.[`${column}_${wire}`];
      const label = typeof metadata?.label === 'string' && metadata.label ? metadata.label : symbol;
      result.set(`${diagramId}:gate:${column}:${wire}`, {
        elementType: metaclass,
        name: label,
        parentElementId: `${diagramId}:qubit:${wire}`,
        rank: 1,
        features: {
          name: value(label),
          symbol: value(symbol),
          ...(gateWires.length > 1 ? { wires: value(gateWires.map((w) => `q${w}`).join(', ')) } : {}),
          ...(controls.length > 0 ? { controls: value(controls.join(', ')) } : {}),
        },
      });
    };
    // Two-wire gates: one per kind, at the first wire carrying it.
    for (const [kindSymbols, metaclass] of PAIR_GATES) {
      const kindWires = symbols.flatMap((symbol, wire) => (symbol && kindSymbols.includes(symbol) ? [wire] : []));
      if (kindWires.length > 0) gate(kindWires[0], metaclass, symbols[kindWires[0]]!, kindWires.slice(0, 2));
      kindWires.forEach((w) => covered.add(w));
    }
    symbols.forEach((symbol, wire) => {
      if (!symbol || covered.has(wire) || CONTROL_SYMBOLS.has(symbol) || PAIR_METACLASS.has(symbol)) return;
      const metadata = model?.gateMetadata?.[`${column}_${wire}`];
      const isFunction = symbol.startsWith('__FUNC__') || metadata?.isFunctionGate === true;
      if (metadata?.nestedCircuit || metadata?.isFunctionGate || isFunction) {
        // A function gate spans `height` wires from this one; without a height, the wires with the same symbol.
        const height = typeof metadata?.height === 'number' && metadata.height > 1 ? Math.floor(metadata.height) : 0;
        const gateWires =
          height > 0
            ? Array.from({ length: height }, (_, i) => wire + i)
            : symbols.flatMap((other, w) => (w === wire || (isFunction && !metadata && other === symbol) ? [w] : []));
        gate(wire, metadata?.nestedCircuit ? 'FunctionGate' : 'CustomGate', symbol, gateWires);
        return;
      }
      gate(wire, gateMetaclass(symbol), symbol, [wire]);
    });
  });
  return result;
}

/* ------------------------------------------------------------------ knowledge graphs */

export interface KnowledgeGraphModelLike {
  nodes?: Array<{
    id: string;
    nodeType?: string;
    label?: string;
    iri?: string;
    value?: string;
    datatype?: string;
    metadata?: Record<string, unknown>;
  }>;
  edges?: Array<{ id: string; source: string; target: string; label?: string; iri?: string }>;
}

/** KG node type -> B-UML metaclass (`besser/BUML/metamodel/kg/knowledge_graph.py`). */
const KG_METACLASSES: Record<string, string> = {
  class: 'KGClass',
  individual: 'KGIndividual',
  property: 'KGProperty',
  literal: 'KGLiteral',
  blank: 'KGBlank',
  nodeConstraint: 'KGNodeConstraint',
  propertyConstraint: 'KGPropertyConstraint',
};

/** The nodes and edges of a knowledge graph; layout (positions) and view settings (`settings`) are left out. */
export function snapshotKnowledgeGraph(model: KnowledgeGraphModelLike | null | undefined): Map<string, Snapshot> {
  const result = new Map<string, Snapshot>();
  const nodes = Array.isArray(model?.nodes) ? model!.nodes : [];
  const names = new Map(nodes.map((n) => [n.id, n.label ?? '']));
  for (const node of nodes) {
    const constraints = node.metadata?.constraintSpecs;
    result.set(node.id, {
      elementType: KG_METACLASSES[node.nodeType ?? ''] ?? 'KGNode',
      name: node.label ?? '',
      parentElementId: null,
      rank: 0,
      features: {
        name: value(node.label),
        iri: value(node.iri),
        value: value(node.value),
        datatype: value(node.datatype),
        ...(constraints !== undefined ? { constraints: value(JSON.stringify(constraints)) } : {}),
      },
    });
  }
  for (const edge of Array.isArray(model?.edges) ? model!.edges : []) {
    const label = edge.label || `${names.get(edge.source) ?? '?'} → ${names.get(edge.target) ?? '?'}`;
    result.set(edge.id, {
      elementType: 'KGEdge',
      name: label,
      parentElementId: null,
      rank: 1,
      features: {
        name: value(edge.label),
        iri: value(edge.iri),
        source: reference(edge.source, names),
        target: reference(edge.target, names),
      },
    });
  }
  return result;
}
