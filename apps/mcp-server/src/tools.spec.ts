/// <reference types="jest" />

import { EscrowStatus, type EscrowRecord } from '../../../sdk/src';
import type { McpRuntime } from './runtime';
import { executeTool } from './tools';

function buildEscrow(status: EscrowStatus): EscrowRecord {
    return {
        escrowId: 19n,
        requester: 'EQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAM9c',
        provider: 'EQBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBAAM9c',
        amount: 1n,
        status,
        statusCode: 1n,
        createdAt: 1n,
        deliveredAt: 0n,
        acceptDeadline: 2n,
        deliveryDeadline: 3n,
        approvalTimeout: 300n,
        deliveryHash: 0n,
        deliveryUri: '',
        taskType: 'test',
        metadataHash: 'ipfs://test',
    };
}

function buildRuntime(status: EscrowStatus): {
    runtime: McpRuntime;
    acceptEscrow: jest.Mock;
    approveDelivery: jest.Mock;
} {
    const acceptEscrow = jest.fn();
    const approveDelivery = jest.fn();

    const runtime = {
        network: 'testnet',
        contractAddress: 'EQCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCAAM9c',
        requesterAddress: 'EQDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDAAM9c',
        providerAddress: 'EQEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEAAM9c',
        defaultSendValueNano: '50000000',
        requesterSdk: {
            approveDelivery,
        },
        providerSdk: {
            acceptEscrow,
        },
        readSdk: {
            getEscrowStatus: jest.fn().mockResolvedValue(status),
            getEscrow: jest.fn().mockResolvedValue(buildEscrow(status)),
        },
    } as unknown as McpRuntime;

    return {
        runtime,
        acceptEscrow,
        approveDelivery,
    };
}

describe('MCP tool state guards', () => {
    it('rejects accept_contract when escrow is already Accepted', async () => {
        const { runtime, acceptEscrow } = buildRuntime(EscrowStatus.Accepted);

        const result = await executeTool(runtime, 'accept_contract', { escrowId: '19' });
        expect(result.success).toBe(false);
        if (result.success) {
            throw new Error('Expected accept_contract to fail on Accepted escrow');
        }
        expect(result.error.code).toBe('INVALID_STATE_TRANSITION');
        expect(result.error.message).toContain('accept_contract requires escrow status=Created');
        expect(result.action).toBe('accept_contract');
        expect(result.summary).toContain('accept_contract failed');
        expect(result.error.retryable).toBe(false);
        expect(acceptEscrow).not.toHaveBeenCalled();
    });

    it('rejects finalize_payment when escrow is already Completed', async () => {
        const { runtime, approveDelivery } = buildRuntime(EscrowStatus.Completed);

        const result = await executeTool(runtime, 'finalize_payment', { escrowId: '19' });
        expect(result.success).toBe(false);
        if (result.success) {
            throw new Error('Expected finalize_payment to fail on Completed escrow');
        }
        expect(result.error.code).toBe('INVALID_STATE_TRANSITION');
        expect(result.error.message).toContain('finalize_payment requires escrow status=Delivered');
        expect(result.action).toBe('finalize_payment');
        expect(result.summary).toContain('finalize_payment failed');
        expect(result.error.retryable).toBe(false);
        expect(approveDelivery).not.toHaveBeenCalled();
    });
});
