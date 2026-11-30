import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { GatewayGovernanceDialog } from '../GatewayGovernanceDialog';
import { parseGovernance } from '../parse';
import { serializeGovernance } from '../serialize';
import { createFromTemplate, governanceTemplates } from '../templates';
import type { TemplateId } from '../templates';

const dsl = `// Generated from a merging gateway
Scopes:
    Tasks: MergeDecision
Participants:
    Individuals: (Agent) Reviewer { confidence: 0.93 }
MajorityPolicy MergePolicy {
    Scope: MergeDecision
    DecisionType as BooleanDecision
    Participant list: Reviewer
    Conditions:
        Deadline: 2 days, 29/02/2028
        LabelCondition pre include: ready
    Parameters: ratio: 0.5
}`;
const request = { gatewayId: 'merge', gatewayName: 'Merge decision', dsl };

function mount(source = dsl) {
  const onApply = vi.fn((_dsl: string) => true);
  const onClose = vi.fn();
  render(<GatewayGovernanceDialog request={{ ...request, dsl: source }} onApply={onApply} onClose={onClose} />);
  return { onApply, onClose };
}

describe('Gateway governance dialog', () => {
  it('keeps the original text when applying without changing the policy', () => {
    const { onApply, onClose } = mount();
    expect(screen.getByRole('dialog', { name: 'Edit governance policy' })).toBeVisible();
    expect(screen.getByText('Changes apply to the merging gateway “Merge decision”.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Apply to gateway' }));
    expect(onApply).toHaveBeenCalledWith(dsl);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('populates fields from saved DSL and applies in-place changes only after saving the entry', () => {
    const { onApply } = mount();
    fireEvent.click(screen.getByRole('button', { name: 'Single policies' }));
    fireEvent.click(screen.getByRole('button', { name: /^Edit MergePolicy/ }));
    const policy = within(screen.getByRole('region', { name: 'Single policies' }));
    expect(policy.getByRole('checkbox', { name: 'Reviewer' })).toBeChecked();
    const ratio = policy.getByRole('spinbutton', { name: 'Voting ratio' });
    expect(ratio).toHaveValue(0.5);
    fireEvent.change(ratio, { target: { value: '0.75' } });
    expect(screen.getByRole('button', { name: 'Apply to gateway' })).toBeDisabled();
    fireEvent.click(policy.getByText('Conditions', { selector: 'summary' }));
    fireEvent.click(policy.getByRole('button', { name: /^Edit Deadline/ }));
    expect(policy.getByRole('textbox', { name: 'Date' })).toHaveValue('29/02/2028');
    fireEvent.change(policy.getByRole('spinbutton', { name: 'Offset' }), { target: { value: '3' } });
    fireEvent.click(policy.getByRole('button', { name: 'Save condition' }));
    fireEvent.click(policy.getByRole('button', { name: 'Save changes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply to gateway' }));
    expect(onApply).toHaveBeenCalledOnce();
    expect(onApply.mock.calls[0]?.[0]).toContain('ratio : 0.75');
    expect(onApply.mock.calls[0]?.[0]).toContain('Deadline: 3 days, 29/02/2028');
  });

  it('cancels a new policy without writing to the gateway', () => {
    const { onApply, onClose } = mount('');
    expect(screen.getByRole('button', { name: 'Apply to gateway' })).toBeDisabled();
    fireEvent.change(screen.getByRole('combobox', { name: 'Template' }), { target: { value: 'majority' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply template' }));
    expect(screen.getByRole('button', { name: 'Apply to gateway' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onApply).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('leaves unsupported DSL available in the gateway panel', () => {
    const { onApply } = mount(dsl.replace('Deadline:', 'Deadline namedDeadline:'));
    expect(screen.getByRole('alert')).toHaveTextContent('near line 11');
    expect(screen.queryByRole('button', { name: 'Apply to gateway' })).toBeNull();
    expect(onApply).not.toHaveBeenCalled();
  });
});

describe('Governance DSL reader', () => {
  const templates = Object.keys(governanceTemplates) as TemplateId[];
  it.each(templates)('round-trips the %s template', (name) => {
    const source = serializeGovernance(createFromTemplate(name, { platform: 'GitLab', path: 'owner/group/repo' }));
    const parsed = parseGovernance(source);
    expect(parsed.line).toBeUndefined();
    expect(parsed.document && serializeGovernance(parsed.document, parsed.policyOrder)).toEqual(source);
  });

  it('keeps composed policy order, phase settings, and the DSL default for carry over', () => {
    const source = dsl.replace(
      'MajorityPolicy MergePolicy',
      `ComposedPolicy JointDecision {
      Scope: MergeDecision
      Order: Execution: parallel RequireAll: false
      Phases { ConsensusPolicy PhaseOne { DecisionType as BooleanDecision Participant list: Reviewer } }
    }
    MajorityPolicy MergePolicy`,
    );
    const parsed = parseGovernance(source);
    expect(parsed.policyOrder).toEqual(['JointDecision', 'MergePolicy']);
    expect(parsed.document?.composedPolicies[0]).toMatchObject({
      execution: 'parallel',
      requireAll: false,
      carryOver: false,
    });
    if (!parsed.document) throw new Error('Expected to parse the composed policy');
    expect(serializeGovernance(parsed.document, parsed.policyOrder)).toMatch(
      /ComposedPolicy JointDecision[\s\S]*MajorityPolicy MergePolicy/,
    );
  });

  it.each([
    dsl.replace('Reviewer\n    Conditions', 'Reviewer as Voter\n    Conditions'),
    dsl.replace('Tasks: MergeDecision', 'Tasks: MergeDecision : Issue'),
    dsl.replace('Deadline:', 'AppealRight:'),
    dsl + '\nUnexpected',
  ])('rejects unsupported or extra syntax', (source) => {
    expect(parseGovernance(source).document).toBeUndefined();
  });
});
