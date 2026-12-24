/**
 * The circuit format written by serializeCircuit is read by deserializeCircuit, by the backend and by the assistant.
 * `fixtures/quantum_editor_circuits.json` is what the editor writes for every gate; the BESSER backend tests keep a
 * copy of it (tests/utilities/web_modeling_editor/backend/fixtures), so copy it there when it changes.
 */
import { describe, expect, it } from 'vitest';
import { GATES, TOOLBOX_GROUPS } from '../constants';
import { EXAMPLE_CIRCUITS } from '../exampleCircuits';
import type { Circuit, Gate, GateType } from '../types';
import { deserializeCircuit, serializeCircuit } from '../utils';

const definition = (type: GateType): Gate => GATES.find((gate) => gate.type === type)!;

/** A column of gates, each at its wire, with the cells it covers marked as the canvas marks them. */
const column = (wires: number, placed: Array<[number, GateType, number?]>) => {
  const gates: Array<Gate | null> = Array(wires).fill(null);
  for (const [row, type, height = definition(type).height ?? 1] of placed) {
    gates[row] = { ...definition(type), height };
    for (let i = 1; i < height; i++) gates[row + i] ??= { id: 'o', type: 'OCCUPIED', label: '', height: 1 } as Gate;
  }
  return { gates };
};
const circuit = (wires: number, ...columns: Array<{ gates: Array<Gate | null> }>): Circuit => ({ columns, qubitCount: wires });

/** What is drawn: type, first wire and height of each gate, column by column. */
const drawn = ({ columns }: Circuit) =>
  columns.map(({ gates }) => gates.flatMap((gate, row) => (gate && gate.type !== 'OCCUPIED' ? [[row, gate.type, gate.height ?? 1]] : [])));

const stored = (value: Circuit): Circuit => deserializeCircuit(JSON.parse(JSON.stringify(serializeCircuit(value))));

describe('the stored circuit format', () => {
  // A saved circuit came back with other gates: XOR as X, -1 as a decrement, Deinterleave as Interleave,
  // and every gate with the height the palette gives it.
  it.each(GATES.map((gate) => gate.type))('keeps the gate %s and its height', (type) => {
    const height = definition(type).height ?? 1;
    const original = circuit(height + 2, column(height + 2, [[0, type]]), column(height + 2, [[0, type, height + 1]]));
    expect(drawn(stored(original))).toEqual(drawn(original));
  });

  it('keeps a control between the two wires of a swap', () => {
    const original = circuit(4, column(4, [[1, 'CONTROL'], [0, 'SWAP', 3]]));
    expect(serializeCircuit(original).cols).toEqual([['Swap', '•', 1, 1]]);
    expect(drawn(stored(original))).toEqual(drawn(original));
  });

  it('keeps two swaps in one column', () => {
    const original = circuit(5, column(5, [[0, 'SWAP', 2], [2, 'SWAP', 3]]));
    expect(drawn(stored(original))).toEqual(drawn(original));
  });

  // Wires added below the last gate were gone after a reload.
  it('keeps the wires below the last gate', () => {
    expect(stored(circuit(6, column(2, [[0, 'H']]))).qubitCount).toBe(6);
  });

  it('keeps a function gate that is named like a gate', () => {
    const named: Gate = { ...definition('FUNCTION'), label: 'H', height: 3, isFunctionGate: true };
    const back = stored({ columns: [{ gates: [named, null, null] }], qubitCount: 3 }).columns[0].gates[0]!;
    expect([back.type, back.label, back.height, back.isFunctionGate]).toEqual(['FUNCTION', 'H', 3, true]);
  });

  it('is the format the backend tests read', async () => {
    // Each gate at its palette height under a control, and once more a wire taller if it can be resized.
    const gates = Object.fromEntries(GATES.map(({ type, height = 1, canResize }) => {
      const taller = canResize ? height + 1 : height;
      return [type, serializeCircuit(circuit(height + 2, column(height + 2, [[0, 'CONTROL'], [1, type]]), column(height + 2, [[1, type, taller]])))];
    }));
    const examples = Object.fromEntries(EXAMPLE_CIRCUITS.map((example) => [example.name, serializeCircuit(example.circuit)]));
    await expect(`${JSON.stringify({ gates, examples }, null, 1)}\n`).toMatchFileSnapshot('./fixtures/quantum_editor_circuits.json');
  });
});

describe('circuits written by others', () => {
  it('reads a swap written as one cell on each of its wires', () => {
    expect(drawn(deserializeCircuit({ cols: [['Swap', '•', 'Swap']] }))).toEqual([[[0, 'SWAP', 3], [1, 'CONTROL', 1]]]);
  });

  it('reads <<N, how Interleave was saved, and << as a rotation', () => {
    expect(drawn(deserializeCircuit({ cols: [['<<4', 1, 1, 1, '<<', 1]] }))).toEqual([
      [[0, 'INTERLEAVE', 4], [4, 'ROTATE_BITS_LEFT', 2]],
    ]);
  });

  it('ignores the metadata of a gate that another one replaced', () => {
    const model = { cols: [['H', 1, 1]], gateMetadata: { '0_0': { type: 'QFT', height: 3 } } };
    expect(drawn(deserializeCircuit(model))).toEqual([[[0, 'H', 1]]]);
  });
});

describe('the wires a gate is stored with', () => {
  // A B-UML import can hold a gate on one wire that the palette draws over two; the first save dropped its height.
  it('keeps a gate on one wire that the palette draws over two', () => {
    const model = { cols: [['A < B', 1]], gateMetadata: { '0_0': { type: 'COMPARE', height: 1 } } };
    expect(drawn(stored(deserializeCircuit(model)))).toEqual([[[0, 'COMPARE', 1]]]);
  });

  // The assistant puts a function of two wires on the last wire. The editor drew it below the circuit and stored
  // it so, and the project could not be exported.
  it('adds the wires a stored gate needs below the last one', () => {
    const model = {
      cols: [['H', 1], [1, '__FUNC__f']],
      gateMetadata: { '1_1': { type: 'FUNCTION', label: 'f', isFunctionGate: true, height: 2 } },
      qubitCount: 2,
      initialStates: ['|1⟩', '|0⟩'],
    };
    const opened = deserializeCircuit(model);
    expect(opened.qubitCount).toBe(3);
    expect(opened.initialStates).toEqual(['|1⟩', '|0⟩', '|0⟩']);
    expect(opened.columns.map(({ gates }) => gates.length)).toEqual([3, 3]);
    expect(serializeCircuit(opened).cols).toEqual([['H', 1, 1], [1, '__FUNC__f', 1]]);
  });

  it('adds no more wires than dropping a gate does', () => {
    const model = { cols: [['QFT', 1]], gateMetadata: { '0_0': { type: 'QFT', height: 1000 } } };
    expect(deserializeCircuit(model).qubitCount).toBe(16);
  });

  // Without a height the palette's was used, over other gates and below the last wire; the backend uses the free wires.
  it('draws a gate without a stored height on the free wires only', () => {
    expect(drawn(deserializeCircuit({ cols: [['QFT', 'H'], [1, 'QFT'], ['+AB', 1]] }))).toEqual([
      [[0, 'QFT', 1], [1, 'H', 1]], [[1, 'QFT', 1]], [[0, 'ADD_AB', 2]],
    ]);
  });
});

describe('gates the palette lacks', () => {
  // They are shown as function gates, and one save made them custom gates: an imported Rx or RXX lost its meaning.
  it('saves them with the symbol they had', () => {
    const model = {
      cols: [['•', 'Rx', 'RXX', 'RXX', 'POST_SELECT_X_ON'], ['InputA', 1, 1, 1, 1]],
      gateMetadata: { '1_0': { type: 'InputA', height: 3 } },
    };
    const saved = serializeCircuit(deserializeCircuit(model));
    expect(saved.cols).toEqual(model.cols);
    expect(saved.gateMetadata).toEqual(model.gateMetadata);
  });

  it('makes one a function when it gets a circuit of its own', () => {
    const opened = deserializeCircuit({ cols: [['Rx']] });
    opened.columns[0].gates[0]!.nestedCircuit = circuit(1, column(1, [[0, 'H']]));
    expect(serializeCircuit(opened).cols).toEqual([['__FUNC__Rx']]);
  });
});

describe('the palette', () => {
  // S and V were listed under types that no gate has, so the palette left them out.
  it('has a gate for every entry', () => {
    const types = new Set<string>(GATES.map((gate) => gate.type));
    expect(TOOLBOX_GROUPS.flatMap((group) => group.gates).filter((type) => !types.has(type))).toEqual([]);
  });
});
