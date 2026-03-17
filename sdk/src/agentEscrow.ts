import type { ContractProvider, Sender } from '@ton/core';
import { AgentEscrowClient } from './client';
import { DEFAULT_AGENT_ESCROW_NETWORK, type AgentEscrowNetwork } from './config/contracts';
import { getAgentEscrowAddress } from './deployment';
import type {
    AcceptEscrowRequest,
    AddressLike,
    AgentEscrowActionResult,
    AgentEscrowFacadeApi,
    AgentEscrowFacadeConfig,
    ApproveDeliveryRequest,
    CreateEscrowRequest,
    EscrowRecord,
    EscrowStatus,
    GetEscrowRequest,
    GetEscrowStatusRequest,
    SubmitDeliveryRequest,
} from './types';

function resolveNetwork(config: AgentEscrowFacadeConfig): AgentEscrowNetwork {
    return config.network ?? DEFAULT_AGENT_ESCROW_NETWORK;
}

function resolveContractProvider(config: AgentEscrowFacadeConfig): ContractProvider {
    const contractProvider = config.contractProvider ?? config.provider;
    if (!contractProvider) {
        throw new Error('Missing contract provider. Pass `contractProvider` when creating AgentEscrowSdk.');
    }
    return contractProvider;
}

function resolveAddress(config: AgentEscrowFacadeConfig): AddressLike {
    if (config.address) {
        return config.address;
    }
    return getAgentEscrowAddress(resolveNetwork(config));
}

export class AgentEscrowSdk implements AgentEscrowFacadeApi {
    readonly network: AgentEscrowNetwork;
    private readonly client: AgentEscrowClient;

    private constructor(client: AgentEscrowClient, network: AgentEscrowNetwork) {
        this.client = client;
        this.network = network;
    }

    static fromClient(
        client: AgentEscrowClient,
        options?: { network?: AgentEscrowNetwork },
    ): AgentEscrowSdk {
        return new AgentEscrowSdk(client, options?.network ?? DEFAULT_AGENT_ESCROW_NETWORK);
    }

    static connect(config: AgentEscrowFacadeConfig): AgentEscrowSdk {
        const network = resolveNetwork(config);
        const client = AgentEscrowClient.fromAddress(resolveAddress(config), resolveContractProvider(config), {
            sender: config.sender,
            defaultSendValue: config.defaultSendValue,
            bounce: config.bounce,
        });
        return new AgentEscrowSdk(client, network);
    }

    get address(): string {
        return this.client.address.toString();
    }

    withSender(sender: Sender): AgentEscrowSdk {
        return new AgentEscrowSdk(this.client.withSender(sender), this.network);
    }

    withContractProvider(contractProvider: ContractProvider): AgentEscrowSdk {
        return new AgentEscrowSdk(this.client.withProvider(contractProvider), this.network);
    }

    withProvider(provider: ContractProvider): AgentEscrowSdk {
        return this.withContractProvider(provider);
    }

    async getEscrowCount(): Promise<bigint> {
        return await this.client.getEscrowCount();
    }

    async createEscrow(params: CreateEscrowRequest): Promise<AgentEscrowActionResult> {
        const { tx, providerAddress, ...rest } = params;
        return await this.client.createEscrow({ ...rest, provider: providerAddress }, tx);
    }

    async acceptEscrow(params: AcceptEscrowRequest): Promise<AgentEscrowActionResult> {
        return await this.client.acceptEscrow(params.escrowId, params.tx);
    }

    async submitDelivery(params: SubmitDeliveryRequest): Promise<AgentEscrowActionResult> {
        const { tx, ...submitParams } = params;
        return await this.client.submitDelivery(submitParams, tx);
    }

    async approveDelivery(params: ApproveDeliveryRequest): Promise<AgentEscrowActionResult> {
        return await this.client.approveDelivery(params.escrowId, params.tx);
    }

    async getEscrow(params: GetEscrowRequest): Promise<EscrowRecord> {
        return await this.client.getEscrow(params.escrowId);
    }

    async getEscrowStatus(params: GetEscrowStatusRequest): Promise<EscrowStatus> {
        return await this.client.getEscrowStatus(params.escrowId);
    }
}

export function createAgentEscrowSdk(config: AgentEscrowFacadeConfig): AgentEscrowSdk {
    return AgentEscrowSdk.connect(config);
}

export function createAgentEscrowSdkFromClient(
    client: AgentEscrowClient,
    options?: { network?: AgentEscrowNetwork },
): AgentEscrowSdk {
    return AgentEscrowSdk.fromClient(client, options);
}
