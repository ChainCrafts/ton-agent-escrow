export interface AgentEscrowDemoConfig {
    address: string;
    network: string;
    tonviewerUrl: string;
}

const CANONICAL_TESTNET_DEMO_CONFIG: AgentEscrowDemoConfig = {
    address: 'kQBZzEOVST2rAiobXPH6a5qOU84Dty0QU0RCSL1o29K_Onk5',
    network: 'testnet',
    tonviewerUrl: 'https://testnet.tonviewer.com/kQBZzEOVST2rAiobXPH6a5qOU84Dty0QU0RCSL1o29K_Onk5',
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

