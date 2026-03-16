import type { Sender } from '@ton/core';
import { AgentEscrowSdkError } from './errors';
import type {
    AgentEscrowActionResult,
    AgentEscrowContext,
    ApproveDeliveryParams,
    CreateEscrowParams,
    RefundEscrowParams,
    SubmitDeliveryParams,
    TimeoutReleaseParams,
    WriteOptions,
} from './types';
import { assertCondition, assertEscrowId, assertPositiveBigInt, parseAddress } from './utils';

function resolveSender(context: AgentEscrowContext, options?: WriteOptions): Sender {
    const sender = options?.sender ?? context.sender;
    if (!sender) {
        throw new AgentEscrowSdkError(
            'MISSING_SENDER',
            'No sender provided. Pass sender in client config or per-call WriteOptions.',
        );
    }
    return sender;
}

function resolveBounce(context: AgentEscrowContext, options?: WriteOptions): boolean | undefined {
    return options?.bounce ?? context.bounce;
}

function resolveValue(context: AgentEscrowContext, options?: WriteOptions): bigint {
    return options?.value ?? context.defaultSendValue;
}

export async function writeCreateEscrow(
    context: AgentEscrowContext,
    params: CreateEscrowParams,
    options?: WriteOptions,
): Promise<AgentEscrowActionResult> {
    assertPositiveBigInt(params.amount, 'INVALID_AMOUNT', 'amount');
    assertPositiveBigInt(params.approvalTimeout, 'INVALID_TIMEOUT', 'approvalTimeout');
    assertCondition(
        params.acceptDeadline > 0n,
        'INVALID_DEADLINE',
        'acceptDeadline must be a positive unix timestamp',
    );
    assertCondition(
        params.deliveryDeadline > params.acceptDeadline,
        'INVALID_DEADLINE',
        'deliveryDeadline must be greater than acceptDeadline',
    );

    const sender = resolveSender(context, options);
    const providerAddress = parseAddress(params.provider);

    if (sender.address) {
        assertCondition(
            sender.address.toString() !== providerAddress.toString(),
            'INVALID_ADDRESS',
            'provider must be different from requester/sender',
        );
    }

    const rawResult = await context.contract.send(
        context.provider,
        sender,
        { value: params.amount, bounce: resolveBounce(context, options) },
        {
            $$type: 'CreateEscrow',
            provider: providerAddress,
            acceptDeadline: params.acceptDeadline,
            deliveryDeadline: params.deliveryDeadline,
            approvalTimeout: params.approvalTimeout,
            taskType: params.taskType,
            metadataHash: params.metadataHash,
        },
    );

    let escrowId: bigint | undefined;
    try {
        escrowId = await context.contract.getGetEscrowCount(context.provider);
    } catch {
        escrowId = undefined;
    }

    return {
        action: 'createEscrow',
        escrowId,
        attachedValue: params.amount,
        rawResult,
    };
}

export async function writeAcceptEscrow(
    context: AgentEscrowContext,
    escrowId: bigint,
    options?: WriteOptions,
): Promise<AgentEscrowActionResult> {
    assertEscrowId(escrowId);
    const sender = resolveSender(context, options);
    const value = resolveValue(context, options);

    const rawResult = await context.contract.send(
        context.provider,
        sender,
        { value, bounce: resolveBounce(context, options) },
        { $$type: 'AcceptEscrow', escrowId },
    );

    return {
        action: 'acceptEscrow',
        escrowId,
        attachedValue: value,
        rawResult,
    };
}

export async function writeSubmitDelivery(
    context: AgentEscrowContext,
    params: SubmitDeliveryParams,
    options?: WriteOptions,
): Promise<AgentEscrowActionResult> {
    assertEscrowId(params.escrowId);
    assertPositiveBigInt(params.deliveryHash, 'INVALID_DELIVERY', 'deliveryHash');
    assertCondition(params.deliveryUri.trim().length > 0, 'INVALID_DELIVERY', 'deliveryUri must be non-empty');

    const sender = resolveSender(context, options);
    const value = resolveValue(context, options);

    const rawResult = await context.contract.send(
        context.provider,
        sender,
        { value, bounce: resolveBounce(context, options) },
        {
            $$type: 'SubmitDelivery',
            escrowId: params.escrowId,
            deliveryHash: params.deliveryHash,
            deliveryUri: params.deliveryUri,
        },
    );

    return {
        action: 'submitDelivery',
        escrowId: params.escrowId,
        attachedValue: value,
        rawResult,
    };
}

export async function writeApproveDelivery(
    context: AgentEscrowContext,
    params: ApproveDeliveryParams,
    options?: WriteOptions,
): Promise<AgentEscrowActionResult> {
    assertEscrowId(params.escrowId);
    const sender = resolveSender(context, options);
    const value = resolveValue(context, options);

    const rawResult = await context.contract.send(
        context.provider,
        sender,
        { value, bounce: resolveBounce(context, options) },
        { $$type: 'ApproveDelivery', escrowId: params.escrowId },
    );

    return {
        action: 'approveDelivery',
        escrowId: params.escrowId,
        attachedValue: value,
        rawResult,
    };
}

export async function writeClaimTimeoutRelease(
    context: AgentEscrowContext,
    params: TimeoutReleaseParams,
    options?: WriteOptions,
): Promise<AgentEscrowActionResult> {
    assertEscrowId(params.escrowId);
    const sender = resolveSender(context, options);
    const value = resolveValue(context, options);

    const rawResult = await context.contract.send(
        context.provider,
        sender,
        { value, bounce: resolveBounce(context, options) },
        { $$type: 'ClaimTimeoutRelease', escrowId: params.escrowId },
    );

    return {
        action: 'claimTimeoutRelease',
        escrowId: params.escrowId,
        attachedValue: value,
        rawResult,
    };
}

export async function writeRefundEscrow(
    context: AgentEscrowContext,
    params: RefundEscrowParams,
    options?: WriteOptions,
): Promise<AgentEscrowActionResult> {
    assertEscrowId(params.escrowId);
    const sender = resolveSender(context, options);
    const value = resolveValue(context, options);

    const rawResult = await context.contract.send(
        context.provider,
        sender,
        { value, bounce: resolveBounce(context, options) },
        { $$type: 'RefundEscrow', escrowId: params.escrowId },
    );

    return {
        action: 'refundEscrow',
        escrowId: params.escrowId,
        attachedValue: value,
        rawResult,
    };
}
