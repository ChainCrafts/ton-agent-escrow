import { getConfiguredAgentEscrowAddress, getConfiguredAgentEscrowDeployment } from '../../../sdk/src/config/contracts';

export interface AgentEscrowDemoConfig {
    address: string;
    network: string;
    tonviewerUrl: string;
}

const CANONICAL_TESTNET_ADDRESS = getConfiguredAgentEscrowAddress('testnet');
const CANONICAL_TESTNET_DEPLOYMENT = getConfiguredAgentEscrowDeployment('testnet');

const CANONICAL_TESTNET_DEMO_CONFIG: AgentEscrowDemoConfig = {
    address: CANONICAL_TESTNET_ADDRESS,
    network: 'testnet',
    tonviewerUrl: CANONICAL_TESTNET_DEPLOYMENT.tonviewerUrl ?? `https://testnet.tonviewer.com/${CANONICAL_TESTNET_ADDRESS}`,
};

function readEnv(name: string): string | undefined {
    const value = process.env[name];
    if (!value) {
        return undefined;
    }

    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
}

export const agentEscrowDemoConfig: AgentEscrowDemoConfig = {
    address:
        readEnv('NEXT_PUBLIC_AGENT_ESCROW_ADDRESS') ??
        readEnv('AGENT_ESCROW_ADDRESS') ??
        CANONICAL_TESTNET_DEMO_CONFIG.address,
    network:
        readEnv('NEXT_PUBLIC_AGENT_ESCROW_NETWORK') ??
        readEnv('AGENT_ESCROW_NETWORK') ??
        CANONICAL_TESTNET_DEMO_CONFIG.network,
    tonviewerUrl:
        readEnv('NEXT_PUBLIC_AGENT_ESCROW_TONVIEWER_URL') ??
        readEnv('AGENT_ESCROW_TONVIEWER_URL') ??
        CANONICAL_TESTNET_DEMO_CONFIG.tonviewerUrl,
};
