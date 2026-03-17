import { mnemonicToPrivateKey } from '../../../node_modules/@ton/crypto';
import {
    Address,
    Cell,
    TupleReader,
    toNano,
    type ContractProvider,
    type Sender,
} from '../../../node_modules/@ton/core';
import { TonClient, WalletContractV4, WalletContractV5R1 } from '../../../node_modules/@ton/ton';
import {
    createAgentEscrowSdk,
    getAgentEscrowAddress,
    getAgentEscrowDeployment,
    type AgentEscrowSdk,
} from '../../../sdk/src';

const DEFAULT_RPC_ENDPOINT = 'https://testnet.toncenter.com/api/v2/jsonRPC';
const DEFAULT_SEND_VALUE_TON = '0.05';
const DEFAULT_WORKCHAIN = 0;
const DEFAULT_WALLET_VERSION = 'v4r2';
const DEFAULT_WALLET_SUBWALLET = 0;

type RuntimeRole = 'requester' | 'provider';
type SupportedWalletVersion = 'v4r2' | 'v5r1';
type WalletContractLike = {
    readonly address: Address;
    readonly init: { code: Cell; data: Cell };
    sender(provider: ContractProvider, secretKey: Buffer): Sender;
    getSeqno(provider: ContractProvider): Promise<number>;
};

export interface McpRuntime {
    readonly network: 'testnet';
    readonly contractAddress: string;
    readonly requesterAddress: string;
    readonly providerAddress: string;
    readonly defaultSendValueNano: string;
    readonly requesterSdk: AgentEscrowSdk;
    readonly providerSdk: AgentEscrowSdk;
    readonly readSdk: AgentEscrowSdk;
}

function readEnv(name: string): string | undefined {
    const value = process.env[name];
    if (!value) {
        return undefined;
    }

    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
}

function readRequiredEnv(name: string): string {
    const value = readEnv(name);
    if (!value) {
        throw new Error(`Missing required env var: ${name}`);
    }
    return value;
}

function parseWalletWorkchain(): number {
    const raw = readEnv('AGENT_ESCROW_WALLET_WORKCHAIN');
    if (!raw) {
        return DEFAULT_WORKCHAIN;
    }

    const parsed = Number(raw);
    if (!Number.isInteger(parsed)) {
        throw new Error(`Invalid AGENT_ESCROW_WALLET_WORKCHAIN: ${raw}`);
    }

    return parsed;
}

function parseWalletVersion(role: RuntimeRole): SupportedWalletVersion {
    const roleSpecific =
        role === 'requester'
            ? readEnv('AGENT_ESCROW_REQUESTER_WALLET_VERSION')
            : readEnv('AGENT_ESCROW_PROVIDER_WALLET_VERSION');
    const raw = roleSpecific ?? readEnv('AGENT_ESCROW_WALLET_VERSION') ?? readEnv('WALLET_VERSION');
    if (!raw) {
        return DEFAULT_WALLET_VERSION;
    }

    const normalized = raw.toLowerCase();
    if (normalized === 'v4' || normalized === 'v4r2') {
        return 'v4r2';
    }
    if (normalized === 'v5' || normalized === 'v5r1') {
        return 'v5r1';
    }

    throw new Error(
        `Invalid wallet version "${raw}". Supported values: v4r2, v5r1.`,
    );
}

function parseWalletSubwallet(role: RuntimeRole): number {
    const roleSpecific =
        role === 'requester'
            ? readEnv('AGENT_ESCROW_REQUESTER_WALLET_SUBWALLET')
            : readEnv('AGENT_ESCROW_PROVIDER_WALLET_SUBWALLET');
    const raw = roleSpecific ?? readEnv('AGENT_ESCROW_WALLET_SUBWALLET');
    if (!raw) {
        return DEFAULT_WALLET_SUBWALLET;
    }

    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 0) {
        throw new Error(
            `Invalid wallet subwallet "${raw}". Expected a non-negative integer.`,
        );
    }

    return parsed;
}

function createWalletContract(args: {
    publicKey: Buffer;
    workchain: number;
    version: SupportedWalletVersion;
    subwalletNumber: number;
}): WalletContractLike {
    if (args.version === 'v5r1') {
        return WalletContractV5R1.create({
            publicKey: args.publicKey,
            walletId: {
                networkGlobalId: -239,
                context: {
                    workchain: args.workchain,
                    walletVersion: 'v5r1',
                    subwalletNumber: args.subwalletNumber,
                },
            },
        });
    }

    return WalletContractV4.create({
        workchain: args.workchain,
        publicKey: args.publicKey,
    });
}

function parseMnemonicWords(value: string, envName: string): string[] {
    const words = value
        .trim()
        .split(/\s+/)
        .filter((word) => word.length > 0);

    if (words.length < 12) {
        throw new Error(`${envName} must contain mnemonic words (expected 12+ words).`);
    }

    return words;
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForWalletSeqnoIncrease(
    getSeqno: () => Promise<number>,
    seqnoBefore: number,
    timeoutMs = 120_000,
): Promise<void> {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
        const current = await getSeqno();
        if (current > seqnoBefore) {
            return;
        }
        await sleep(1_500);
    }

    throw new Error(`Timed out waiting for wallet seqno to increase from ${seqnoBefore}`);
}

async function createWalletSender(client: TonClient, role: RuntimeRole): Promise<{ sender: Sender; address: Address }> {
    const envName = role === 'requester' ? 'AGENT_ESCROW_REQUESTER_MNEMONIC' : 'AGENT_ESCROW_PROVIDER_MNEMONIC';
    const mnemonicWords = parseMnemonicWords(readRequiredEnv(envName), envName);
    const keyPair = await mnemonicToPrivateKey(mnemonicWords);
    const workchain = parseWalletWorkchain();
    const walletVersion = parseWalletVersion(role);
    const subwalletNumber = parseWalletSubwallet(role);

    const wallet = createWalletContract({
        publicKey: keyPair.publicKey,
        workchain,
        version: walletVersion,
        subwalletNumber,
    });

    const walletProviderNoInit = client.provider(wallet.address, null);
    const walletProviderWithInit = client.provider(wallet.address, wallet.init);
    const walletState = await client.getContractState(wallet.address);
    const senderNoInit = wallet.sender(walletProviderNoInit, keyPair.secretKey);
    const senderWithInit = wallet.sender(walletProviderWithInit, keyPair.secretKey);
    let needsInit = walletState.state !== 'active';
    let sendQueue: Promise<void> = Promise.resolve();

    const sender: Sender = {
        address: wallet.address,
        send: async (args) => {
            const run = async () => {
                const seqnoBefore = needsInit ? 0 : await wallet.getSeqno(walletProviderNoInit);

                try {
                    await (needsInit ? senderWithInit : senderNoInit).send(args);
                    if (needsInit) {
                        needsInit = false;
                    }
                    await waitForWalletSeqnoIncrease(() => wallet.getSeqno(walletProviderNoInit), seqnoBefore);
                    return;
                } catch (error) {
                    const anyError = error as {
                        response?: { data?: { error?: string } };
                        message?: string;
                    };
                    const backendError = anyError.response?.data?.error ?? '';
                    const fallbackMessage = anyError.message ?? '';
                    const combined = `${backendError} ${fallbackMessage}`;
                    const shouldRetryWithInit =
                        !needsInit &&
                        (combined.includes('cannot apply external message to current state') ||
                            combined.includes('Failed to unpack account state'));

                    if (shouldRetryWithInit) {
                        needsInit = true;
                        await senderWithInit.send(args);
                        needsInit = false;
                        await waitForWalletSeqnoIncrease(() => wallet.getSeqno(walletProviderNoInit), seqnoBefore);
                        return;
                    }

                    if (combined.includes('Duplicate msg_seqno')) {
                        await waitForWalletSeqnoIncrease(() => wallet.getSeqno(walletProviderNoInit), seqnoBefore);
                        const retrySeqnoBefore = await wallet.getSeqno(walletProviderNoInit);
                        await (needsInit ? senderWithInit : senderNoInit).send(args);
                        if (needsInit) {
                            needsInit = false;
                        }
                        await waitForWalletSeqnoIncrease(() => wallet.getSeqno(walletProviderNoInit), retrySeqnoBefore);
                        return;
                    }

                    throw error;
                }
            };

            const queued = sendQueue.then(run, run);
            sendQueue = queued.then(
                () => undefined,
                () => undefined,
            );
            await queued;
        },
    };

    return {
        sender,
        address: wallet.address,
    };
}

function createTonClientFromEnv(): TonClient {
    const endpoint = readEnv('AGENT_ESCROW_RPC_ENDPOINT') ?? DEFAULT_RPC_ENDPOINT;
    const apiKey = readEnv('AGENT_ESCROW_RPC_API_KEY');
    return new TonClient({ endpoint, apiKey });
}

type StackTupleItem =
    | { type: 'int'; value: bigint }
    | { type: 'null' }
    | { type: 'cell' | 'slice' | 'builder'; cell: Cell }
    | { type: 'tuple'; items: StackTupleItem[] };

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}

function isStackTupleItem(value: unknown): value is StackTupleItem {
    if (!isPlainObject(value)) {
        return false;
    }

    const type = value.type;
    if (type === 'int') {
        return typeof value.value === 'bigint';
    }
    if (type === 'null') {
        return true;
    }
    if (type === 'cell' || type === 'slice' || type === 'builder') {
        return value.cell instanceof Cell;
    }
    if (type === 'tuple') {
        return Array.isArray(value.items);
    }

    return false;
}

function normalizeStackTupleItem(value: unknown): StackTupleItem {
    if (isStackTupleItem(value)) {
        if (value.type === 'tuple') {
            return {
                type: 'tuple',
                items: value.items.map((item) => normalizeStackTupleItem(item)),
            };
        }
        return value;
    }

    if (typeof value === 'bigint') {
        return { type: 'int', value };
    }

    if (value === null) {
        return { type: 'null' };
    }

    if (value instanceof Cell) {
        return { type: 'cell', cell: value };
    }

    if (Array.isArray(value)) {
        return {
            type: 'tuple',
            items: value.map((item) => normalizeStackTupleItem(item)),
        };
    }

    throw new Error(`Unsupported getter stack item shape: ${String(value)}`);
}

function normalizeGetterStack(stack: TupleReader): TupleReader {
    const stackAny = stack as unknown as { items?: unknown[] };
    if (!Array.isArray(stackAny.items)) {
        return stack;
    }

    const normalized = stackAny.items.map((item) => normalizeStackTupleItem(item));
    return new TupleReader(normalized);
}

function createSdkCompatibleContractProvider(client: TonClient, contractAddress: Address): ContractProvider {
    const provider = client.provider(contractAddress);

    return {
        getState: async () => await provider.getState(),
        get: async (name, args) => {
            const result = await provider.get(name, args);
            return {
                ...result,
                stack: normalizeGetterStack(result.stack),
            };
        },
        external: async (message) => {
            await provider.external(message);
        },
        internal: async (via, args) => await provider.internal(via, args),
        open: (contract) => provider.open(contract),
        getTransactions: async (address, lt, hash, limit) =>
            await provider.getTransactions(Address.parse(address.toString()), lt, hash, limit),
    };
}

function resolveDefaultSendValue(): { sourceTon: string; nano: bigint } {
    const sourceTon = readEnv('AGENT_ESCROW_ACTION_GAS_TON') ?? DEFAULT_SEND_VALUE_TON;
    const nano = toNano(sourceTon);
    if (nano <= 0n) {
        throw new Error('AGENT_ESCROW_ACTION_GAS_TON must be greater than 0');
    }
    return { sourceTon, nano };
}

export async function createRuntime(): Promise<McpRuntime> {
    const deployment = getAgentEscrowDeployment();
    if (deployment.network !== 'testnet') {
        throw new Error(
            `MCP server MVP is testnet-only. Resolved AGENT_ESCROW_NETWORK="${deployment.network}".`,
        );
    }

    const tonClient = createTonClientFromEnv();
    const contractAddress = getAgentEscrowAddress('testnet');
    const contractProvider = createSdkCompatibleContractProvider(
        tonClient,
        Address.parse(contractAddress.toString()),
    );

    const defaultSendValue = resolveDefaultSendValue();

    const readSdk = createAgentEscrowSdk({
        network: 'testnet',
        contractProvider,
        address: contractAddress.toString(),
        defaultSendValue: defaultSendValue.nano,
    });

    const requester = await createWalletSender(tonClient, 'requester');
    const provider = await createWalletSender(tonClient, 'provider');

    if (requester.address.equals(provider.address)) {
        throw new Error('Requester and provider mnemonics resolve to the same wallet address. Use distinct actors.');
    }

    return {
        network: 'testnet',
        contractAddress: readSdk.address,
        requesterAddress: requester.address.toString(),
        providerAddress: provider.address.toString(),
        defaultSendValueNano: defaultSendValue.nano.toString(),
        requesterSdk: readSdk.withSender(requester.sender),
        providerSdk: readSdk.withSender(provider.sender),
        readSdk,
    };
}
