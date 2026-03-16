import { NetworkProvider } from '@ton/blueprint';
import { Address, TupleBuilder, fromNano, toNano, type Transaction } from '@ton/core';
import { createHash } from 'crypto';
import {
    AgentEscrow,
    STATUS_ACCEPTED,
    STATUS_COMPLETED,
    STATUS_CREATED,
    STATUS_DELIVERED,
    STATUS_REFUNDED,
    type Escrow,
} from '../build/AgentEscrow/AgentEscrow_AgentEscrow';
import { getAgentEscrowAddress } from '../sdk/src/deployment';
import type { AgentEscrowNetwork } from '../sdk/src/config/contracts';

const UINT256_MAX = (1n << 256n) - 1n;
const TRANSACTION_VERIFY_LIMIT = 20;

export type ContractTxCursor = { lt: bigint; hash: Buffer } | null;
export type EscrowRole = 'requester' | 'provider';

export function readEnv(name: string): string | undefined {
    const value = process.env[name];
    if (!value) return undefined;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
}

export function isTestnetNetwork(network: string): boolean {
    return network === 'testnet' || network === 'tetra';
}

export function formatAddressForNetwork(address: Address, network: string): string {
    return address.toString({ testOnly: isTestnetNetwork(network) });
}

export function getExplorerLink(address: string, network: string, explorer: string): string {
    const networkPrefix = isTestnetNetwork(network) ? `${network}.` : '';

    switch (explorer) {
        case 'tonscan':
            return `https://${networkPrefix}tonscan.org/address/${address}`;
        case 'toncx':
            return `https://${networkPrefix}ton.cx/address/${address}`;
        case 'dton':
            return `https://${networkPrefix}dton.io/a/${address}`;
        case 'tonviewer':
        default:
            return `https://${networkPrefix}tonviewer.com/${address}`;
    }
}

export function parseAddressOrThrow(value: string, fieldName: string): Address {
    try {
        return Address.parse(value);
    } catch {
        throw new Error(`Invalid ${fieldName}: ${value}`);
    }
}

function toDeploymentNetwork(network: string): AgentEscrowNetwork {
    return network === 'mainnet' ? 'mainnet' : 'testnet';
}

export function resolveAgentEscrowAddress(network = 'testnet'): Address {
    return getAgentEscrowAddress(toDeploymentNetwork(network));
}

export function openAgentEscrow(provider: NetworkProvider) {
    const address = resolveAgentEscrowAddress(provider.network());
    return {
        address,
        contract: provider.open(AgentEscrow.fromAddress(address)),
    };
}

export function parsePositiveBigInt(input: string, fieldName: string): bigint {
    if (!/^\d+$/.test(input)) {
        throw new Error(`${fieldName} must be a positive integer, got: ${input}`);
    }
    const value = BigInt(input);
    if (value <= 0n) {
        throw new Error(`${fieldName} must be > 0`);
    }
    return value;
}

export function parseEscrowId(input: string): bigint {
    return parsePositiveBigInt(input, 'escrowId');
}

export function parseDeliveryHashInput(input: string): bigint {
    if (/^0x[0-9a-fA-F]+$/.test(input) || /^\d+$/.test(input)) {
        const numeric = BigInt(input);
        if (numeric <= 0n) {
            throw new Error('deliveryHash must be > 0');
        }
        if (numeric > UINT256_MAX) {
            throw new Error('deliveryHash exceeds uint256');
        }
        return numeric;
    }

    const digestHex = createHash('sha256').update(input).digest('hex');
    const numeric = BigInt(`0x${digestHex}`);
    if (numeric <= 0n || numeric > UINT256_MAX) {
        throw new Error('deliveryHash text conversion failed');
    }
    return numeric;
}

export function statusLabel(status: bigint): string {
    if (status === STATUS_CREATED) return 'Created';
    if (status === STATUS_ACCEPTED) return 'Accepted';
    if (status === STATUS_DELIVERED) return 'Delivered';
    if (status === STATUS_COMPLETED) return 'Completed';
    if (status === STATUS_REFUNDED) return 'Refunded';
    return `Unknown(${status.toString()})`;
}

function asBigInt(value: unknown): bigint | null {
    if (typeof value === 'bigint') return value;
    if (typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value)) {
        return BigInt(value);
    }
    if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) {
        return BigInt(value.trim());
    }
    return null;
}

function asAddress(value: unknown): Address | null {
    return value instanceof Address ? value : null;
}

function toBigIntStringOrNA(value: unknown): string {
    const n = asBigInt(value);
    return n === null ? 'N/A' : n.toString();
}

function toAddressStringOrNA(value: unknown, network: string): string {
    const address = asAddress(value);
    return address ? formatAddressForNetwork(address, network) : 'N/A';
}

function toStringOrNA(value: unknown): string {
    return typeof value === 'string' ? value : 'N/A';
}

function toIsoOrNA(unixTs: unknown): string {
    const ts = asBigInt(unixTs);
    if (ts === null) return 'N/A';
    const n = Number(ts);
    if (!Number.isFinite(n) || n <= 0) return 'N/A';
    return new Date(n * 1000).toISOString();
}

export function formatEscrowForPrint(escrow: Partial<Escrow> | Escrow | null | undefined, network: string) {
    const amount = asBigInt(escrow?.amount);
    const status = asBigInt(escrow?.status);
    const deliveryHash = asBigInt(escrow?.deliveryHash);

    return {
        escrowId: toBigIntStringOrNA(escrow?.escrowId),
        requester: toAddressStringOrNA(escrow?.requester, network),
        provider: toAddressStringOrNA(escrow?.provider, network),
        amountNano: amount === null ? 'N/A' : amount.toString(),
        amountTon: amount === null ? 'N/A' : fromNano(amount),
        statusCode: status === null ? 'N/A' : status.toString(),
        status: status === null ? 'Unknown(N/A)' : statusLabel(status),
        createdAt: toBigIntStringOrNA(escrow?.createdAt),
        createdAtIso: toIsoOrNA(escrow?.createdAt),
        deliveredAt: toBigIntStringOrNA(escrow?.deliveredAt),
        deliveredAtIso: toIsoOrNA(escrow?.deliveredAt),
        acceptDeadline: toBigIntStringOrNA(escrow?.acceptDeadline),
        acceptDeadlineIso: toIsoOrNA(escrow?.acceptDeadline),
        deliveryDeadline: toBigIntStringOrNA(escrow?.deliveryDeadline),
        deliveryDeadlineIso: toIsoOrNA(escrow?.deliveryDeadline),
        approvalTimeoutSeconds: toBigIntStringOrNA(escrow?.approvalTimeout),
        deliveryHashDec: deliveryHash === null ? 'N/A' : deliveryHash.toString(),
        deliveryHashHex: deliveryHash === null ? 'N/A' : `0x${deliveryHash.toString(16)}`,
        deliveryUri: toStringOrNA(escrow?.deliveryUri),
        taskType: toStringOrNA(escrow?.taskType),
        metadataHash: toStringOrNA(escrow?.metadataHash),
    };
}

type TupleIntLike = { type?: unknown; value?: unknown };
type TupleCellLike = { type?: unknown; cell?: unknown };
type TupleLikeTop = { type?: unknown; items?: unknown[] };

function isCellRuntime(
    value: unknown,
): value is { beginParse: () => { loadAddress: () => Address | null; loadStringTail: () => string } } {
    return (
        typeof value === 'object' &&
        value !== null &&
        typeof (value as { beginParse?: unknown }).beginParse === 'function'
    );
}

function readBigIntFromTupleValue(value: unknown, fieldName: string): bigint {
    const direct = asBigInt(value);
    if (direct !== null) return direct;

    if (typeof value === 'object' && value !== null) {
        const tupleValue = value as TupleIntLike;
        if (tupleValue.type === 'int') {
            const nested = asBigInt(tupleValue.value);
            if (nested !== null) return nested;
        }
    }

    throw new Error(`Unsupported getEscrow tuple field ${fieldName}: expected int-like value`);
}

function readCellFromTupleValue(value: unknown, fieldName: string) {
    if (isCellRuntime(value)) return value;

    if (typeof value === 'object' && value !== null) {
        const tupleValue = value as TupleCellLike;
        if (
            (tupleValue.type === 'cell' || tupleValue.type === 'slice' || tupleValue.type === 'builder') &&
            isCellRuntime(tupleValue.cell)
        ) {
            return tupleValue.cell;
        }
    }

    throw new Error(`Unsupported getEscrow tuple field ${fieldName}: expected cell-like value`);
}

function readAddressFromTupleValue(value: unknown, fieldName: string): Address {
    const address = readCellFromTupleValue(value, fieldName).beginParse().loadAddress();
    if (!address) {
        throw new Error(`Invalid getEscrow tuple field ${fieldName}: expected address`);
    }
    return address;
}

function readStringFromTupleValue(value: unknown, fieldName: string): string {
    return readCellFromTupleValue(value, fieldName).beginParse().loadStringTail();
}

function decodeEscrowTupleItems(tupleItems: unknown[], fallbackEscrowId: bigint): Escrow {
    if (tupleItems.length === 14) {
        return {
            $$type: 'Escrow',
            escrowId: readBigIntFromTupleValue(tupleItems[0], 'escrowId'),
            requester: readAddressFromTupleValue(tupleItems[1], 'requester'),
            provider: readAddressFromTupleValue(tupleItems[2], 'provider'),
            amount: readBigIntFromTupleValue(tupleItems[3], 'amount'),
            status: readBigIntFromTupleValue(tupleItems[4], 'status'),
            createdAt: readBigIntFromTupleValue(tupleItems[5], 'createdAt'),
            deliveredAt: readBigIntFromTupleValue(tupleItems[6], 'deliveredAt'),
            acceptDeadline: readBigIntFromTupleValue(tupleItems[7], 'acceptDeadline'),
            deliveryDeadline: readBigIntFromTupleValue(tupleItems[8], 'deliveryDeadline'),
            approvalTimeout: readBigIntFromTupleValue(tupleItems[9], 'approvalTimeout'),
            deliveryHash: readBigIntFromTupleValue(tupleItems[10], 'deliveryHash'),
            deliveryUri: readStringFromTupleValue(tupleItems[11], 'deliveryUri'),
            taskType: readStringFromTupleValue(tupleItems[12], 'taskType'),
            metadataHash: readStringFromTupleValue(tupleItems[13], 'metadataHash'),
        };
    }

    // Legacy layout observed in earlier deployments: escrowId omitted from returned tuple.
    if (tupleItems.length === 13) {
        return {
            $$type: 'Escrow',
            escrowId: fallbackEscrowId,
            requester: readAddressFromTupleValue(tupleItems[0], 'requester'),
            provider: readAddressFromTupleValue(tupleItems[1], 'provider'),
            amount: readBigIntFromTupleValue(tupleItems[2], 'amount'),
            status: readBigIntFromTupleValue(tupleItems[3], 'status'),
            createdAt: readBigIntFromTupleValue(tupleItems[4], 'createdAt'),
            deliveredAt: readBigIntFromTupleValue(tupleItems[5], 'deliveredAt'),
            acceptDeadline: readBigIntFromTupleValue(tupleItems[6], 'acceptDeadline'),
            deliveryDeadline: readBigIntFromTupleValue(tupleItems[7], 'deliveryDeadline'),
            approvalTimeout: readBigIntFromTupleValue(tupleItems[8], 'approvalTimeout'),
            deliveryHash: readBigIntFromTupleValue(tupleItems[9], 'deliveryHash'),
            deliveryUri: readStringFromTupleValue(tupleItems[10], 'deliveryUri'),
            taskType: readStringFromTupleValue(tupleItems[11], 'taskType'),
            metadataHash: readStringFromTupleValue(tupleItems[12], 'metadataHash'),
        };
    }

    throw new Error(`Unsupported getEscrow tuple length ${tupleItems.length}; expected 14 (current) or 13 (legacy).`);
}

export async function getEscrowCompat(
    provider: NetworkProvider,
    contractAddress: Address,
    escrowId: bigint,
): Promise<Escrow | null> {
    const builder = new TupleBuilder();
    builder.writeNumber(escrowId);

    const lowLevel = await provider.provider(contractAddress).get('getEscrow', builder.build());
    if (lowLevel.stack.remaining === 0) {
        throw new Error('getEscrow getter returned an empty stack');
    }

    const top = lowLevel.stack.pop() as TupleLikeTop;
    if (top.type === 'null') {
        return null;
    }
    if (top.type !== 'tuple' || !Array.isArray(top.items)) {
        throw new Error(`Unexpected getEscrow stack top type: ${String(top.type)}`);
    }

    return decodeEscrowTupleItems(top.items, escrowId);
}

export async function getContractTxCursor(
    provider: NetworkProvider,
    contractAddress: Address,
): Promise<ContractTxCursor> {
    const state = await provider.provider(contractAddress).getState();
    return state.last;
}

function isCursorEqual(a: ContractTxCursor, b: ContractTxCursor): boolean {
    if (a === null || b === null) return a === b;
    return a.lt === b.lt && a.hash.equals(b.hash);
}

function isTransactionNewerThanCursor(transaction: Transaction, cursor: ContractTxCursor): boolean {
    if (cursor === null) return true;
    if (transaction.lt > cursor.lt) return true;
    if (transaction.lt < cursor.lt) return false;
    return !transaction.hash().equals(cursor.hash);
}

function isTransactionFromSender(transaction: Transaction, sender: Address | undefined): boolean {
    if (!sender || !transaction.inMessage || transaction.inMessage.info.type !== 'internal') {
        return false;
    }
    return transaction.inMessage.info.src.equals(sender);
}

function pickLatestTransaction(
    transactions: Transaction[],
    beforeTx: ContractTxCursor,
    sender: Address | undefined,
): Transaction | null {
    const byDescLt = [...transactions].sort((a, b) => {
        if (a.lt === b.lt) return 0;
        return a.lt > b.lt ? -1 : 1;
    });
    const fresh = byDescLt.filter((tx) => isTransactionNewerThanCursor(tx, beforeTx));
    if (fresh.length === 0) return null;

    const senderMatched = fresh.find((tx) => isTransactionFromSender(tx, sender));
    return senderMatched ?? fresh[0];
}

export async function verifyTransactionSuccess(
    provider: NetworkProvider,
    contractAddress: Address,
    beforeTx: ContractTxCursor,
    actionName: string,
    ui = provider.ui(),
): Promise<void> {
    const contractProvider = provider.provider(contractAddress);
    const latestState = await contractProvider.getState();
    const latestCursor = latestState.last;

    if (!latestCursor) {
        throw new Error(`${actionName} verification failed: contract has no transactions`);
    }
    if (beforeTx && isCursorEqual(beforeTx, latestCursor)) {
        throw new Error(`${actionName} verification failed: no new contract transaction was detected`);
    }

    const transactions = await contractProvider.getTransactions(
        contractAddress,
        latestCursor.lt,
        latestCursor.hash,
        TRANSACTION_VERIFY_LIMIT,
    );

    const sender = provider.sender().address;
    const transaction = pickLatestTransaction(transactions, beforeTx, sender);
    if (!transaction) {
        throw new Error(`${actionName} verification failed: unable to locate a new transaction to inspect`);
    }

    const description = transaction.description;
    if (!('computePhase' in description)) {
        throw new Error(`${actionName} verification failed: transaction has no compute phase`);
    }
    if (description.computePhase.type !== 'vm') {
        throw new Error(
            `${actionName} verification failed: compute phase skipped (${description.computePhase.reason})`,
        );
    }
    if (!description.computePhase.success || description.computePhase.exitCode !== 0) {
        const exitArgSuffix =
            description.computePhase.exitArg === null || description.computePhase.exitArg === undefined
                ? ''
                : `, exitArg=${description.computePhase.exitArg.toString()}`;
        throw new Error(
            `${actionName} verification failed: computePhase.success=${description.computePhase.success}, exitCode=${description.computePhase.exitCode}${exitArgSuffix}`,
        );
    }
    if ('aborted' in description && description.aborted) {
        throw new Error(`${actionName} verification failed: transaction aborted before commit`);
    }
    if ('actionPhase' in description && description.actionPhase) {
        const action = description.actionPhase;
        if (!action.success || !action.valid || action.noFunds || action.resultCode !== 0) {
            const resultArgSuffix =
                action.resultArg === null || action.resultArg === undefined
                    ? ''
                    : `, resultArg=${action.resultArg.toString()}`;
            throw new Error(
                `${actionName} verification failed: actionPhase.success=${action.success}, valid=${action.valid}, noFunds=${action.noFunds}, resultCode=${action.resultCode}${resultArgSuffix}`,
            );
        }
    } else {
        ui.write(`Warning: ${actionName} transaction has no action phase; compute phase succeeded.`);
    }

    ui.write(
        `Verified ${actionName} transaction: lt=${transaction.lt.toString()}, hash=${transaction.hash().toString('hex')}`,
    );
}

export function verifySenderRole(
    sender: Address | undefined,
    escrow: Pick<Escrow, 'escrowId' | 'requester' | 'provider'>,
    expectedRole: EscrowRole,
    network: string,
): void {
    if (!sender) {
        throw new Error('Connected wallet has no resolved sender address. Reconnect and retry.');
    }

    const expectedAddress = expectedRole === 'provider' ? escrow.provider : escrow.requester;
    if (!sender.equals(expectedAddress)) {
        throw new Error(
            `Sender role mismatch for escrowId=${escrow.escrowId.toString()}: expected ${expectedRole} ${formatAddressForNetwork(expectedAddress, network)}, got ${formatAddressForNetwork(sender, network)}`,
        );
    }
}

export function printScriptHeader(
    provider: NetworkProvider,
    action: string,
    contractAddress: Address,
    ui = provider.ui(),
) {
    const network = provider.network();
    const explorer = provider.explorer();
    const displayAddress = formatAddressForNetwork(contractAddress, network);
    const explorerLink = getExplorerLink(displayAddress, network, explorer);

    ui.write(`Network: ${network}`);
    ui.write(`Explorer: ${explorer}`);
    ui.write(`Contract: ${displayAddress}`);
    ui.write(`Contract URL: ${explorerLink}`);
    ui.write(`Action: ${action}`);
}

export function resolveGasValue(overrideTon?: string, fallbackTon = '0.05'): bigint {
    const gasTon = overrideTon ?? readEnv('AGENT_ESCROW_GAS_TON') ?? fallbackTon;
    return toNano(gasTon);
}
