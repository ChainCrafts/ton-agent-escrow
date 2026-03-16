export type AgentEscrowNetwork = 'testnet' | 'mainnet';

export interface AgentEscrowNetworkDeploymentConfig {
    network: AgentEscrowNetwork;
    address?: string;
    deployScript?: string;
    deployDate?: string;
    tonviewerUrl?: string;
    deployWallet?: string;
}

export const DEFAULT_AGENT_ESCROW_NETWORK: AgentEscrowNetwork = 'testnet';

export const AGENT_ESCROW_DEPLOYMENTS: Record<AgentEscrowNetwork, AgentEscrowNetworkDeploymentConfig> = {
    testnet: {
        network: 'testnet',
        address: 'kQBZzEOVST2rAiobXPH6a5qOU84Dty0QU0RCSL1o29K_Onk5',
        deployScript: 'deployAgentEscrow.ts',
        deployDate: '2026-03-15',
        tonviewerUrl: 'https://testnet.tonviewer.com/kQBZzEOVST2rAiobXPH6a5qOU84Dty0QU0RCSL1o29K_Onk5',
        deployWallet: 'kQD0Fx2XmbJME9W8pZfRNUraYhBzTa0v3kp8_aqma6s623h4',
    },
    mainnet: {
        network: 'mainnet',
    },
};

export function isAgentEscrowNetwork(value: string): value is AgentEscrowNetwork {
    return value === 'testnet' || value === 'mainnet';
}

export function getConfiguredAgentEscrowDeployment(network: AgentEscrowNetwork): AgentEscrowNetworkDeploymentConfig {
    return AGENT_ESCROW_DEPLOYMENTS[network];
}

export function getConfiguredAgentEscrowAddress(network: AgentEscrowNetwork): string {
    const address = AGENT_ESCROW_DEPLOYMENTS[network].address;
    if (!address) {
        throw new Error(
            `No canonical AgentEscrow address is configured for "${network}". Set AGENT_ESCROW_ADDRESS for this environment.`,
        );
    }
    return address;
}
