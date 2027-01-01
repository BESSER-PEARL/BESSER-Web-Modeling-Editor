import { beforeEach, describe, expect, it } from 'vitest';
import { TemplateFactory } from '../create-diagram-from-template-modal/template-factory';
import {
  FULL_PROJECT_DIAGRAM_TYPE,
  SoftwarePatternCategory,
  SoftwarePatternType,
} from '../create-diagram-from-template-modal/software-pattern/software-pattern-types';
import { importProjectFromJson } from '../../../shared/services/project-import/projectImport';
import bundle from '../../../templates/pattern/project/museum_agent_gui.json';

/** The state the museum agent answers `message` from, when `message` is a training phrase word for word. */
const answeringState = (message: string) => {
  const { nodes, edges, components } = bundle.project.diagrams.AgentDiagram[0].model as any;
  const intent: any = Object.values(components).find(
    (entry: any) => entry.type === 'AgentIntent' && entry.bodies.some((id: string) => components[id].name === message),
  );
  const { target } = edges.find((edge: any) => intent && edge.data.predefined?.intentName === intent.name) ?? {};
  return nodes.find((node: any) => node.id === target)?.data.name;
};

describe('Museum Agent and GUI template', () => {
  beforeEach(() => localStorage.clear());

  // The classifier is trained anew at every start: only a training phrase gets the same answer each time. Its stemmer
  // tells "Opening" from "opening", so the capital counts.
  it('has a chat that answers the words its page offers', () => {
    const offered = ['Exhibits', 'Opening hours', 'Tickets', 'Directions'];
    expect(JSON.stringify(bundle.project.diagrams.GUINoCodeDiagram)).toContain(offered.join(' · '));
    expect(offered.map((word) => answeringState(word) ?? answeringState(word.toLowerCase()))).toEqual([
      'Exhibits', 'OpeningHours', 'Pricing', 'Navigation',
    ]);
    expect(answeringState('Opening hours')).toBe('OpeningHours');
    expect(answeringState('Admission')).toBe('Pricing');
    expect(['is there an elevator?', 'is there a lift?'].map(answeringState)).toEqual(['Navigation', 'Navigation']);
  });

  it('registers and imports a project containing its agent, GUI, and class diagram', async () => {
    const template = TemplateFactory.createSoftwarePattern(SoftwarePatternType.MUSEUM_AGENT_GUI);
    expect(template.diagramType).toBe(FULL_PROJECT_DIAGRAM_TYPE);
    expect(template.softwarePatternCategory).toBe(SoftwarePatternCategory.FULL_PROJECT);
    expect(template.diagram).toBe(bundle);

    const file = new File([JSON.stringify(bundle)], 'museum_agent_gui.json', { type: 'application/json' });
    const project = await importProjectFromJson(file);
    expect(project.name).toBe('Luxembourg Museum');
    expect(project.diagrams.AgentDiagram).toHaveLength(1);
    expect(project.diagrams.GUINoCodeDiagram).toHaveLength(1);
    expect(project.diagrams.ClassDiagram).toHaveLength(1);
    expect(project.diagrams.AgentDiagram[0]).toEqual(bundle.project.diagrams.AgentDiagram[0]);
    expect(project.diagrams.GUINoCodeDiagram[0]).toEqual(bundle.project.diagrams.GUINoCodeDiagram[0]);
  });
});
