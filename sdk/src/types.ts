import type { Address, ContractProvider, Sender } from '@ton/core';
import type { AgentEscrow as AgentEscrowContract } from '../../build/AgentEscrow/AgentEscrow_AgentEscrow';

export type AddressLike = Address | string;
export type EscrowId = bigint;

export enum EscrowStatus {
    Created = 'Created',
    Accepted = 'Accepted',
    Delivered = 'Delivered',
    Completed = 'Completed',
    Refunded = 'Refunded',
    Disputed = 'Disputed',
    Unknown = 'Unknown',
}

export interface EscrowRecord {
    escrowId: EscrowId;
    requester: string;
    provider: string;
    amount: bigint;
    status: EscrowStatus;
    statusCode: bigint;
    createdAt: bigint;
    deliveredAt: bigint;
    acceptDeadline: bigint;
    deliveryDeadline: bigint;
    approvalTimeout: bigint;
    deliveryHash: bigint;
    deliveryUri: string;
    taskType: string;
    metadataHash: string;
}

export interface CreateEscrowParams {
    provider: AddressLike;
    amount: bigint;
    acceptDeadline: bigint;
    deliveryDeadline: bigint;
    approvalTimeout: bigint;
    taskType: string;
    metadataHash: string;
}

export interface SubmitDeliveryParams {
    escrowId: EscrowId;
    deliveryHash: bigint;
    deliveryUri: string;
}

export interface ApproveDeliveryParams {
    escrowId: EscrowId;
}

export interface TimeoutReleaseParams {
    escrowId: EscrowId;
}

export interface RefundEscrowParams {
    escrowId: EscrowId;
}

export interface WriteOptions {
    sender?: Sender;
    value?: bigint;
    bounce?: boolean;
}

export interface AgentEscrowClientConfig {
    sender?: Sender;
    defaultSendValue?: bigint;
    bounce?: boolean;
}

export interface AgentEscrowContext {
    contract: AgentEscrowContract;
    provider: ContractProvider;
    sender?: Sender;
    defaultSendValue: bigint;
    bounce?: boolean;
}

export type AgentEscrowActionName =
    | 'createEscrow'
    | 'acceptEscrow'
    | 'submitDelivery'
    | 'approveDelivery'
    | 'claimTimeoutRelease'
    | 'refundEscrow';

export interface AgentEscrowActionResult {
    action: AgentEscrowActionName;
    escrowId?: EscrowId;
    attachedValue: bigint;
    rawResult?: unknown;
}
