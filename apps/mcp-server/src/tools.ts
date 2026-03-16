import { ZodError } from 'zod';
import type { AgentEscrowActionResult, EscrowRecord } from '../../../sdk/src';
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

function buildTxSummary(result: AgentEscrowActionResult): Record<string, string | undefined> {
    return {
        action: result.action,
        escrowId: result.escrowId?.toString(),
        attachedValueNano: result.attachedValue.toString(),
    };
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
        const errorCode = (error as Error & { code?: unknown }).code;
        return {
            success: false,
            error: {
                code: typeof errorCode === 'string' && errorCode.length > 0 ? errorCode : fallbackCode,
                message: error.message,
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
        const action = await runtime.requesterSdk.createEscrow({
            providerAddress: input.providerAddress,
            amount: input.amountNano,
            acceptDeadline: input.acceptDeadlineUnix,
            deliveryDeadline: input.deliveryDeadlineUnix,
            approvalTimeout: input.approvalTimeoutSec,
            taskType: input.taskType,
            metadataHash: input.metadataHash,
        });

        return {
            success: true,
            escrowId: action.escrowId?.toString(),
            contractAddress: runtime.contractAddress,
            txSummary: buildTxSummary(action),
        };
    } catch (error) {
        return formatError(error, 'PROPOSE_CONTRACT_FAILED');
    }
}

async function handleCheckContractStatus(runtime: McpRuntime, args: unknown): Promise<ToolResult> {
    try {
        const input = parseCheckContractStatusInput(args);
        const [status, escrow] = await Promise.all([
            runtime.readSdk.getEscrowStatus({ escrowId: input.escrowId }),
            runtime.readSdk.getEscrow({ escrowId: input.escrowId }),
        ]);

        return {
            success: true,
            escrowId: input.escrowId.toString(),
            status,
            escrow: formatEscrowRecord(escrow),
            contractAddress: runtime.contractAddress,
        };
    } catch (error) {
        return formatError(error, 'CHECK_CONTRACT_STATUS_FAILED');
    }
}

async function handleSubmitDelivery(runtime: McpRuntime, args: unknown): Promise<ToolResult> {
    try {
        const input = parseSubmitDeliveryInput(args);
        const action = await runtime.providerSdk.submitDelivery({
            escrowId: input.escrowId,
            deliveryHash: input.deliveryHash,
            deliveryUri: input.deliveryUri,
        });

        return {
            success: true,
            escrowId: input.escrowId.toString(),
            contractAddress: runtime.contractAddress,
            txSummary: buildTxSummary(action),
        };
    } catch (error) {
        return formatError(error, 'SUBMIT_DELIVERY_FAILED');
    }
}

async function handleAcceptContract(runtime: McpRuntime, args: unknown): Promise<ToolResult> {
    try {
        const input = parseAcceptContractInput(args);
        const action = await runtime.providerSdk.acceptEscrow({
            escrowId: input.escrowId,
        });

        return {
            success: true,
            escrowId: input.escrowId.toString(),
            contractAddress: runtime.contractAddress,
            txSummary: buildTxSummary(action),
        };
    } catch (error) {
        return formatError(error, 'ACCEPT_CONTRACT_FAILED');
    }
}

async function handleFinalizePayment(runtime: McpRuntime, args: unknown): Promise<ToolResult> {
    try {
        const input = parseFinalizePaymentInput(args);
        const action = await runtime.requesterSdk.approveDelivery({
            escrowId: input.escrowId,
        });

        return {
            success: true,
            escrowId: input.escrowId.toString(),
            contractAddress: runtime.contractAddress,
            txSummary: buildTxSummary(action),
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
