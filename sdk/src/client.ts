import type { ContractProvider, Sender } from '@ton/core';
import { createAgentEscrowContext, createAgentEscrowContextFromContract } from './contract';
import { readEscrow, readEscrowCount, readEscrowStatus } from './read';
import type {
    AddressLike,
    AgentEscrowActionResult,
    AgentEscrowClientConfig,
    AgentEscrowContext,
    ApproveDeliveryParams,
    CreateEscrowParams,
    EscrowId,
    EscrowRecord,
    EscrowStatus,
    RefundEscrowParams,
    SubmitDeliveryParams,
    TimeoutReleaseParams,
    WriteOptions,
} from './types';
import {
    writeAcceptEscrow,
    writeApproveDelivery,
    writeClaimTimeoutRelease,
    writeCreateEscrow,
    writeRefundEscrow,
    writeSubmitDelivery,
} from './write';
import type { AgentEscrowInstance } from './contract';

export class AgentEscrowClient {
    private readonly context: AgentEscrowContext;

    constructor(context: AgentEscrowContext) {
        this.context = context;
    }

    static fromAddress(
        address: AddressLike,
        provider: ContractProvider,
        config?: AgentEscrowClientConfig,
    ): AgentEscrowClient {
        return new AgentEscrowClient(createAgentEscrowContext({ address, provider, config }));
    }

    static fromContract(
        contract: AgentEscrowInstance,
        provider: ContractProvider,
        config?: AgentEscrowClientConfig,
    ): AgentEscrowClient {
        return new AgentEscrowClient(createAgentEscrowContextFromContract({ contract, provider, config }));
    }

    get address() {
        return this.context.contract.address;
    }

    withSender(sender: Sender): AgentEscrowClient {
        return new AgentEscrowClient({ ...this.context, sender });
    }

    withProvider(provider: ContractProvider): AgentEscrowClient {
        return new AgentEscrowClient({ ...this.context, provider });
    }

    async getEscrowCount(): Promise<bigint> {
        return await readEscrowCount(this.context);
    }

    async getEscrow(escrowId: EscrowId): Promise<EscrowRecord> {
        return await readEscrow(this.context, escrowId);
    }

    async getEscrowStatus(escrowId: EscrowId): Promise<EscrowStatus> {
        return await readEscrowStatus(this.context, escrowId);
    }

    async createEscrow(params: CreateEscrowParams, options?: WriteOptions): Promise<AgentEscrowActionResult> {
        return await writeCreateEscrow(this.context, params, options);
    }

    async acceptEscrow(escrowId: EscrowId, options?: WriteOptions): Promise<AgentEscrowActionResult> {
        return await writeAcceptEscrow(this.context, escrowId, options);
    }

    async submitDelivery(
        params: SubmitDeliveryParams,
        options?: WriteOptions,
    ): Promise<AgentEscrowActionResult> {
        return await writeSubmitDelivery(this.context, params, options);
    }

    async approveDelivery(
        escrowIdOrParams: EscrowId | ApproveDeliveryParams,
        options?: WriteOptions,
    ): Promise<AgentEscrowActionResult> {
        const params =
            typeof escrowIdOrParams === 'bigint'
                ? { escrowId: escrowIdOrParams }
                : escrowIdOrParams;
        return await writeApproveDelivery(this.context, params, options);
    }

    async claimTimeoutRelease(
        escrowIdOrParams: EscrowId | TimeoutReleaseParams,
        options?: WriteOptions,
    ): Promise<AgentEscrowActionResult> {
        const params =
            typeof escrowIdOrParams === 'bigint'
                ? { escrowId: escrowIdOrParams }
                : escrowIdOrParams;
        return await writeClaimTimeoutRelease(this.context, params, options);
    }

    async refundEscrow(
        escrowIdOrParams: EscrowId | RefundEscrowParams,
        options?: WriteOptions,
    ): Promise<AgentEscrowActionResult> {
        const params =
            typeof escrowIdOrParams === 'bigint'
                ? { escrowId: escrowIdOrParams }
                : escrowIdOrParams;
        return await writeRefundEscrow(this.context, params, options);
    }
}
