/**
 * The indicator beside the composer says where the next change goes once the
 * project has a generated app, and one click switches it. It never blocks sending.
 */
import React from 'react';
import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ChangeTargetChip } from '../ChangeTargetChip';
import { workspaceReducer } from '../../../../app/store/workspaceSlice';
import { specDrivenReducer } from '../../../spec-driven';
import { createDefaultProject } from '../../../../shared/types/project';
import { writeProjectLastRun } from '../../../../shared/services/storage/specDrivenRunRecords';
import { readChangeTargetChoice, writeChangeTargetChoice } from '../../../../shared/services/storage/assistantStorage';

const RUN = 'a'.repeat(32);
const project = createDefaultProject('Shop', '', '');

const renderChip = () => {
  const workspace = { ...workspaceReducer(undefined, { type: 'init' }), project };
  const store = configureStore({
    reducer: combineReducers({ workspace: workspaceReducer, specDriven: specDrivenReducer }),
    preloadedState: { workspace } as never,
  });
  return render(
    <Provider store={store}>
      <form
        onSubmit={() => {
          throw new Error('the chip must not submit');
        }}
      >
        <ChangeTargetChip />
      </form>
    </Provider>,
  );
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(cleanup);

describe('ChangeTargetChip', () => {
  it('is not shown without a generated app', () => {
    renderChip();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says the app after a run, and one click switches to the model', () => {
    writeProjectLastRun(project.id, RUN, 1_000);
    renderChip();
    const chip = screen.getByRole('button');
    expect(chip).toHaveAttribute('type', 'button');
    expect(chip).toHaveTextContent('the app');
    fireEvent.click(chip);
    expect(screen.getByRole('button')).toHaveTextContent('the model');
    expect(readChangeTargetChoice(project.id)).toEqual({ runId: RUN, target: 'model' });
  });

  it('follows a choice made on the other surface', () => {
    writeProjectLastRun(project.id, RUN, 1_000);
    renderChip();
    act(() => writeChangeTargetChoice(project.id, { runId: RUN, target: 'model' }));
    expect(screen.getByRole('button')).toHaveTextContent('the model');
  });
});
