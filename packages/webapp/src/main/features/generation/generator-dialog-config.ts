import type { GeneratorType } from '../../shared/types/workspace-types';

/** `options` shows the options the backend declares for a generator (generatorOptions.ts); the others have their own dialog. */
export type ConfigDialog = 'none' | 'options' | 'agent' | 'qiskit' | 'forecaster' | 'web_app_checklist';

const GENERATOR_DIALOG_MAP: Partial<Record<GeneratorType, ConfigDialog>> = {
  agent: 'agent',
  qiskit: 'qiskit',
  forecaster: 'forecaster',
  web_app: 'web_app_checklist',
};

/** The dialog of its own a generator has. */
export const getConfigDialogForGenerator = (generatorType: GeneratorType): ConfigDialog => {
  return GENERATOR_DIALOG_MAP[generatorType] ?? 'none';
};
