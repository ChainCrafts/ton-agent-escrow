import { Address } from '@ton/core';
import {
    DEFAULT_AGENT_ESCROW_NETWORK,
    getConfiguredAgentEscrowAddress,
    getConfiguredAgentEscrowDeployment,
    isAgentEscrowNetwork,
    type AgentEscrowNetwork,
} from './config/contracts';
import { parseAddress } from './utils';

export interface AgentEscrowDeploymentConfig {
    address: string;
    network: string;
    deployScript: string;
    deployDate: string;
    tonviewerUrl: string;
    deployWallet: string;
}

function readEnv(env: NodeJS.ProcessEnv, key: string): string | undefined {
    const value = env[key];
    if (!value) {
        return undefined;
    }

    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
}

function buildTonviewerUrl(network: AgentEscrowNetwork, address: string): string {
    const prefix = network === 'testnet' ? 'testnet.' : '';
    return `https://${prefix}tonviewer.com/${address}`;
}

function parseNetwork(raw: string | undefined): AgentEscrowNetwork {
    if (!raw) {
        return DEFAULT_AGENT_ESCROW_NETWORK;
    }
    if (raw === 'tetra') {
        return 'testnet';
    }
    if (!isAgentEscrowNetwork(raw)) {
        throw new Error(
            `Unsupported AGENT_ESCROW_NETWORK "${raw}". Expected "testnet" or "mainnet".`,
        );
    }
    return raw;
}

function resolveInputs(
    networkOrEnv: AgentEscrowNetwork | NodeJS.ProcessEnv | undefined,
    envMaybe: NodeJS.ProcessEnv | undefined,
): { network: AgentEscrowNetwork; env: NodeJS.ProcessEnv } {
    if (typeof networkOrEnv === 'string') {
        return {
            network: networkOrEnv,
            env: envMaybe ?? process.env,
        };
    }

    const env = networkOrEnv ?? process.env;
    const network = parseNetwork(readEnv(env, 'AGENT_ESCROW_NETWORK'));
    return { network, env };
}

export function getAgentEscrowDeployment(env?: NodeJS.ProcessEnv): AgentEscrowDeploymentConfig;
export function getAgentEscrowDeployment(
    network: AgentEscrowNetwork,
    env?: NodeJS.ProcessEnv,
): AgentEscrowDeploymentConfig;
export function getAgentEscrowDeployment(
    networkOrEnv?: AgentEscrowNetwork | NodeJS.ProcessEnv,
    envMaybe?: NodeJS.ProcessEnv,
): AgentEscrowDeploymentConfig {
    const { network, env } = resolveInputs(networkOrEnv, envMaybe);
    const canonical = getConfiguredAgentEscrowDeployment(network);
    const address = readEnv(env, 'AGENT_ESCROW_ADDRESS') ?? getConfiguredAgentEscrowAddress(network);

    return {
        address,
        network,
        deployScript: readEnv(env, 'AGENT_ESCROW_DEPLOY_SCRIPT') ?? canonical.deployScript ?? 'deployAgentEscrow.ts',
        deployDate: readEnv(env, 'AGENT_ESCROW_DEPLOY_DATE') ?? canonical.deployDate ?? 'pending',
        tonviewerUrl:
            readEnv(env, 'AGENT_ESCROW_TONVIEWER_URL') ?? canonical.tonviewerUrl ?? buildTonviewerUrl(network, address),
        deployWallet: readEnv(env, 'AGENT_ESCROW_DEPLOY_WALLET') ?? canonical.deployWallet ?? 'unknown',
    };
}

export function getAgentEscrowAddress(env?: NodeJS.ProcessEnv): Address;
export function getAgentEscrowAddress(network: AgentEscrowNetwork, env?: NodeJS.ProcessEnv): Address;
export function getAgentEscrowAddress(
    networkOrEnv?: AgentEscrowNetwork | NodeJS.ProcessEnv,
    envMaybe?: NodeJS.ProcessEnv,
): Address {
    if (typeof networkOrEnv === 'string') {
        return parseAddress(getAgentEscrowDeployment(networkOrEnv, envMaybe).address);
    }
    return parseAddress(getAgentEscrowDeployment(networkOrEnv).address);
}
