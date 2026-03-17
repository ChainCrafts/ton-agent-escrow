import { existsSync } from 'fs';
import { mkdir, writeFile } from 'fs/promises';
import path from 'path';
import { config as loadDotenv } from 'dotenv';
import { Address, toNano } from '../../../node_modules/@ton/core';
import { TonClient } from '../../../node_modules/@ton/ton';
import { createRuntime, type McpRuntime } from './runtime';
import { executeTool, type ToolResult } from './tools';

type ScenarioResultStatus = 'PASS' | 'FAIL' | 'BLOCKED';

type ValidationRow = {
    scenario: string;
    expected: string;
    result: ScenarioResultStatus;
    evidence: string;
};

type ToolCallLog = {
    id: number;
    attempt: number;
    timestamp: string;
    scenario: string;
    step: string;
    tool: string;
    args: unknown;
    result: ToolResult;
};

type ValidationReport = {
    generatedAt: string;
    network: string;
    contractAddress: string;
    requesterAddress: string;
    providerAddress: string;
    defaultSendValueNano: string;
    rows: ValidationRow[];
    logs: ToolCallLog[];
};

type RuntimePair = {
    normal: McpRuntime;
    swapped: McpRuntime;
};

type ValidationState = {
    rows: ValidationRow[];
    logs: ToolCallLog[];
    nextLogId: number;
};

type ToolSuccessResult = Extract<ToolResult, { success: true }>;
type ToolFailureResult = { success: false; error: { code: string; message: string } };

type OnChainScenarioSpec = {
    scenario: string;
    expected: string;
};

const VALIDATION_CREATE_SCENARIO_COUNT = 9n;
const VALIDATION_REQUESTER_NON_CREATE_SENDS = 3n;
const VALIDATION_PROVIDER_SENDS = 12n;
const VALIDATION_FEE_BUFFER_TON = '0.3';
const MIN_ESCROW_AMOUNT_WITH_RESERVE_TON = '0.20';

const ON_CHAIN_SCENARIOS: OnChainScenarioSpec[] = [
    {
        scenario: 'happy path lifecycle',
        expected: 'Created -> Accepted -> Delivered -> Completed',
    },
    {
        scenario: 'requester cannot accept',
        expected: 'accept_contract rejected when executed by requester role',
    },
    {
        scenario: 'provider cannot finalize',
        expected: 'finalize_payment rejected when executed by provider role',
    },
    {
        scenario: 'submit before accept fails',
        expected: 'submit_delivery rejected in Created state',
    },
    {
        scenario: 'finalize before delivery fails',
        expected: 'finalize_payment rejected in Accepted state',
    },
    {
        scenario: 'accept after deadline fails',
        expected: 'accept_contract rejected after accept deadline',
    },
    {
        scenario: 'submit after delivery deadline fails',
        expected: 'submit_delivery rejected after delivery deadline',
    },
    {
        scenario: 'double accept fails',
        expected: 'second accept_contract is rejected',
    },
    {
        scenario: 'double finalize fails',
        expected: 'second finalize_payment is rejected',
    },
    {
        scenario: 'invalid escrowId not found fails',
        expected: 'accept_contract rejects unknown positive escrowId',
    },
];

function nowUnix(): number {
    return Math.floor(Date.now() / 1000);
}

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

function parseApiKey(): string | undefined {
    const raw = process.env.AGENT_ESCROW_RPC_API_KEY;
    if (!raw) {
        return undefined;
    }
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : undefined;
}

function parseRpcEndpoint(): string {
    const raw = process.env.AGENT_ESCROW_RPC_ENDPOINT?.trim();
    return raw && raw.length > 0 ? raw : 'https://testnet.toncenter.com/api/v2/jsonRPC';
}

function resolveValidationAmountTon(): string {
    const raw = process.env.AGENT_ESCROW_VALIDATION_AMOUNT_TON?.trim();
    return raw && raw.length > 0 ? raw : '0.25';
}

function resolveValidationAmountNano(): bigint {
    const amountTon = resolveValidationAmountTon();
    const amountNano = toNano(amountTon);
    const minNano = toNano(MIN_ESCROW_AMOUNT_WITH_RESERVE_TON);
    if (amountNano < minNano) {
        throw new Error(
            [
                `AGENT_ESCROW_VALIDATION_AMOUNT_TON is too low: ${amountTon}.`,
                `Minimum is ${MIN_ESCROW_AMOUNT_WITH_RESERVE_TON} TON (contract gas reserve + minimum escrow).`,
            ].join(' '),
        );
    }
    return amountNano;
}

async function checkWalletFunding(runtime: McpRuntime): Promise<{ ok: boolean; detail: string }> {
    const client = new TonClient({
        endpoint: parseRpcEndpoint(),
        apiKey: parseApiKey(),
    });

    const requesterAddress = Address.parse(runtime.requesterAddress);
    const providerAddress = Address.parse(runtime.providerAddress);
    const [requesterBalance, providerBalance] = await Promise.all([
        client.getBalance(requesterAddress),
        client.getBalance(providerAddress),
    ]);

    const validationAmountNano = resolveValidationAmountNano();
    const actionGasNano = BigInt(runtime.defaultSendValueNano);
    const feeBufferNano = toNano(VALIDATION_FEE_BUFFER_TON);
    const minRequesterBalance =
        validationAmountNano * VALIDATION_CREATE_SCENARIO_COUNT +
        actionGasNano * VALIDATION_REQUESTER_NON_CREATE_SENDS +
        feeBufferNano;
    const minProviderBalance = actionGasNano * VALIDATION_PROVIDER_SENDS + feeBufferNano;
    const detail = [
        `requesterBalanceNano=${requesterBalance.toString()}`,
        `providerBalanceNano=${providerBalance.toString()}`,
        `requiredRequesterNano=${minRequesterBalance.toString()}`,
        `requiredProviderNano=${minProviderBalance.toString()}`,
        `validationAmountTon=${resolveValidationAmountTon()}`,
        `actionGasNano=${actionGasNano.toString()}`,
    ].join(', ');

    if (requesterBalance < minRequesterBalance || providerBalance < minProviderBalance) {
        return {
            ok: false,
            detail: `Insufficient wallet funding for live matrix (${detail})`,
        };
    }

    return {
        ok: true,
        detail,
    };
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function escapeMarkdownCell(value: string): string {
    return value.replace(/\|/g, '\\|').replace(/\n/g, '<br />');
}

function isToolSuccess(result: ToolResult): result is Extract<ToolResult, { success: true }> {
    return result.success;
}

function isRateLimitError(result: ToolResult): boolean {
    if (result.success) {
        return false;
    }

    return (
        result.error.message.includes('httpStatus=429') ||
        result.error.message.includes('"code":429') ||
        result.error.message.includes('Ratelimit exceed')
    );
}

function assertSuccess(result: ToolResult, context: string): ToolSuccessResult {
    if (!result.success) {
        throw new Error(`${context} failed: ${result.error.code} - ${result.error.message}`);
    }
    return result;
}

function assertFailure(result: ToolResult, context: string): ToolFailureResult {
    if (isToolSuccess(result)) {
        throw new Error(`${context} unexpectedly succeeded`);
    }
    return result as ToolFailureResult;
}

function parseEscrowId(result: ToolSuccessResult, context: string): bigint {
    const raw = result.escrowId;
    if (typeof raw !== 'string' || !/^\d+$/.test(raw)) {
        throw new Error(`${context} did not return a valid escrowId string`);
    }
    return BigInt(raw);
}

function parseStatus(result: ToolSuccessResult, context: string): string {
    const status = result.status;
    if (typeof status !== 'string' || status.length === 0) {
        throw new Error(`${context} did not return a valid status`);
    }
    return status;
}

function ensureStatus(
    result: ToolSuccessResult,
    expectedStatus: string,
    context: string,
): void {
    const status = parseStatus(result, context);
    if (status !== expectedStatus) {
        throw new Error(`${context} expected status=${expectedStatus}, got status=${status}`);
    }
}

function buildProposeArgs(runtime: McpRuntime, overrides?: Partial<Record<string, unknown>>): Record<string, unknown> {
    const currentUnix = nowUnix();
    return {
        providerAddress: runtime.providerAddress,
        amountTon: resolveValidationAmountTon(),
        acceptDeadlineUnix: currentUnix + 180,
        deliveryDeadlineUnix: currentUnix + 420,
        approvalTimeoutSec: 300,
        taskType: 'mcp-validation',
        metadataHash: `ipfs://mcp-validation-${currentUnix}`,
        ...(overrides ?? {}),
    };
}

function buildRoleSwappedRuntime(runtime: McpRuntime): McpRuntime {
    return {
        ...runtime,
        requesterAddress: runtime.providerAddress,
        providerAddress: runtime.requesterAddress,
        requesterSdk: runtime.providerSdk,
        providerSdk: runtime.requesterSdk,
    };
}

async function callTool(
    state: ValidationState,
    runtime: McpRuntime,
    scenario: string,
    step: string,
    tool: string,
    args: unknown,
): Promise<{ result: ToolResult; logId: number }> {
    const maxAttempts = 4;
    let attempt = 1;

    while (true) {
        const result = await executeTool(runtime, tool, args);
        const logId = state.nextLogId;
        state.nextLogId += 1;

        state.logs.push({
            id: logId,
            attempt,
            timestamp: new Date().toISOString(),
            scenario,
            step,
            tool,
            args,
            result,
        });

        if (isRateLimitError(result) && attempt < maxAttempts) {
            await sleep(1000 * attempt);
            attempt += 1;
            continue;
        }

        return { result, logId };
    }
}

async function waitUntilAfter(unixTs: number, paddingSec = 1): Promise<void> {
    const waitMs = Math.max(0, (unixTs + paddingSec - nowUnix()) * 1000);
    if (waitMs > 0) {
        await sleep(waitMs);
    }
}

function addRow(state: ValidationState, row: ValidationRow): void {
    state.rows.push(row);
}

function addBlockedOnChainRows(state: ValidationState, reason: string): void {
    for (const spec of ON_CHAIN_SCENARIOS) {
        addRow(state, {
            scenario: spec.scenario,
            expected: spec.expected,
            result: 'BLOCKED',
            evidence: reason,
        });
    }
}

async function runScenario(
    state: ValidationState,
    scenario: string,
    expected: string,
    run: () => Promise<{ evidence: string }>,
): Promise<void> {
    try {
        const { evidence } = await run();
        addRow(state, {
            scenario,
            expected,
            result: 'PASS',
            evidence,
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        addRow(state, {
            scenario,
            expected,
            result: 'FAIL',
            evidence: message,
        });
    }
}

async function runPrechainValidationScenarios(state: ValidationState, runtime: McpRuntime): Promise<void> {
    await runScenario(
        state,
        'malformed TON address fails',
        'propose_contract returns validation error',
        async () => {
            const { result, logId } = await callTool(
                state,
                runtime,
                'malformed TON address fails',
                'propose with malformed provider address',
                'propose_contract',
                buildProposeArgs(runtime, { providerAddress: 'not-a-ton-address' }),
            );
            const failure = assertFailure(result, 'Malformed address scenario');
            return { evidence: `log#${logId} code=${failure.error.code}` };
        },
    );

    await runScenario(
        state,
        'zero amount fails',
        'propose_contract rejects amountTon=0',
        async () => {
            const { result, logId } = await callTool(
                state,
                runtime,
                'zero amount fails',
                'propose with amountTon=0',
                'propose_contract',
                buildProposeArgs(runtime, { amountTon: '0' }),
            );
            const failure = assertFailure(result, 'Zero amount scenario');
            return { evidence: `log#${logId} code=${failure.error.code}` };
        },
    );

    await runScenario(
        state,
        'deliveryDeadlineUnix <= acceptDeadlineUnix fails',
        'propose_contract rejects invalid deadline ordering',
        async () => {
            const baseUnix = nowUnix() + 120;
            const { result, logId } = await callTool(
                state,
                runtime,
                'deliveryDeadlineUnix <= acceptDeadlineUnix fails',
                'propose with invalid deadline ordering',
                'propose_contract',
                buildProposeArgs(runtime, {
                    acceptDeadlineUnix: baseUnix,
                    deliveryDeadlineUnix: baseUnix,
                }),
            );
            const failure = assertFailure(result, 'Invalid deadline ordering scenario');
            return { evidence: `log#${logId} code=${failure.error.code}` };
        },
    );

    await runScenario(
        state,
        'invalid escrowId parse fails',
        'check_contract_status rejects escrowId=0',
        async () => {
            const { result, logId } = await callTool(
                state,
                runtime,
                'invalid escrowId parse fails',
                'check status with escrowId=0',
                'check_contract_status',
                { escrowId: 0 },
            );
            const failure = assertFailure(result, 'Invalid escrowId parse scenario');
            return { evidence: `log#${logId} code=${failure.error.code}` };
        },
    );
}

async function runOnChainValidationScenarios(state: ValidationState, runtimes: RuntimePair): Promise<void> {
    const runtime = runtimes.normal;
    const swapped = runtimes.swapped;

    await runScenario(
        state,
        'happy path lifecycle',
        'Created -> Accepted -> Delivered -> Completed',
        async () => {
            const ids: number[] = [];

            const createCall = await callTool(
                state,
                runtime,
                'happy path lifecycle',
                'propose escrow',
                'propose_contract',
                buildProposeArgs(runtime),
            );
            ids.push(createCall.logId);
            const createResult = assertSuccess(createCall.result, 'Happy path create');
            const escrowId = parseEscrowId(createResult, 'Happy path create');

            const createdCheck = await callTool(
                state,
                runtime,
                'happy path lifecycle',
                'check after create',
                'check_contract_status',
                { escrowId: escrowId.toString() },
            );
            ids.push(createdCheck.logId);
            ensureStatus(assertSuccess(createdCheck.result, 'Happy path check after create'), 'Created', 'happy path');

            const acceptCall = await callTool(
                state,
                runtime,
                'happy path lifecycle',
                'accept escrow',
                'accept_contract',
                { escrowId: escrowId.toString() },
            );
            ids.push(acceptCall.logId);
            assertSuccess(acceptCall.result, 'Happy path accept');

            const acceptedCheck = await callTool(
                state,
                runtime,
                'happy path lifecycle',
                'check after accept',
                'check_contract_status',
                { escrowId: escrowId.toString() },
            );
            ids.push(acceptedCheck.logId);
            ensureStatus(assertSuccess(acceptedCheck.result, 'Happy path check after accept'), 'Accepted', 'happy path');

            const submitCall = await callTool(
                state,
                runtime,
                'happy path lifecycle',
                'submit delivery',
                'submit_delivery',
                {
                    escrowId: escrowId.toString(),
                    deliveryHash: '101',
                    deliveryUri: 'ipfs://mcp-validation-happy',
                },
            );
            ids.push(submitCall.logId);
            assertSuccess(submitCall.result, 'Happy path submit');

            const deliveredCheck = await callTool(
                state,
                runtime,
                'happy path lifecycle',
                'check after submit',
                'check_contract_status',
                { escrowId: escrowId.toString() },
            );
            ids.push(deliveredCheck.logId);
            ensureStatus(
                assertSuccess(deliveredCheck.result, 'Happy path check after submit'),
                'Delivered',
                'happy path',
            );

            const finalizeCall = await callTool(
                state,
                runtime,
                'happy path lifecycle',
                'finalize payment',
                'finalize_payment',
                { escrowId: escrowId.toString() },
            );
            ids.push(finalizeCall.logId);
            assertSuccess(finalizeCall.result, 'Happy path finalize');

            const completedCheck = await callTool(
                state,
                runtime,
                'happy path lifecycle',
                'check after finalize',
                'check_contract_status',
                { escrowId: escrowId.toString() },
            );
            ids.push(completedCheck.logId);
            ensureStatus(
                assertSuccess(completedCheck.result, 'Happy path check after finalize'),
                'Completed',
                'happy path',
            );

            return {
                evidence: `escrowId=${escrowId.toString()} logs=${ids.map((id) => `#${id}`).join(',')}`,
            };
        },
    );

    await runScenario(
        state,
        'requester cannot accept',
        'accept_contract rejected when executed by requester role',
        async () => {
            const ids: number[] = [];
            const create = await callTool(
                state,
                runtime,
                'requester cannot accept',
                'propose escrow',
                'propose_contract',
                buildProposeArgs(runtime),
            );
            ids.push(create.logId);
            const escrowId = parseEscrowId(assertSuccess(create.result, 'Create for requester cannot accept'), 'create');

            const badAccept = await callTool(
                state,
                swapped,
                'requester cannot accept',
                'requester attempts accept_contract via role swap',
                'accept_contract',
                { escrowId: escrowId.toString() },
            );
            ids.push(badAccept.logId);
            assertFailure(badAccept.result, 'Requester cannot accept scenario');

            const check = await callTool(
                state,
                runtime,
                'requester cannot accept',
                'check status unchanged',
                'check_contract_status',
                { escrowId: escrowId.toString() },
            );
            ids.push(check.logId);
            ensureStatus(assertSuccess(check.result, 'Requester cannot accept status check'), 'Created', 'role check');

            return { evidence: `escrowId=${escrowId.toString()} logs=${ids.map((id) => `#${id}`).join(',')}` };
        },
    );

    await runScenario(
        state,
        'provider cannot finalize',
        'finalize_payment rejected when executed by provider role',
        async () => {
            const ids: number[] = [];
            const create = await callTool(
                state,
                runtime,
                'provider cannot finalize',
                'propose escrow',
                'propose_contract',
                buildProposeArgs(runtime),
            );
            ids.push(create.logId);
            const escrowId = parseEscrowId(assertSuccess(create.result, 'Create for provider cannot finalize'), 'create');

            const accept = await callTool(
                state,
                runtime,
                'provider cannot finalize',
                'accept escrow',
                'accept_contract',
                { escrowId: escrowId.toString() },
            );
            ids.push(accept.logId);
            assertSuccess(accept.result, 'provider cannot finalize accept');

            const submit = await callTool(
                state,
                runtime,
                'provider cannot finalize',
                'submit delivery',
                'submit_delivery',
                {
                    escrowId: escrowId.toString(),
                    deliveryHash: '102',
                    deliveryUri: 'ipfs://mcp-validation-provider-finalize',
                },
            );
            ids.push(submit.logId);
            assertSuccess(submit.result, 'provider cannot finalize submit');

            const badFinalize = await callTool(
                state,
                swapped,
                'provider cannot finalize',
                'provider attempts finalize_payment via role swap',
                'finalize_payment',
                { escrowId: escrowId.toString() },
            );
            ids.push(badFinalize.logId);
            assertFailure(badFinalize.result, 'Provider cannot finalize scenario');

            const check = await callTool(
                state,
                runtime,
                'provider cannot finalize',
                'check status unchanged',
                'check_contract_status',
                { escrowId: escrowId.toString() },
            );
            ids.push(check.logId);
            ensureStatus(assertSuccess(check.result, 'provider cannot finalize status check'), 'Delivered', 'role check');

            return { evidence: `escrowId=${escrowId.toString()} logs=${ids.map((id) => `#${id}`).join(',')}` };
        },
    );

    await runScenario(
        state,
        'submit before accept fails',
        'submit_delivery rejected in Created state',
        async () => {
            const ids: number[] = [];
            const create = await callTool(
                state,
                runtime,
                'submit before accept fails',
                'propose escrow',
                'propose_contract',
                buildProposeArgs(runtime),
            );
            ids.push(create.logId);
            const escrowId = parseEscrowId(assertSuccess(create.result, 'Create for submit-before-accept'), 'create');

            const submit = await callTool(
                state,
                runtime,
                'submit before accept fails',
                'submit before accept',
                'submit_delivery',
                {
                    escrowId: escrowId.toString(),
                    deliveryHash: '103',
                    deliveryUri: 'ipfs://mcp-validation-submit-before-accept',
                },
            );
            ids.push(submit.logId);
            assertFailure(submit.result, 'Submit before accept scenario');

            const check = await callTool(
                state,
                runtime,
                'submit before accept fails',
                'check status unchanged',
                'check_contract_status',
                { escrowId: escrowId.toString() },
            );
            ids.push(check.logId);
            ensureStatus(assertSuccess(check.result, 'submit before accept status check'), 'Created', 'state check');

            return { evidence: `escrowId=${escrowId.toString()} logs=${ids.map((id) => `#${id}`).join(',')}` };
        },
    );

    await runScenario(
        state,
        'finalize before delivery fails',
        'finalize_payment rejected in Accepted state',
        async () => {
            const ids: number[] = [];
            const create = await callTool(
                state,
                runtime,
                'finalize before delivery fails',
                'propose escrow',
                'propose_contract',
                buildProposeArgs(runtime),
            );
            ids.push(create.logId);
            const escrowId = parseEscrowId(assertSuccess(create.result, 'Create for finalize-before-delivery'), 'create');

            const accept = await callTool(
                state,
                runtime,
                'finalize before delivery fails',
                'accept escrow',
                'accept_contract',
                { escrowId: escrowId.toString() },
            );
            ids.push(accept.logId);
            assertSuccess(accept.result, 'finalize-before-delivery accept');

            const finalize = await callTool(
                state,
                runtime,
                'finalize before delivery fails',
                'finalize before submit',
                'finalize_payment',
                { escrowId: escrowId.toString() },
            );
            ids.push(finalize.logId);
            assertFailure(finalize.result, 'Finalize before delivery scenario');

            const check = await callTool(
                state,
                runtime,
                'finalize before delivery fails',
                'check status unchanged',
                'check_contract_status',
                { escrowId: escrowId.toString() },
            );
            ids.push(check.logId);
            ensureStatus(assertSuccess(check.result, 'finalize-before-delivery status check'), 'Accepted', 'state check');

            return { evidence: `escrowId=${escrowId.toString()} logs=${ids.map((id) => `#${id}`).join(',')}` };
        },
    );

    await runScenario(
        state,
        'accept after deadline fails',
        'accept_contract rejected after accept deadline',
        async () => {
            const ids: number[] = [];
            const acceptDeadline = nowUnix() + 20;
            const deliveryDeadline = acceptDeadline + 20;
            const create = await callTool(
                state,
                runtime,
                'accept after deadline fails',
                'propose escrow with short accept deadline',
                'propose_contract',
                buildProposeArgs(runtime, {
                    acceptDeadlineUnix: acceptDeadline,
                    deliveryDeadlineUnix: deliveryDeadline,
                }),
            );
            ids.push(create.logId);
            const escrowId = parseEscrowId(assertSuccess(create.result, 'Create for accept-after-deadline'), 'create');

            await waitUntilAfter(acceptDeadline, 1);

            const accept = await callTool(
                state,
                runtime,
                'accept after deadline fails',
                'accept after deadline',
                'accept_contract',
                { escrowId: escrowId.toString() },
            );
            ids.push(accept.logId);
            assertFailure(accept.result, 'Accept after deadline scenario');

            const check = await callTool(
                state,
                runtime,
                'accept after deadline fails',
                'check status unchanged',
                'check_contract_status',
                { escrowId: escrowId.toString() },
            );
            ids.push(check.logId);
            ensureStatus(assertSuccess(check.result, 'accept-after-deadline status check'), 'Created', 'deadline check');

            return { evidence: `escrowId=${escrowId.toString()} logs=${ids.map((id) => `#${id}`).join(',')}` };
        },
    );

    await runScenario(
        state,
        'submit after delivery deadline fails',
        'submit_delivery rejected after delivery deadline',
        async () => {
            const ids: number[] = [];
            const acceptDeadline = nowUnix() + 30;
            const deliveryDeadline = acceptDeadline + 20;
            const create = await callTool(
                state,
                runtime,
                'submit after delivery deadline fails',
                'propose escrow with short delivery deadline',
                'propose_contract',
                buildProposeArgs(runtime, {
                    acceptDeadlineUnix: acceptDeadline,
                    deliveryDeadlineUnix: deliveryDeadline,
                }),
            );
            ids.push(create.logId);
            const escrowId = parseEscrowId(assertSuccess(create.result, 'Create for submit-after-delivery-deadline'), 'create');

            const accept = await callTool(
                state,
                runtime,
                'submit after delivery deadline fails',
                'accept before deadline',
                'accept_contract',
                { escrowId: escrowId.toString() },
            );
            ids.push(accept.logId);
            assertSuccess(accept.result, 'submit-after-delivery-deadline accept');

            await waitUntilAfter(deliveryDeadline, 1);

            const submit = await callTool(
                state,
                runtime,
                'submit after delivery deadline fails',
                'submit after delivery deadline',
                'submit_delivery',
                {
                    escrowId: escrowId.toString(),
                    deliveryHash: '104',
                    deliveryUri: 'ipfs://mcp-validation-submit-after-deadline',
                },
            );
            ids.push(submit.logId);
            assertFailure(submit.result, 'Submit after delivery deadline scenario');

            const check = await callTool(
                state,
                runtime,
                'submit after delivery deadline fails',
                'check status unchanged',
                'check_contract_status',
                { escrowId: escrowId.toString() },
            );
            ids.push(check.logId);
            ensureStatus(
                assertSuccess(check.result, 'submit-after-delivery-deadline status check'),
                'Accepted',
                'deadline check',
            );

            return { evidence: `escrowId=${escrowId.toString()} logs=${ids.map((id) => `#${id}`).join(',')}` };
        },
    );

    await runScenario(
        state,
        'double accept fails',
        'second accept_contract is rejected',
        async () => {
            const ids: number[] = [];
            const create = await callTool(
                state,
                runtime,
                'double accept fails',
                'propose escrow',
                'propose_contract',
                buildProposeArgs(runtime),
            );
            ids.push(create.logId);
            const escrowId = parseEscrowId(assertSuccess(create.result, 'Create for double-accept'), 'create');

            const accept1 = await callTool(
                state,
                runtime,
                'double accept fails',
                'accept first time',
                'accept_contract',
                { escrowId: escrowId.toString() },
            );
            ids.push(accept1.logId);
            assertSuccess(accept1.result, 'double-accept first accept');

            const accept2 = await callTool(
                state,
                runtime,
                'double accept fails',
                'accept second time',
                'accept_contract',
                { escrowId: escrowId.toString() },
            );
            ids.push(accept2.logId);
            assertFailure(accept2.result, 'Double accept scenario');

            const check = await callTool(
                state,
                runtime,
                'double accept fails',
                'check status',
                'check_contract_status',
                { escrowId: escrowId.toString() },
            );
            ids.push(check.logId);
            ensureStatus(assertSuccess(check.result, 'double-accept status check'), 'Accepted', 'double accept');

            return { evidence: `escrowId=${escrowId.toString()} logs=${ids.map((id) => `#${id}`).join(',')}` };
        },
    );

    await runScenario(
        state,
        'double finalize fails',
        'second finalize_payment is rejected',
        async () => {
            const ids: number[] = [];
            const create = await callTool(
                state,
                runtime,
                'double finalize fails',
                'propose escrow',
                'propose_contract',
                buildProposeArgs(runtime),
            );
            ids.push(create.logId);
            const escrowId = parseEscrowId(assertSuccess(create.result, 'Create for double-finalize'), 'create');

            const accept = await callTool(
                state,
                runtime,
                'double finalize fails',
                'accept escrow',
                'accept_contract',
                { escrowId: escrowId.toString() },
            );
            ids.push(accept.logId);
            assertSuccess(accept.result, 'double-finalize accept');

            const submit = await callTool(
                state,
                runtime,
                'double finalize fails',
                'submit delivery',
                'submit_delivery',
                {
                    escrowId: escrowId.toString(),
                    deliveryHash: '105',
                    deliveryUri: 'ipfs://mcp-validation-double-finalize',
                },
            );
            ids.push(submit.logId);
            assertSuccess(submit.result, 'double-finalize submit');

            const finalize1 = await callTool(
                state,
                runtime,
                'double finalize fails',
                'finalize first time',
                'finalize_payment',
                { escrowId: escrowId.toString() },
            );
            ids.push(finalize1.logId);
            assertSuccess(finalize1.result, 'double-finalize first finalize');

            const finalize2 = await callTool(
                state,
                runtime,
                'double finalize fails',
                'finalize second time',
                'finalize_payment',
                { escrowId: escrowId.toString() },
            );
            ids.push(finalize2.logId);
            assertFailure(finalize2.result, 'Double finalize scenario');

            const check = await callTool(
                state,
                runtime,
                'double finalize fails',
                'check status',
                'check_contract_status',
                { escrowId: escrowId.toString() },
            );
            ids.push(check.logId);
            ensureStatus(assertSuccess(check.result, 'double-finalize status check'), 'Completed', 'double finalize');

            return { evidence: `escrowId=${escrowId.toString()} logs=${ids.map((id) => `#${id}`).join(',')}` };
        },
    );

    await runScenario(
        state,
        'invalid escrowId not found fails',
        'accept_contract rejects unknown positive escrowId',
        async () => {
            const invalidEscrowId = '999999999999999';
            const { result, logId } = await callTool(
                state,
                runtime,
                'invalid escrowId not found fails',
                'accept unknown escrow id',
                'accept_contract',
                { escrowId: invalidEscrowId },
            );
            const failure = assertFailure(result, 'Invalid escrowId not found scenario');
            return { evidence: `escrowId=${invalidEscrowId} log#${logId} code=${failure.error.code}` };
        },
    );
}

function renderMatrixMarkdown(report: ValidationReport): string {
    const lines: string[] = [
        '# Escrow Lifecycle Validation Matrix',
        '',
        `Generated At: ${report.generatedAt}`,
        `Network: ${report.network}`,
        `Contract: ${report.contractAddress}`,
        `Requester: ${report.requesterAddress}`,
        `Provider: ${report.providerAddress}`,
        `Default Action Gas (nanoTON): ${report.defaultSendValueNano}`,
        '',
        '| Scenario | Expected | Result | Evidence |',
        '|---|---|---|---|',
    ];

    for (const row of report.rows) {
        lines.push(
            `| ${escapeMarkdownCell(row.scenario)} | ${escapeMarkdownCell(row.expected)} | ${escapeMarkdownCell(
                row.result,
            )} | ${escapeMarkdownCell(row.evidence)} |`,
        );
    }

    lines.push('', '## Evidence File', '', '- `docs/validation-artifacts/latest-mcp-lifecycle.json`');
    return lines.join('\n');
}

async function writeArtifacts(report: ValidationReport): Promise<{ matrixPath: string; reportPath: string }> {
    const repoRoot = path.resolve(process.cwd(), '../..');
    const docsDir = path.join(repoRoot, 'docs');
    const artifactsDir = path.join(docsDir, 'validation-artifacts');
    const matrixPath = path.join(docsDir, 'validation-matrix.md');
    const reportPath = path.join(artifactsDir, 'latest-mcp-lifecycle.json');

    await mkdir(artifactsDir, { recursive: true });
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    await writeFile(matrixPath, `${renderMatrixMarkdown(report)}\n`, 'utf8');

    return { matrixPath, reportPath };
}

async function main() {
    loadEnvironment();

    const state: ValidationState = {
        rows: [],
        logs: [],
        nextLogId: 1,
    };

    let runtime: McpRuntime;
    try {
        runtime = await createRuntime();
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const blockedRows: ValidationRow[] = [
            {
                scenario: 'runtime initialization',
                expected: 'MCP runtime is ready for lifecycle validation',
                result: 'BLOCKED',
                evidence: message,
            },
        ];

        const blockedReport: ValidationReport = {
            generatedAt: new Date().toISOString(),
            network: 'testnet',
            contractAddress: 'unavailable',
            requesterAddress: 'unavailable',
            providerAddress: 'unavailable',
            defaultSendValueNano: 'unavailable',
            rows: blockedRows,
            logs: [],
        };

        const artifacts = await writeArtifacts(blockedReport);
        console.error(`Validation blocked during runtime initialization: ${message}`);
        console.error(`Artifacts written: ${artifacts.matrixPath}, ${artifacts.reportPath}`);
        process.exitCode = 1;
        return;
    }

    const runtimes: RuntimePair = {
        normal: runtime,
        swapped: buildRoleSwappedRuntime(runtime),
    };

    await runPrechainValidationScenarios(state, runtime);
    try {
        const funding = await checkWalletFunding(runtime);
        if (!funding.ok) {
            addBlockedOnChainRows(state, funding.detail);
        } else {
            await runOnChainValidationScenarios(state, runtimes);
        }
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        addBlockedOnChainRows(state, `Unable to verify wallet funding: ${message}`);
    }

    const report: ValidationReport = {
        generatedAt: new Date().toISOString(),
        network: runtime.network,
        contractAddress: runtime.contractAddress,
        requesterAddress: runtime.requesterAddress,
        providerAddress: runtime.providerAddress,
        defaultSendValueNano: runtime.defaultSendValueNano,
        rows: state.rows,
        logs: state.logs,
    };

    const { matrixPath, reportPath } = await writeArtifacts(report);

    for (const row of report.rows) {
        console.log(`${row.result} | ${row.scenario} | ${row.expected} | ${row.evidence}`);
    }
    console.log(`Validation matrix written to ${matrixPath}`);
    console.log(`Validation evidence written to ${reportPath}`);

    if (report.rows.some((row) => row.result !== 'PASS')) {
        process.exitCode = 1;
    }
}

main().catch((error) => {
    const message = error instanceof Error ? error.stack ?? error.message : String(error);
    console.error(`validateLifecycle failed: ${message}`);
    process.exit(1);
});
