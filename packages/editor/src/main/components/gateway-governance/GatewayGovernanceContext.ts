import { createHostProviderContext } from '../host-provider/host-provider';

export interface GatewayGovernanceRequest {
  gatewayId: string;
  gatewayName: string;
  dsl: string;
}

export const gatewayGovernanceContext = createHostProviderContext<{
  open: (request: GatewayGovernanceRequest) => void;
}>();
