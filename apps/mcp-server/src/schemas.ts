import { Address, toNano } from '@ton/core';
import { z } from 'zod';

const DECIMAL_TON_PATTERN = /^\d+(\.\d+)?$/;
const INTEGER_STRING_PATTERN = /^\d+$/;

const numberLikeSchema = z.union([z.number(), z.string(), z.bigint()]);
const tonAmountSchema = z.union([z.number(), z.string()]);

function parsePositiveBigInt(value: string | number | bigint, fieldName: string): bigint {
    if (typeof value === 'bigint') {
        if (value <= 0n) {
            throw new Error(`${fieldName} must be > 0`);
        }
        return value;
    }

    if (typeof value === 'number') {
        if (!Number.isFinite(value) || !Number.isInteger(value) || value <= 0) {
            throw new Error(`${fieldName} must be a positive integer`);
        }
        return BigInt(value);
    }

    const trimmed = value.trim();
    if (!INTEGER_STRING_PATTERN.test(trimmed)) {
        throw new Error(`${fieldName} must be a positive integer string`);
    }

    const parsed = BigInt(trimmed);
    if (parsed <= 0n) {
        throw new Error(`${fieldName} must be > 0`);
    }

    return parsed;
}

function parseAmountTonToNano(value: string | number): { amountTon: string; amountNano: bigint } {
    const amountTon = typeof value === 'number' ? String(value) : value.trim();

    if (amountTon.length === 0) {
        throw new Error('amountTon must be non-empty');
    }

    if (!DECIMAL_TON_PATTERN.test(amountTon)) {
        throw new Error('amountTon must be a positive TON decimal string/number');
    }

    const amountNano = toNano(amountTon);
    if (amountNano <= 0n) {
        throw new Error('amountTon must be greater than 0');
    }

    return { amountTon, amountNano };
}

function parseAddress(value: string): string {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
        throw new Error('providerAddress must be non-empty');
    }

    try {
        Address.parse(trimmed);
    } catch {
        throw new Error(`providerAddress is not a valid TON address: ${value}`);
    }

    return trimmed;
}

const proposeContractArgsSchema = z
    .object({
        providerAddress: z.string(),
        amountTon: tonAmountSchema,
        acceptDeadlineUnix: numberLikeSchema,
        deliveryDeadlineUnix: numberLikeSchema,
        approvalTimeoutSec: numberLikeSchema,
        taskType: z.string(),
        metadataHash: z.string(),
    })
    .strict();

const checkContractStatusArgsSchema = z
    .object({
        escrowId: numberLikeSchema,
    })
    .strict();

const submitDeliveryArgsSchema = z
    .object({
        escrowId: numberLikeSchema,
        deliveryHash: numberLikeSchema,
        deliveryUri: z.string(),
    })
    .strict();

const acceptContractArgsSchema = z
    .object({
        escrowId: numberLikeSchema,
    })
    .strict();

const finalizePaymentArgsSchema = z
    .object({
        escrowId: numberLikeSchema,
    })
    .strict();

export interface ProposeContractInput {
    providerAddress: string;
    amountTon: string;
    amountNano: bigint;
    acceptDeadlineUnix: bigint;
    deliveryDeadlineUnix: bigint;
    approvalTimeoutSec: bigint;
    taskType: string;
    metadataHash: string;
}

export interface CheckContractStatusInput {
    escrowId: bigint;
}

export interface SubmitDeliveryInput {
    escrowId: bigint;
    deliveryHash: bigint;
    deliveryUri: string;
}

export interface AcceptContractInput {
    escrowId: bigint;
}

export interface FinalizePaymentInput {
    escrowId: bigint;
}

export function parseProposeContractInput(args: unknown): ProposeContractInput {
    const parsed = proposeContractArgsSchema.parse(args);
    const amount = parseAmountTonToNano(parsed.amountTon);
    const acceptDeadlineUnix = parsePositiveBigInt(parsed.acceptDeadlineUnix, 'acceptDeadlineUnix');
    const deliveryDeadlineUnix = parsePositiveBigInt(parsed.deliveryDeadlineUnix, 'deliveryDeadlineUnix');
    const approvalTimeoutSec = parsePositiveBigInt(parsed.approvalTimeoutSec, 'approvalTimeoutSec');

    if (deliveryDeadlineUnix <= acceptDeadlineUnix) {
        throw new Error('deliveryDeadlineUnix must be greater than acceptDeadlineUnix');
    }

    const taskType = parsed.taskType.trim();
    const metadataHash = parsed.metadataHash.trim();

    if (taskType.length === 0) {
        throw new Error('taskType must be non-empty');
    }

    if (metadataHash.length === 0) {
        throw new Error('metadataHash must be non-empty');
    }

    return {
        providerAddress: parseAddress(parsed.providerAddress),
        amountTon: amount.amountTon,
        amountNano: amount.amountNano,
        acceptDeadlineUnix,
        deliveryDeadlineUnix,
        approvalTimeoutSec,
        taskType,
        metadataHash,
    };
}

export function parseCheckContractStatusInput(args: unknown): CheckContractStatusInput {
    const parsed = checkContractStatusArgsSchema.parse(args);
    return {
        escrowId: parsePositiveBigInt(parsed.escrowId, 'escrowId'),
    };
}

export function parseSubmitDeliveryInput(args: unknown): SubmitDeliveryInput {
    const parsed = submitDeliveryArgsSchema.parse(args);
    const deliveryUri = parsed.deliveryUri.trim();
    if (deliveryUri.length === 0) {
        throw new Error('deliveryUri must be non-empty');
    }

    return {
        escrowId: parsePositiveBigInt(parsed.escrowId, 'escrowId'),
        deliveryHash: parsePositiveBigInt(parsed.deliveryHash, 'deliveryHash'),
        deliveryUri,
    };
}

export function parseAcceptContractInput(args: unknown): AcceptContractInput {
    const parsed = acceptContractArgsSchema.parse(args);
    return {
        escrowId: parsePositiveBigInt(parsed.escrowId, 'escrowId'),
    };
}

export function parseFinalizePaymentInput(args: unknown): FinalizePaymentInput {
    const parsed = finalizePaymentArgsSchema.parse(args);
    return {
        escrowId: parsePositiveBigInt(parsed.escrowId, 'escrowId'),
    };
}

export const PROPOSE_CONTRACT_JSON_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: [
        'providerAddress',
        'amountTon',
        'acceptDeadlineUnix',
        'deliveryDeadlineUnix',
        'approvalTimeoutSec',
        'taskType',
        'metadataHash',
    ],
    properties: {
        providerAddress: {
            type: 'string',
            description: 'Provider wallet address on TON testnet (raw/friendly format accepted).',
        },
        amountTon: {
            description: 'TON amount to lock in escrow.',
            anyOf: [
                { type: 'string', pattern: '^\\d+(\\.\\d+)?$' },
                { type: 'number', exclusiveMinimum: 0 },
            ],
        },
        acceptDeadlineUnix: {
            description: 'Unix timestamp when provider acceptance window closes.',
            anyOf: [
                { type: 'integer', minimum: 1 },
                { type: 'string', pattern: '^[1-9][0-9]*$' },
            ],
        },
        deliveryDeadlineUnix: {
            description: 'Unix timestamp when provider delivery window closes.',
            anyOf: [
                { type: 'integer', minimum: 1 },
                { type: 'string', pattern: '^[1-9][0-9]*$' },
            ],
        },
        approvalTimeoutSec: {
            description: 'Timeout in seconds before provider can claim release after delivery.',
            anyOf: [
                { type: 'integer', minimum: 1 },
                { type: 'string', pattern: '^[1-9][0-9]*$' },
            ],
        },
        taskType: {
            type: 'string',
            minLength: 1,
            description: 'Short task category label (e.g. data-enrichment).',
        },
        metadataHash: {
            type: 'string',
            minLength: 1,
            description: 'Off-chain task metadata reference (IPFS CID/URI or hash string).',
        },
    },
} as const;

export const CHECK_CONTRACT_STATUS_JSON_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['escrowId'],
    properties: {
        escrowId: {
            description: 'Escrow ID to query.',
            anyOf: [
                { type: 'integer', minimum: 1 },
                { type: 'string', pattern: '^[1-9][0-9]*$' },
            ],
        },
    },
} as const;

export const SUBMIT_DELIVERY_JSON_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['escrowId', 'deliveryHash', 'deliveryUri'],
    properties: {
        escrowId: {
            description: 'Escrow ID to submit delivery for.',
            anyOf: [
                { type: 'integer', minimum: 1 },
                { type: 'string', pattern: '^[1-9][0-9]*$' },
            ],
        },
        deliveryHash: {
            description: 'Positive numeric delivery proof hash (uint256-compatible).',
            anyOf: [
                { type: 'integer', minimum: 1 },
                { type: 'string', pattern: '^[1-9][0-9]*$' },
            ],
        },
        deliveryUri: {
            type: 'string',
            minLength: 1,
            description: 'Delivery proof URI (e.g. IPFS/HTTPS).',
        },
    },
} as const;

export const ACCEPT_CONTRACT_JSON_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['escrowId'],
    properties: {
        escrowId: {
            description: 'Escrow ID to accept as provider before delivery submission.',
            anyOf: [
                { type: 'integer', minimum: 1 },
                { type: 'string', pattern: '^[1-9][0-9]*$' },
            ],
        },
    },
} as const;

export const FINALIZE_PAYMENT_JSON_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['escrowId'],
    properties: {
        escrowId: {
            description: 'Escrow ID to approve and release payment for.',
            anyOf: [
                { type: 'integer', minimum: 1 },
                { type: 'string', pattern: '^[1-9][0-9]*$' },
            ],
        },
    },
} as const;
