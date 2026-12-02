import type { UMLModel } from '@besser/wme';

/** Host callbacks keep validation independent of the application store. */
export interface ProfileRepairHost {
  currentDiagramKey: () => string | null;
  saveModel: (model: UMLModel) => Promise<void>;
}
let host: ProfileRepairHost | undefined;
export const setProfileRepairHost = (value: ProfileRepairHost | undefined): void => {
  host = value;
};
export const getProfileRepairHost = (): ProfileRepairHost | undefined => host;
