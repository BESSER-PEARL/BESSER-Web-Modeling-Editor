import { configureStore } from '@reduxjs/toolkit';
import { workspaceReducer, updateDiagramModelThunk } from './workspaceSlice';
import { setProfileRepairHost } from '../../shared/services/validation/profileRepairHost';
import { errorReducer } from './errorManagementSlice';
import { specDrivenReducer } from '../../features/spec-driven/state/specDrivenSlice';
import { agentSimulationReducer } from '../../features/agent-simulation/agentSimulationSlice';
import { governanceReducer } from '../../features/governance';

export const store = configureStore({
  reducer: {
    workspace: workspaceReducer,
    errors: errorReducer,
    specDriven: specDrivenReducer,
    agentSimulation: agentSimulationReducer,
    governance: governanceReducer,
  },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware(),
  devTools: !import.meta.env.PROD,
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

setProfileRepairHost({
  currentDiagramKey: () => {
    const { project, activeDiagramType, activeDiagramIndex } = store.getState().workspace;
    return project ? JSON.stringify([project.id, activeDiagramType, activeDiagramIndex]) : null;
  },
  saveModel: async (model) => { await store.dispatch(updateDiagramModelThunk({ model })).unwrap(); },
});
