import { describe, it, expect } from 'vitest';
import {
  AGENT_CATEGORY_TOKENS,
  AGENTIC_EDGE_KIND_TOKENS,
  CAPABILITY_TOKENS,
  COMPONENT_STEREOTYPE_PRESETS,
  DEFAULT_COMPONENT_AGENT_ROLE,
  getComponentAgentRole,
  isAgentStereotype,
  isAgenticEdgeStereotype,
  isValidComponentRoleEdge,
  stereotypeTokens,
} from '@besser/wme';

/**
 * Guards the agentic token contract. The token strings
 * mirror the BESSER metamodel enums in
 * uml_component/agentic.py — these tests fail if the WME side drifts.
 */
describe('agentic token vocabulary', () => {
  it('defaults new agents to solution and keeps none out of the role presets', () => {
    expect([...AGENT_CATEGORY_TOKENS]).toEqual(['solution', 'supervision']);
    expect(DEFAULT_COMPONENT_AGENT_ROLE).toBe('solution');
    expect(COMPONENT_STEREOTYPE_PRESETS).not.toContain('none');
  });

  it('offers the five Chapter 5 relationship kinds', () => {
    expect([...AGENTIC_EDGE_KIND_TOKENS]).toEqual([
      'knows',
      'uses',
      'supervises',
      'submits',
      'collaborates',
    ]);
  });

  it('allows collaboration only between distinct agents with the same role', () => {
    for (const role of [...AGENT_CATEGORY_TOKENS, 'none'] as const) {
      expect(isValidComponentRoleEdge('collaborates', role, role, true)).toBe(true);
      expect(isValidComponentRoleEdge('collaborates', role, role, false)).toBe(false);
    }
    expect(isValidComponentRoleEdge('collaborates', 'solution', 'supervision')).toBe(false);
    expect(isValidComponentRoleEdge('collaborates', 'none', 'solution')).toBe(false);
    expect(isValidComponentRoleEdge('collaborates', undefined, undefined)).toBe(false);
  });

  it('reads the backend-only consensus and collaboration categories as agent roles', () => {
    expect(getComponentAgentRole('consensus')).toBe('consensus');
    expect(getComponentAgentRole('collaboration, external')).toBe('collaboration');
    expect(isValidComponentRoleEdge('collaborates', getComponentAgentRole('consensus'), getComponentAgentRole('consensus'))).toBe(true);
  });

  it('stereotypeTokens splits on commas and whitespace, lowercased', () => {
    expect(stereotypeTokens('Solution, External')).toEqual(['solution', 'external']);
    expect(stereotypeTokens('  «knows»   uses ')).toEqual(['knows', 'uses']);
    expect(stereotypeTokens('')).toEqual([]);
    expect(stereotypeTokens(undefined)).toEqual([]);
  });

  it('isAgentStereotype is true only for an AgentCategory token (human removed)', () => {
    expect(isAgentStereotype('solution')).toBe(true);
    expect(isAgentStereotype('supervision, external')).toBe(true);
    expect(isAgentStereotype('none')).toBe(true);
    expect(isAgentStereotype('skill solution')).toBe(false);
    expect(isAgentStereotype('human')).toBe(false); // removed agent token
    expect(isAgentStereotype('actor')).toBe(false); // alias of the removed token
    expect(isAgentStereotype('skill, human')).toBe(false); // neither token is an agent
    expect(isAgentStereotype('skill')).toBe(false); // a capability, not an agent
    expect(isAgentStereotype('external')).toBe(false); // locality, not an agent
    expect(isAgentStereotype('')).toBe(false);
  });

  it('isAgenticEdgeStereotype is true only for an AgenticEdgeKind token', () => {
    expect(isAgenticEdgeStereotype('knows')).toBe(true);
    expect(isAgenticEdgeStereotype('submits')).toBe(true);
    for (const retired of ['delegates', 'revises', 'has', 'granted', 'implements']) {
      expect(isAgenticEdgeStereotype(retired)).toBe(false);
    }
    expect(isAgenticEdgeStereotype('HTTPS')).toBe(false);
    expect(isAgenticEdgeStereotype('')).toBe(false);
  });

  it('CAPABILITY_TOKENS includes the LLM/DB/RAG resource tokens', () => {
    expect([...CAPABILITY_TOKENS]).toEqual(['skill', 'tool', 'llm', 'db', 'rag']);
  });

  it('llm/db/rag are capabilities, not agents (no bot overlay)', () => {
    expect(isAgentStereotype('llm')).toBe(false);
    expect(isAgentStereotype('db')).toBe(false);
    expect(isAgentStereotype('rag')).toBe(false);
  });
});
