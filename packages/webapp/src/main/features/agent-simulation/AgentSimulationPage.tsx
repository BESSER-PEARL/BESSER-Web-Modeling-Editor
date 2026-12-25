import React, { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from '@/main/app/store/hooks';
import { selectActiveDiagram } from '@/main/app/store/workspaceSlice';
import { AgentSimulationPanel } from './AgentSimulationPanel';
import { selectAgentSimulationStatus, stopAgentSimulationThunk } from './agentSimulationSlice';
import { agentSimulationCredentialStore } from './credentialStore';

export const AgentSimulationPage: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const status = useAppSelector(selectAgentSimulationStatus);
  const diagram = useAppSelector(selectActiveDiagram);

  // Keep a ref so the unmount cleanup always sees the latest status without
  // needing it in the dependency array (which would re-register on every change).
  const statusRef = useRef(status);
  statusRef.current = status;

  // Navigate back to editor when the session stops (status becomes idle).
  useEffect(() => {
    if (status === 'idle') {
      navigate('/');
    }
  }, [status, navigate]);

  // Stop the session when the user navigates away from this page without
  // explicitly clicking Stop. One that is still starting or restarting has no
  // sessionId yet, so go by the status.
  useEffect(() => {
    return () => {
      if (statusRef.current !== 'idle') {
        dispatch(stopAgentSimulationThunk('left_page'));
      }
      // API keys are only kept for Restart while this page is open.
      agentSimulationCredentialStore.clear();
    };
  }, [dispatch]);

  if (status === 'idle') return null;

  return <AgentSimulationPanel open diagramTitle={diagram?.title ?? t('agentSimulation.defaultDiagramTitle')} />;
};
