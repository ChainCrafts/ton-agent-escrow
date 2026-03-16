import { NetworkProvider } from '@ton/blueprint';
import { Address, TupleBuilder, type TupleItem } from '@ton/core';
import {
    formatEscrowForPrint,
    getEscrowCompat,
    openAgentEscrow,
    parseEscrowId,
    printScriptHeader,
    statusLabel,
} from './_agentEscrowSmoke';

const USAGE = 'Usage:\n  npx blueprint run getEscrow --testnet --tonconnect --tonviewer -- <escrowId>';

type EscrowTupleFieldType = 'int' | 'cell-like';
type CellLikeTupleItem = Extract<TupleItem, { type: 'cell' | 'slice' | 'builder' }>;

const EXPECTED_ESCROW_TUPLE_LAYOUT: Array<{ field: string; type: EscrowTupleFieldType }> = [
    { field: 'escrowId', type: 'int' },
    { field: 'requester', type: 'cell-like' },
    { field: 'provider', type: 'cell-like' },
    { field: 'amount', type: 'int' },
    { field: 'status', type: 'int' },
    { field: 'createdAt', type: 'int' },
    { field: 'deliveredAt', type: 'int' },
    { field: 'acceptDeadline', type: 'int' },
    { field: 'deliveryDeadline', type: 'int' },
    { field: 'approvalTimeout', type: 'int' },
    { field: 'deliveryHash', type: 'int' },
    { field: 'deliveryUri', type: 'cell-like' },
    { field: 'taskType', type: 'cell-like' },
    { field: 'metadataHash', type: 'cell-like' },
];

function isCellLike(item: TupleItem): item is CellLikeTupleItem {
    return item.type === 'cell' || item.type === 'slice' || item.type === 'builder';
}

function describeTupleItem(item: TupleItem): string {
    if (item.type === 'tuple') return `tuple(len=${item.items.length})`;
    if (item.type === 'int') return `int(${item.value.toString()})`;
    return item.type;
}

function matchesExpectedType(item: TupleItem, expected: EscrowTupleFieldType): boolean {
    if (expected === 'int') return item.type === 'int';
    return isCellLike(item);
}

function collectTupleLayoutIssues(tupleItems: TupleItem[]): string[] {
    const issues: string[] = [];
    for (let i = 0; i < EXPECTED_ESCROW_TUPLE_LAYOUT.length; i++) {
        const expected = EXPECTED_ESCROW_TUPLE_LAYOUT[i];
        const actual = tupleItems[i];
        if (!actual) {
            issues.push(
                `Missing field at index ${i}: expected ${expected.field} (${expected.type}), tuple length=${tupleItems.length}`,
            );
            break;
        }
        if (!matchesExpectedType(actual, expected.type)) {
            issues.push(
                `Field mismatch at index ${i}: expected ${expected.field} (${expected.type}), got ${describeTupleItem(actual)}`,
            );
            break;
        }
    }

    if (tupleItems.length > EXPECTED_ESCROW_TUPLE_LAYOUT.length) {
        issues.push(
            `Tuple has ${tupleItems.length - EXPECTED_ESCROW_TUPLE_LAYOUT.length} extra field(s) beyond expected layout`,
        );
    }

    if (issues.length === 0) {
        issues.push('Tuple item types match expected generated layout.');
    }

    if (tupleItems.length === 13 && isCellLike(tupleItems[0]) && isCellLike(tupleItems[1])) {
        issues.push(
            'Potential legacy layout detected: tuple appears to start with requester/provider and may omit escrowId.',
        );
    }

    return issues;
}

function maybeParseAddress(item: TupleItem, network: string): string | null {
    if (!isCellLike(item)) return null;
    try {
        const cell = item.cell;
        if (!cell) return null;
        const parsed = cell.beginParse().loadAddress();
        if (!parsed) return null;
        return parsed.toString({ testOnly: network === 'testnet' || network === 'tetra' });
    } catch {
        return null;
    }
}

async function diagnoseGetEscrowDecoding(
    provider: NetworkProvider,
    contractAddress: Address,
    escrowId: bigint,
): Promise<string[]> {
    const diagnostics: string[] = [];
    const builder = new TupleBuilder();
    builder.writeNumber(escrowId);

    const lowLevel = await provider.provider(contractAddress).get('getEscrow', builder.build());
    const stackItems: TupleItem[] = [];
    while (lowLevel.stack.remaining > 0) {
        stackItems.push(lowLevel.stack.pop());
    }

    diagnostics.push(`Low-level stack item count: ${stackItems.length}`);
    for (let i = 0; i < stackItems.length; i++) {
        diagnostics.push(`stack[${i}] = ${describeTupleItem(stackItems[i])}`);
    }

    const top = stackItems[0];
    if (!top) {
        diagnostics.push('Stack is empty; getter returned no values.');
        return diagnostics;
    }
    if (top.type === 'null') {
        diagnostics.push('Top-level value is null; escrow not found.');
        return diagnostics;
    }
    if (top.type !== 'tuple') {
        diagnostics.push(`Top-level value type is ${top.type}; expected tuple|null.`);
        return diagnostics;
    }

    diagnostics.push(`Top-level tuple length: ${top.items.length}`);
    const issues = collectTupleLayoutIssues(top.items);
    for (const issue of issues) {
        diagnostics.push(issue);
    }

    const requesterCandidate = top.items[1] ? maybeParseAddress(top.items[1], provider.network()) : null;
    const providerCandidate = top.items[2] ? maybeParseAddress(top.items[2], provider.network()) : null;
    if (requesterCandidate) diagnostics.push(`requester candidate (index 1): ${requesterCandidate}`);
    if (providerCandidate) diagnostics.push(`provider candidate (index 2): ${providerCandidate}`);

    return diagnostics;
}

export async function run(provider: NetworkProvider, args?: string[]) {
    const ui = provider.ui();
    const { address } = openAgentEscrow(provider);
    const network = provider.network();
    printScriptHeader(provider, 'GetEscrow', address, ui);

    const escrowIdInput = args?.[0];
    if (!escrowIdInput) {
        throw new Error(`Missing escrowId.\n${USAGE}`);
    }
    const escrowId = parseEscrowId(escrowIdInput);
    ui.write(`escrowId: ${escrowId.toString()}`);

    let escrow;
    try {
        escrow = await getEscrowCompat(provider, address, escrowId);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        ui.write(`getEscrow decode failed: ${message}`);
        ui.write('Attempting low-level tuple diagnostics...');
        try {
            const diagnostics = await diagnoseGetEscrowDecoding(provider, address, escrowId);
            for (const line of diagnostics) {
                ui.write(line);
            }
        } catch (diagnosticError) {
            const diagnosticMessage =
                diagnosticError instanceof Error ? diagnosticError.message : String(diagnosticError);
            ui.write(`Low-level diagnostics also failed: ${diagnosticMessage}`);
        }
        throw error;
    }

    if (!escrow) {
        ui.write(`No escrow found for escrowId=${escrowId.toString()}.`);
        return;
    }

    const formatted = formatEscrowForPrint(escrow, network);
    ui.write(`Escrow status: ${statusLabel(escrow.status)} (${escrow.status.toString()})`);
    ui.write('Escrow record:');
    ui.write(JSON.stringify(formatted, null, 2));
}
