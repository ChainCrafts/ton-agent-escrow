import { Address } from '@ton/core';
import {
    STATUS_ACCEPTED,
    STATUS_COMPLETED,
    STATUS_CREATED,
    STATUS_DELIVERED,
    STATUS_DISPUTED,
    STATUS_REFUNDED,
    type Escrow as ContractEscrow,
} from '../../build/AgentEscrow/AgentEscrow_AgentEscrow';
import { AgentEscrowSdkError, type AgentEscrowSdkErrorCode } from './errors';
import { type AddressLike, type EscrowRecord, EscrowStatus } from './types';

export function parseAddress(input: AddressLike): Address {
    if (input instanceof Address) {
        return input;
    }

    try {
        return Address.parse(input);
    } catch (cause) {
        throw new AgentEscrowSdkError('INVALID_ADDRESS', `Invalid TON address: ${input}`, { cause });
    }
}

export function assertCondition(condition: boolean, code: AgentEscrowSdkErrorCode, message: string): asserts condition {
    if (!condition) {
        throw new AgentEscrowSdkError(code, message);
    }
}

export function assertPositiveBigInt(value: bigint, code: AgentEscrowSdkErrorCode, fieldName: string) {
    assertCondition(value > 0n, code, `${fieldName} must be > 0`);
}

export function assertEscrowId(escrowId: bigint) {
    assertPositiveBigInt(escrowId, 'INVALID_ESCROW_ID', 'escrowId');
}

export function statusFromCode(statusCode: bigint): EscrowStatus {
    if (statusCode === STATUS_CREATED) return EscrowStatus.Created;
    if (statusCode === STATUS_ACCEPTED) return EscrowStatus.Accepted;
    if (statusCode === STATUS_DELIVERED) return EscrowStatus.Delivered;
    if (statusCode === STATUS_COMPLETED) return EscrowStatus.Completed;
    if (statusCode === STATUS_REFUNDED) return EscrowStatus.Refunded;
    if (statusCode === STATUS_DISPUTED) return EscrowStatus.Disputed;
    return EscrowStatus.Unknown;
}

export function mapContractEscrow(raw: ContractEscrow): EscrowRecord {
    return {
        escrowId: raw.escrowId,
        requester: raw.requester.toString(),
        provider: raw.provider.toString(),
        amount: raw.amount,
        status: statusFromCode(raw.status),
        statusCode: raw.status,
        createdAt: raw.createdAt,
        deliveredAt: raw.deliveredAt,
        acceptDeadline: raw.acceptDeadline,
        deliveryDeadline: raw.deliveryDeadline,
        approvalTimeout: raw.approvalTimeout,
        deliveryHash: raw.deliveryHash,
        deliveryUri: raw.deliveryUri,
        taskType: raw.taskType,
        metadataHash: raw.metadataHash,
    };
}
