import { existsSync } from 'fs';
import path from 'path';
import { config as loadDotenv } from 'dotenv';
import { toNano } from '../../../node_modules/@ton/core';
import { createRuntime } from './runtime';
import { executeTool, type ToolResult } from './tools';

type ToolSuccessResult = Extract<ToolResult, { success: true }>;

function loadEnvironment(): void {
    const candidates = [
        path.resolve(process.cwd(), '.env'),
        path.resolve(process.cwd(), '../../.env'),
        path.resolve(__dirname, '../../../../../.env'),
    ];

    for (const envPath of candidates) {
        if (existsSync(envPath)) {
            loadDotenv({ path: envPath, override: false });
        }
    }
}

function nowUnix(): number {
    return Math.floor(Date.now() / 1000);
}

function resolveDemoAmountTon(): string {
    const raw =
        process.env.AGENT_ESCROW_DEMO_AMOUNT_TON?.trim() ||
        process.env.AGENT_ESCROW_VALIDATION_AMOUNT_TON?.trim() ||
        '0.20';
    const amountNano = toNano(raw);
    if (amountNano <= 0n) {
        throw new Error(`Invalid demo amount (must be > 0 TON): ${raw}`);
    }
    return raw;
}

function resolveTaskType(): string {
    const raw = process.env.AGENT_ESCROW_DEMO_TASK_TYPE?.trim() ?? 'mcp-demo';
    if (raw.length === 0) {
        throw new Error('AGENT_ESCROW_DEMO_TASK_TYPE must be non-empty when set.');
    }
    return raw;
}

function resolveMetadataHash(): string {
    const raw = process.env.AGENT_ESCROW_DEMO_METADATA_HASH?.trim();
    if (raw && raw.length > 0) {
        return raw;
    }
    return `ipfs://mcp-demo-${Date.now()}`;
}

function resolveDeliveryUri(): string {
    const raw = process.env.AGENT_ESCROW_DEMO_DELIVERY_URI?.trim();
    if (raw && raw.length > 0) {
        return raw;
    }
    return 'ipfs://mcp-demo-delivery-proof';
}

function buildReceipt(step: string, result: ToolResult): Record<string, unknown> {
    if (result.success) {
        const txSummary =
            'txSummary' in result && result.txSummary !== undefined ? result.txSummary : undefined;
        return {
            step,
            success: true,
            action: result.action,
            actorRole: result.actorRole,
            escrowId: result.escrowId,
            contractAddress: result.contractAddress,
            status: result.status,
            nextSuggestedAction: result.nextSuggestedAction,
            summary: result.summary,
            txSummary,
        };
    }

    return {
        step,
        success: false,
        action: result.action,
        escrowId: result.escrowId,
        summary: result.summary,
        error: result.error,
    };
}

function printReceipt(step: string, result: ToolResult): void {
    console.log(JSON.stringify(buildReceipt(step, result), null, 2));
}

async function callTool(
    runtime: Awaited<ReturnType<typeof createRuntime>>,
    step: string,
    toolName: string,
    args: unknown,
): Promise<ToolSuccessResult> {
    const result = await executeTool(runtime, toolName, args);
    printReceipt(step, result);

    if (!result.success) {
        throw new Error(
            [
                `${step} failed.`,
                `tool=${toolName}`,
                `code=${result.error.code}`,
                `message=${result.error.message}`,
            ].join(' '),
        );
    }

    return result;
}

function readEscrowId(result: ToolSuccessResult, step: string): string {
    if (typeof result.escrowId !== 'string' || !/^\d+$/.test(result.escrowId)) {
        throw new Error(`${step} did not return a valid escrowId.`);
    }
    return result.escrowId;
}

function assertStatus(result: ToolSuccessResult, expected: string, step: string): void {
    if (result.status !== expected) {
        throw new Error(`${step} expected status=${expected}, got status=${String(result.status)}`);
    }
}

function printHeader(runtime: Awaited<ReturnType<typeof createRuntime>>): void {
    console.log('AgentEscrow MCP Lifecycle Demo');
    console.log(
        [
            `network=${runtime.network}`,
            `contract=${runtime.contractAddress}`,
            `requester=${runtime.requesterAddress}`,
            `provider=${runtime.providerAddress}`,
            `defaultActionGasNano=${runtime.defaultSendValueNano}`,
            `amountTon=${resolveDemoAmountTon()}`,
        ].join(' | '),
    );
}

async function main(): Promise<void> {
    loadEnvironment();
    const runtime = await createRuntime();
    printHeader(runtime);

    const baseUnix = nowUnix();
    const proposeArgs = {
        providerAddress: runtime.providerAddress,
        amountTon: resolveDemoAmountTon(),
        acceptDeadlineUnix: baseUnix + 180,
        deliveryDeadlineUnix: baseUnix + 420,
        approvalTimeoutSec: 300,
        taskType: resolveTaskType(),
        metadataHash: resolveMetadataHash(),
    };

    const createResult = await callTool(runtime, 'step-1 create escrow', 'propose_contract', proposeArgs);
    assertStatus(createResult, 'Created', 'step-1 create escrow');
    const escrowId = readEscrowId(createResult, 'step-1 create escrow');

    const acceptResult = await callTool(runtime, 'step-2 accept escrow', 'accept_contract', { escrowId });
    assertStatus(acceptResult, 'Accepted', 'step-2 accept escrow');

    const deliveryResult = await callTool(runtime, 'step-3 submit delivery', 'submit_delivery', {
        escrowId,
        deliveryHash: '900001',
        deliveryUri: resolveDeliveryUri(),
    });
    assertStatus(deliveryResult, 'Delivered', 'step-3 submit delivery');

    const finalizeResult = await callTool(runtime, 'step-4 finalize payment', 'finalize_payment', { escrowId });
    assertStatus(finalizeResult, 'Completed', 'step-4 finalize payment');

    const finalStatusResult = await callTool(runtime, 'step-5 final status', 'check_contract_status', { escrowId });
    assertStatus(finalStatusResult, 'Completed', 'step-5 final status');

    console.log(
        JSON.stringify(
            {
                success: true,
                summary: `Demo lifecycle completed for escrow ${escrowId}.`,
                escrowId,
                finalStatus: finalStatusResult.status,
                contractAddress: runtime.contractAddress,
            },
            null,
            2,
        ),
    );
}

main().catch((error) => {
    const message = error instanceof Error ? error.stack ?? error.message : String(error);
    console.error(`demoLifecycle failed: ${message}`);
    process.exit(1);
});
