import { toNano, type ContractProvider } from '@ton/core';
import {
    AgentEscrow,
    STATUS_ACCEPTED,
    STATUS_COMPLETED,
    STATUS_CREATED,
    STATUS_DELIVERED,
    STATUS_DISPUTED,
    STATUS_REFUNDED,
    type AcceptEscrow as ContractAcceptEscrow,
    type ApproveDelivery as ContractApproveDelivery,
    type ClaimTimeoutRelease as ContractClaimTimeoutRelease,
    type CreateEscrow as ContractCreateEscrow,
    type Escrow as ContractEscrow,
    type RefundEscrow as ContractRefundEscrow,
    type SubmitDelivery as ContractSubmitDelivery,
} from '../../build/AgentEscrow/AgentEscrow_AgentEscrow';
import type { AddressLike, AgentEscrowClientConfig, AgentEscrowContext } from './types';
import { parseAddress } from './utils';

export const DEFAULT_SEND_VALUE = toNano('0.05');
export type AgentEscrowInstance = AgentEscrow;

export type {
    ContractAcceptEscrow,
    ContractApproveDelivery,
    ContractClaimTimeoutRelease,
    ContractCreateEscrow,
    ContractEscrow,
    ContractRefundEscrow,
    ContractSubmitDelivery,
};

export {
    AgentEscrow as AgentEscrowContract,
    STATUS_ACCEPTED,
    STATUS_COMPLETED,
    STATUS_CREATED,
    STATUS_DELIVERED,
    STATUS_DISPUTED,
    STATUS_REFUNDED,
};

export function openAgentEscrowContract(address: AddressLike): AgentEscrowInstance {
    return AgentEscrow.fromAddress(parseAddress(address));
}

export function createAgentEscrowContext(params: {
    address: AddressLike;
    provider: ContractProvider;
    config?: AgentEscrowClientConfig;
}): AgentEscrowContext {
    const contract = openAgentEscrowContract(params.address);
    return {
        contract,
        provider: params.provider,
        sender: params.config?.sender,
        defaultSendValue: params.config?.defaultSendValue ?? DEFAULT_SEND_VALUE,
        bounce: params.config?.bounce,
    };
}

export function createAgentEscrowContextFromContract(params: {
    contract: AgentEscrowInstance;
    provider: ContractProvider;
    config?: AgentEscrowClientConfig;
}): AgentEscrowContext {
    return {
        contract: params.contract,
        provider: params.provider,
        sender: params.config?.sender,
        defaultSendValue: params.config?.defaultSendValue ?? DEFAULT_SEND_VALUE,
        bounce: params.config?.bounce,
    };
}
