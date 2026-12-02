import { describe, it, expect } from 'vitest';
import { DEFAULT_DIAGRAM_TITLES, isDefaultDiagramTitle, nextDiagramTitle } from '../diagramTitles';
import { isDefaultProjectName } from '../projectName';
import { ALL_DIAGRAM_TYPES, createDefaultProject } from '../../types/project';

describe('nextDiagramTitle', () => {
  it('matches the first-diagram titles of a default project', () => {
    const project = createDefaultProject('P', '', '');
    for (const type of ALL_DIAGRAM_TYPES) {
      expect(DEFAULT_DIAGRAM_TITLES[type]).toBe(project.diagrams[type][0].title);
    }
  });

  it('numbers from the default title', () => {
    expect(nextDiagramTitle('ClassDiagram', ['Class Diagram'])).toBe('Class Diagram 2');
    expect(nextDiagramTitle('StateMachineDiagram', ['State Machine Diagram'])).toBe('State Machine Diagram 2');
    expect(nextDiagramTitle('QuantumCircuitDiagram', ['Quantum Circuit'])).toBe('Quantum Circuit 2');
    expect(nextDiagramTitle('ClassDiagram', ['Class Diagram', 'Class Diagram 2'])).toBe('Class Diagram 3');
  });

  it('bumps past a taken number (case-insensitive)', () => {
    expect(nextDiagramTitle('ClassDiagram', ['Class Diagram', 'class diagram 2 '])).toBe('Class Diagram 3');
    expect(nextDiagramTitle('ClassDiagram', ['Orders', 'Class Diagram 2', 'Class Diagram 3'])).toBe('Class Diagram 4');
  });

  it('uses the bare default title for an empty type', () => {
    expect(nextDiagramTitle('ObjectDiagram', [])).toBe('Object Diagram');
  });
});

describe('editor default names (G48)', () => {
  it('tells the titles the editor gave a diagram from ones the user chose', () => {
    expect(isDefaultDiagramTitle('ClassDiagram', 'Class Diagram')).toBe(true);
    expect(isDefaultDiagramTitle('ClassDiagram', ' class diagram 3 ')).toBe(true);
    expect(isDefaultDiagramTitle('ClassDiagram', 'Class Diagram of the shop')).toBe(false);
    expect(isDefaultDiagramTitle('ClassDiagram', 'Hotel')).toBe(false);
  });

  it('tells the project name the editor pre-fills from one the user chose', () => {
    expect(isDefaultProjectName('New_Project')).toBe(true);
    expect(isDefaultProjectName('new project')).toBe(true);
    expect(isDefaultProjectName('Quiz')).toBe(false);
  });
});
