import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from 'styled-components';
import { Provider } from 'react-redux';
import { createReduxStore } from '../../../../../../editor/src/main/components/store/model-store';
import { defaults } from '../../../../../../editor/src/main/components/theme/styles';
import { I18nProvider } from '../../../../../../editor/src/main/components/i18n/i18n-context';
import { diagramBridge } from '../../../../../../editor/src/main/services/diagram-bridge/diagram-bridge-service';
import AttributeUpdate from '../../../../../../editor/src/main/packages/user-modeling/uml-user-model-attribute/uml-user-model-attribute-update';
import { createTeamMetamodel, updateGroupIcons } from '../team-metamodel';

function renderDate(attributeId: string, value: string) {
  diagramBridge.setClassDiagramData(createTeamMetamodel());
  const onChange = vi.fn();
  const props: any = { id: 'value', value, element: { id: 'value', type: 'UserModelAttribute', attributeId }, onChange, onDelete: () => () => {}, onRefChange: () => {}, onSubmitKeyUp: () => {} };
  render(<ThemeProvider theme={defaults()}><I18nProvider value={{ translate: key => key }}><Provider store={createReduxStore()}><AttributeUpdate {...props} /></Provider></I18nProvider></ThemeProvider>);
  return onChange;
}

describe('Team Card date controls', () => {
  it.each(['Group', 'Participant'])('uses a date input for %s dates and stores ISO dates', (owner) => {
    const onChange = renderDate(`team-card-${owner}-startDate`, 'startDate = 2026-12-09');
    const input = screen.getByLabelText('startDate') as HTMLInputElement;
    expect(input.type).toBe('date');
    expect(input.value).toBe('2026-12-09');
    fireEvent.change(input, { target: { value: '2027-01-05' } });
    expect(onChange).toHaveBeenCalledWith('value', expect.objectContaining({ name: 'startDate == 2027-01-05' }));
  });
  it('displays an existing non-ISO date without changing it', () => {
    const onChange = renderDate('team-card-Group-endDate', 'endDate = 31/12/2026');
    expect(screen.getByText('31/12/2026')).toBeInTheDocument();
    expect((screen.getByLabelText('endDate') as HTMLInputElement).value).toBe('');
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onChange).toHaveBeenCalledWith('value', expect.objectContaining({ name: 'endDate == ' }));
  });
  it('rebinds existing date attributes without changing their values', () => {
    const model: any = { elements: {
      p: { id: 'p', type: 'UserModelName', className: 'Participant', attributes: ['date'] },
      date: { id: 'date', type: 'UserModelAttribute', owner: 'p', name: 'endDate = 2026-12-09' },
    }, relationships: {} };
    const updated: any = updateGroupIcons(model, createTeamMetamodel());
    expect(updated.elements.date).toMatchObject({ name: 'endDate = 2026-12-09', attributeId: 'team-card-Participant-endDate' });
  });
});
