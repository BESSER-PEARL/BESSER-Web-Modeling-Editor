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
import { createTeamMetamodel } from '../team-metamodel';

describe('Team Card enumeration controls', () => {
  it('shows an existing non-enumeration value and allows selecting a listed value', () => {
    diagramBridge.setClassDiagramData(createTeamMetamodel());
    const onChange = vi.fn();
    const props: any = { id: 'value', value: 'value = Hybrid', element: { id: 'value', type: 'UserModelAttribute', attributeId: 'team-card-Workplace_Type-value' }, onChange, onDelete: () => () => {}, onRefChange: () => {}, onSubmitKeyUp: () => {} };
    render(<ThemeProvider theme={defaults()}><I18nProvider value={{ translate: key => key }}><Provider store={createReduxStore()}><AttributeUpdate {...props} /></Provider></I18nProvider></ThemeProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Hybrid' }));
    expect(screen.getByRole('option', { name: 'remote' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'hybrid' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'hybrid' }));
    expect(onChange).toHaveBeenCalledWith('value', expect.objectContaining({ name: 'value == hybrid' }));
  });
});
