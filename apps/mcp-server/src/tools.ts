import { ZodError } from 'zod';
import { EscrowStatus, type AgentEscrowActionResult, type EscrowRecord } from '../../../sdk/src';
import {
    ACCEPT_CONTRACT_JSON_SCHEMA,
    CHECK_CONTRACT_STATUS_JSON_SCHEMA,
    FINALIZE_PAYMENT_JSON_SCHEMA,
    PROPOSE_CONTRACT_JSON_SCHEMA,
    SUBMIT_DELIVERY_JSON_SCHEMA,
    parseAcceptContractInput,
    parseCheckContractStatusInput,
    parseFinalizePaymentInput,
    parseProposeContractInput,
    parseSubmitDeliveryInput,
} from './schemas';
import type { McpRuntime } from './runtime';

export interface ToolDefinition {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
}

export const TOOL_DEFINITIONS: ToolDefinition[] = [
    {
        name: 'propose_contract',
        description:
            'Create a new escrow proposal on TON testnet using the configured requester wallet. ' +
            'Provide providerAddress, amountTon, deadlines, timeout, taskType, and metadataHash.',
        inputSchema: PROPOSE_CONTRACT_JSON_SCHEMA as unknown as Record<string, unknown>,
    },
    {
        name: 'check_contract_status',
        description:
            'Read escrow status and details for a given escrowId from the configured AgentEscrow contract on testnet.',
        inputSchema: CHECK_CONTRACT_STATUS_JSON_SCHEMA as unknown as Record<string, unknown>,
    },
    {
        name: 'submit_delivery',
        description:
            'Submit provider delivery proof for an escrow using the configured provider wallet. ' +
            'Requires escrowId, deliveryHash, and deliveryUri.',
        inputSchema: SUBMIT_DELIVERY_JSON_SCHEMA as unknown as Record<string, unknown>,
    },
    {
        name: 'accept_contract',
        description: 'Accept an escrow as provider before submitting delivery proof.',
        inputSchema: ACCEPT_CONTRACT_JSON_SCHEMA as unknown as Record<string, unknown>,
    },
    {
        name: 'finalize_payment',
        description:
            'Approve delivery and finalize escrow payment release using the configured requester wallet.',
        inputSchema: FINALIZE_PAYMENT_JSON_SCHEMA as unknown as Record<string, unknown>,
    },
];

export type ToolResult =
    | {
          success: true;
          [key: string]: unknown;
      }
    | {
          success: false;
          error: {
              code: string;
              message: string;
          };
      };

type EscrowSnapshot = {
    status: EscrowStatus;
    escrow: EscrowRecord;
};

class ToolExecutionError extends Error {
    readonly code: string;

    constructor(code: string, message: string) {
        super(message);
        this.name = 'ToolExecutionError';
        this.code = code;
    }
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function parsePositiveIntEnv(name: string, fallback: number): number {
    const raw = process.env[name];
    if (!raw) {
        return fallback;
    }

    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed <= 0) {
        return fallback;
    }

    return parsed;
}

function getStateConfirmationConfig(): { maxAttempts: number; pollMs: number } {
    return {
        maxAttempts: parsePositiveIntEnv('AGENT_ESCROW_CONFIRM_MAX_ATTEMPTS', 12),
        pollMs: parsePositiveIntEnv('AGENT_ESCROW_CONFIRM_POLL_MS', 1500),
    };
}

function toJsonSafe(value: unknown): unknown {
    if (typeof value === 'bigint') {
        return value.toString();
    }

    if (Array.isArray(value)) {
        return value.map((entry) => toJsonSafe(entry));
    }

    if (value !== null && typeof value === 'object') {
        const output: Record<string, unknown> = {};
        for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
            output[key] = toJsonSafe(entry);
        }
        return output;
    }

    return value;
}

function formatEscrowRecord(escrow: EscrowRecord): Record<string, unknown> {
    return toJsonSafe(escrow) as Record<string, unknown>;
}

function buildTxSummary(
    result: AgentEscrowActionResult,
    resolvedEscrowId?: bigint,
): Record<string, string | undefined> {
    return {
        action: result.action,
        escrowId: resolvedEscrowId?.toString() ?? result.escrowId?.toString(),
        attachedValueNano: result.attachedValue.toString(),
    };
}

function buildPostState(snapshot: EscrowSnapshot): Record<string, unknown> {
    return {
        status: snapshot.status,
        escrow: formatEscrowRecord(snapshot.escrow),
    };
}

async function readEscrowSnapshot(runtime: McpRuntime, escrowId: bigint): Promise<EscrowSnapshot> {
    const [status, escrow] = await Promise.all([
        runtime.readSdk.getEscrowStatus({ escrowId }),
        runtime.readSdk.getEscrow({ escrowId }),
    ]);
    return { status, escrow };
}

async function waitForEscrowCountIncrement(runtime: McpRuntime, beforeCount: bigint): Promise<bigint> {
    const { maxAttempts, pollMs } = getStateConfirmationConfig();
    let lastObserved = beforeCount;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const currentCount = await runtime.readSdk.getEscrowCount();
        lastObserved = currentCount;
        if (currentCount > beforeCount) {
            return currentCount;
        }

        if (attempt < maxAttempts) {
            await sleep(pollMs);
        }
    }

    throw new ToolExecutionError(
        'ESCROW_COUNT_CONFIRMATION_FAILED',
        [
            `Escrow count did not increase after propose_contract (before=${beforeCount.toString()}, lastObserved=${lastObserved.toString()}).`,
            'The create message was sent but no new escrow was observed.',
            'Possible causes: contract-level rejection (for example, amount too close to minimum after fees) or delayed finality beyond confirmation window.',
        ].join(' '),
    );
}

async function waitForEscrowStatus(
    runtime: McpRuntime,
    escrowId: bigint,
    expectedStatus: EscrowStatus,
): Promise<EscrowSnapshot> {
    const { maxAttempts, pollMs } = getStateConfirmationConfig();
    let lastObservedStatus: string | undefined;
    let lastErrorMessage: string | undefined;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            const snapshot = await readEscrowSnapshot(runtime, escrowId);
            lastObservedStatus = snapshot.status;
            if (snapshot.status === expectedStatus) {
                return snapshot;
            }
        } catch (error) {
            lastErrorMessage = error instanceof Error ? error.message : String(error);
        }

        if (attempt < maxAttempts) {
            await sleep(pollMs);
        }
    }

    const details = [
        `escrowId=${escrowId.toString()}`,
        `expectedStatus=${expectedStatus}`,
        `lastObservedStatus=${lastObservedStatus ?? 'unavailable'}`,
        lastErrorMessage ? `lastError=${lastErrorMessage}` : undefined,
    ]
        .filter((entry) => entry !== undefined)
        .join(', ');

    throw new ToolExecutionError(
        'STATE_CONFIRMATION_FAILED',
        `Post-action status confirmation failed (${details})`,
    );
}

async function assertEscrowStatus(
    runtime: McpRuntime,
    escrowId: bigint,
    expectedStatus: EscrowStatus,
    actionName: string,
): Promise<EscrowSnapshot> {
    const snapshot = await readEscrowSnapshot(runtime, escrowId);
    if (snapshot.status !== expectedStatus) {
        throw new ToolExecutionError(
            'INVALID_STATE_TRANSITION',
            [
                `${actionName} requires escrow status=${expectedStatus}.`,
                `escrowId=${escrowId.toString()}`,
                `currentStatus=${snapshot.status}`,
            ].join(' '),
        );
    }

    return snapshot;
}

function resolveCreatedEscrowId(actionEscrowId: bigint | undefined, countBefore: bigint, countAfter: bigint): bigint {
    if (actionEscrowId !== undefined && actionEscrowId > countBefore && actionEscrowId <= countAfter) {
        return actionEscrowId;
    }

    if (countAfter === countBefore + 1n) {
        return countAfter;
    }

    throw new ToolExecutionError(
        'ESCROW_ID_RESOLUTION_FAILED',
        [
            'Unable to deterministically resolve created escrowId.',
            `before=${countBefore.toString()}`,
            `after=${countAfter.toString()}`,
            `actionEscrowId=${actionEscrowId?.toString() ?? 'undefined'}`,
        ].join(' '),
    );
}

function formatError(error: unknown, fallbackCode = 'INTERNAL_ERROR'): ToolResult {
    if (error instanceof ZodError) {
        return {
            success: false,
            error: {
                code: 'VALIDATION_ERROR',
                message: error.issues.map((issue) => issue.message).join('; '),
            },
        };
    }

    if (error instanceof Error) {
        const detailedError = error as Error & {
            code?: unknown;
            response?: {
                status?: unknown;
                data?: unknown;
            };
        };
        const errorCode = detailedError.code;
        const responseStatus =
            detailedError.response?.status !== undefined ? String(detailedError.response.status) : undefined;
        const responseData =
            detailedError.response?.data !== undefined
                ? (() => {
                      try {
                          return JSON.stringify(detailedError.response.data);
                      } catch {
                          return String(detailedError.response.data);
                      }
                  })()
                : undefined;
        const messageParts = [
            error.message,
            responseStatus ? `httpStatus=${responseStatus}` : undefined,
            responseData ? `rpc=${responseData}` : undefined,
        ].filter((part) => part !== undefined);
        return {
            success: false,
            error: {
                code: typeof errorCode === 'string' && errorCode.length > 0 ? errorCode : fallbackCode,
                message: messageParts.join(' | '),
            },
        };
    }

    return {
        success: false,
        error: {
            code: fallbackCode,
            message: String(error),
        },
    };
}

async function handleProposeContract(runtime: McpRuntime, args: unknown): Promise<ToolResult> {
    try {
        const input = parseProposeContractInput(args);
        const countBefore = await runtime.readSdk.getEscrowCount();
        const action = await runtime.requesterSdk.createEscrow({
            providerAddress: input.providerAddress,
            amount: input.amountNano,
            acceptDeadline: input.acceptDeadlineUnix,
            deliveryDeadline: input.deliveryDeadlineUnix,
            approvalTimeout: input.approvalTimeoutSec,
            taskType: input.taskType,
            metadataHash: input.metadataHash,
        });
        const countAfter = await waitForEscrowCountIncrement(runtime, countBefore);
        const resolvedEscrowId = resolveCreatedEscrowId(action.escrowId, countBefore, countAfter);
        const postState = await waitForEscrowStatus(runtime, resolvedEscrowId, EscrowStatus.Created);

        return {
            success: true,
            escrowId: resolvedEscrowId.toString(),
            contractAddress: runtime.contractAddress,
            txSummary: buildTxSummary(action, resolvedEscrowId),
            escrowIdResolution: {
                countBefore: countBefore.toString(),
                countAfter: countAfter.toString(),
                actionEscrowId: action.escrowId?.toString(),
            },
            postState: buildPostState(postState),
        };
    } catch (error) {
        return formatError(error, 'PROPOSE_CONTRACT_FAILED');
    }
}

async function handleCheckContractStatus(runtime: McpRuntime, args: unknown): Promise<ToolResult> {
    try {
        const input = parseCheckContractStatusInput(args);
        const snapshot = await readEscrowSnapshot(runtime, input.escrowId);

        return {
            success: true,
            escrowId: input.escrowId.toString(),
            status: snapshot.status,
            escrow: formatEscrowRecord(snapshot.escrow),
            contractAddress: runtime.contractAddress,
        };
    } catch (error) {
        return formatError(error, 'CHECK_CONTRACT_STATUS_FAILED');
    }
}

async function handleSubmitDelivery(runtime: McpRuntime, args: unknown): Promise<ToolResult> {
    try {
        const input = parseSubmitDeliveryInput(args);
        await assertEscrowStatus(runtime, input.escrowId, EscrowStatus.Accepted, 'submit_delivery');
        const action = await runtime.providerSdk.submitDelivery({
            escrowId: input.escrowId,
            deliveryHash: input.deliveryHash,
            deliveryUri: input.deliveryUri,
        });
        const postState = await waitForEscrowStatus(runtime, input.escrowId, EscrowStatus.Delivered);

        return {
            success: true,
            escrowId: input.escrowId.toString(),
            contractAddress: runtime.contractAddress,
            txSummary: buildTxSummary(action),
            postState: buildPostState(postState),
        };
    } catch (error) {
        return formatError(error, 'SUBMIT_DELIVERY_FAILED');
    }
}

async function handleAcceptContract(runtime: McpRuntime, args: unknown): Promise<ToolResult> {
    try {
        const input = parseAcceptContractInput(args);
        await assertEscrowStatus(runtime, input.escrowId, EscrowStatus.Created, 'accept_contract');
        const action = await runtime.providerSdk.acceptEscrow({
            escrowId: input.escrowId,
        });
        const postState = await waitForEscrowStatus(runtime, input.escrowId, EscrowStatus.Accepted);

        return {
            success: true,
            escrowId: input.escrowId.toString(),
            contractAddress: runtime.contractAddress,
            txSummary: buildTxSummary(action),
            postState: buildPostState(postState),
        };
    } catch (error) {
        return formatError(error, 'ACCEPT_CONTRACT_FAILED');
    }
}

async function handleFinalizePayment(runtime: McpRuntime, args: unknown): Promise<ToolResult> {
    try {
        const input = parseFinalizePaymentInput(args);
        await assertEscrowStatus(runtime, input.escrowId, EscrowStatus.Delivered, 'finalize_payment');
        const action = await runtime.requesterSdk.approveDelivery({
            escrowId: input.escrowId,
        });
        const postState = await waitForEscrowStatus(runtime, input.escrowId, EscrowStatus.Completed);

        return {
            success: true,
            escrowId: input.escrowId.toString(),
            contractAddress: runtime.contractAddress,
            txSummary: buildTxSummary(action),
            postState: buildPostState(postState),
        };
    } catch (error) {
        return formatError(error, 'FINALIZE_PAYMENT_FAILED');
    }
}

export async function executeTool(runtime: McpRuntime, toolName: string, args: unknown): Promise<ToolResult> {
    switch (toolName) {
        case 'propose_contract':
            return await handleProposeContract(runtime, args);
        case 'check_contract_status':
            return await handleCheckContractStatus(runtime, args);
        case 'submit_delivery':
            return await handleSubmitDelivery(runtime, args);
        case 'accept_contract':
            return await handleAcceptContract(runtime, args);
        case 'finalize_payment':
            return await handleFinalizePayment(runtime, args);
        default:
            return {
                success: false,
                error: {
                    code: 'UNKNOWN_TOOL',
                    message: `Unsupported tool: ${toolName}`,
                },
            };
    }
}

export function toMcpToolResult(result: ToolResult): {
    content: Array<{ type: 'text'; text: string }>;
    isError?: boolean;
} {
    const text = JSON.stringify(toJsonSafe(result), null, 2);
    if (result.success) {
        return {
            content: [{ type: 'text', text }],
        };
    }

    return {
        content: [{ type: 'text', text }],
        isError: true,
    };
}
