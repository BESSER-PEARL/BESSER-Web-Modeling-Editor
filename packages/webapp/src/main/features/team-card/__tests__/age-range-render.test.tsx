import React from 'react';
import { render } from '@testing-library/react';
import { Provider } from 'react-redux';
import { ThemeProvider } from 'styled-components';
import { describe, expect, it } from 'vitest';
import { defaults } from '../../../../../../editor/src/main/components/theme/styles';
import { createReduxStore } from '../../../../../../editor/src/main/components/store/model-store';
import { settingsService } from '../../../../../../editor/src/main/services/settings/settings-service';
import { UMLClassifierMemberComponentIcon } from '../../../../../../editor/src/main/packages/common/uml-classifier/uml-classifier-member-component-icon';

it('renders an age range cue when the parent stores the icon child ID', () => {
  const previous = settingsService.shouldShowIconView();
  settingsService.updateSetting('showIconView', true);
  try {
    const icon: any = { id: 'icon', owner: 'age', type: 'UserModelIcon', icon: '<svg width="48" height="48" viewBox="0 0 24 24"><path d="M1 1"/></svg>', bounds: { x: 0, y: 0, width: 100, height: 100 } };
    const elements: any = {
      age: { id: 'age', type: 'UserModelName', className: 'Age_Range', icon: 'icon' },
      icon,
      min: { id: 'min', owner: 'age', type: 'UserModelAttribute', name: 'minimum = 25' },
      max: { id: 'max', owner: 'age', type: 'UserModelAttribute', name: 'maximum = 36' },
    };
    const store = createReduxStore({ elements });
    const { container } = render(<ThemeProvider theme={defaults()}><Provider store={store}><svg><UMLClassifierMemberComponentIcon element={icon} /></svg></Provider></ThemeProvider>);
    expect(container.querySelector('text')?.textContent).toBe('25–36');
  } finally { settingsService.updateSetting('showIconView', previous); }
});
