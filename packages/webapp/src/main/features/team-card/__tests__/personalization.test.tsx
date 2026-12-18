import React from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { describe, expect, it } from 'vitest';
import { UMLObjectNameUpdate } from '../../../../../../editor/src/main/packages/uml-object-diagram/uml-object-name/uml-object-name-update';
import { UMLUserModelName } from '../../../../../../editor/src/main/packages/user-modeling/uml-user-model-name/uml-user-model-name';
import { I18nProvider } from '../../../../../../editor/src/main/components/i18n/i18n-provider';
import { Theme } from '../../../../../../editor/src/main/components/theme/theme';

function renderElement(enablePersonalization: boolean) {
  const element = new UMLUserModelName({ name: 'Participant', className: 'Participant' });
  const store = configureStore({ reducer: () => ({ elements: {}, selected: [], diagram: { type: 'UserDiagram' }, editor: { enablePersonalization } }) });
  return render(<Provider store={store}><Theme styles={undefined}><I18nProvider locale={'en' as any}>
    <UMLObjectNameUpdate element={element as any} />
  </I18nProvider></Theme></Provider>);
}

describe('Team Card personalization', () => {
  it('hides the control for team elements and retains it for user profile elements', () => {
    const view = renderElement(false);
    expect(screen.queryByText('Personalization')).not.toBeInTheDocument();
    view.unmount();
    renderElement(true);
    expect(screen.getByText('Personalization')).toBeInTheDocument();
  });
});
