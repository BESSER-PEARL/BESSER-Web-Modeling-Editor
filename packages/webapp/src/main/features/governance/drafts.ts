import { createSlice } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';
import { emptyDraft } from './model';
import type { GovernanceDraft } from './model';

type Drafts = Record<string, GovernanceDraft>;

const governanceSlice = createSlice({
  name: 'governance',
  initialState: {} as Drafts,
  reducers: {
    updateGovernanceDraft(state, action: PayloadAction<{ projectId: string; changes: Partial<GovernanceDraft> }>) {
      const { projectId, changes } = action.payload;
      const key = `project:${projectId}`;
      state[key] = { ...(state[key] ?? emptyDraft), ...changes };
    },
  },
});

export const { updateGovernanceDraft } = governanceSlice.actions;
export const governanceReducer = governanceSlice.reducer;

export const selectGovernanceDraft = (state: { governance: Drafts }, projectId: string) =>
  state.governance[`project:${projectId}`] ?? emptyDraft;
