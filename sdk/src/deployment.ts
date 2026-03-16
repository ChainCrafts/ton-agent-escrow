import { Address } from '@ton/core';
import { parseAddress } from './utils';

export interface AgentEscrowDeploymentConfig {
    address: string;
    network: string;
    deployScript: string;
    deployDate: string;
    tonviewerUrl: string;
    deployWallet: string;
}

export const CANONICAL_AGENT_ESCROW_TESTNET_DEPLOYMENT: AgentEscrowDeploymentConfig = {
    address: 'kQBZzEOVST2rAiobXPH6a5qOU84Dty0QU0RCSL1o29K_Onk5',
    network: 'testnet',
    deployScript: 'deployAgentEscrow.ts',
    deployDate: '2026-03-15',
    tonviewerUrl: 'https://testnet.tonviewer.com/kQBZzEOVST2rAiobXPH6a5qOU84Dty0QU0RCSL1o29K_Onk5',
    deployWallet: 'kQD0Fx2XmbJME9W8pZfRNUraYhBzTa0v3kp8_aqma6s623h4',
};

function readEnv(env: NodeJS.ProcessEnv, key: string): string | undefined {
    const value = env[key];
    if (!value) {
        return undefined;
    }

    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
}

export function getAgentEscrowDeployment(env: NodeJS.ProcessEnv = process.env): AgentEscrowDeploymentConfig {
    return {
        address: readEnv(env, 'AGENT_ESCROW_ADDRESS') ?? CANONICAL_AGENT_ESCROW_TESTNET_DEPLOYMENT.address,
        network: readEnv(env, 'AGENT_ESCROW_NETWORK') ?? CANONICAL_AGENT_ESCROW_TESTNET_DEPLOYMENT.network,
        deployScript:
            readEnv(env, 'AGENT_ESCROW_DEPLOY_SCRIPT') ??
            CANONICAL_AGENT_ESCROW_TESTNET_DEPLOYMENT.deployScript,
        deployDate: readEnv(env, 'AGENT_ESCROW_DEPLOY_DATE') ?? CANONICAL_AGENT_ESCROW_TESTNET_DEPLOYMENT.deployDate,
        tonviewerUrl:
            readEnv(env, 'AGENT_ESCROW_TONVIEWER_URL') ??
            CANONICAL_AGENT_ESCROW_TESTNET_DEPLOYMENT.tonviewerUrl,
        deployWallet:
            readEnv(env, 'AGENT_ESCROW_DEPLOY_WALLET') ??
            CANONICAL_AGENT_ESCROW_TESTNET_DEPLOYMENT.deployWallet,
    };
}

export function getAgentEscrowAddress(env: NodeJS.ProcessEnv = process.env): Address {
    return parseAddress(getAgentEscrowDeployment(env).address);
}

