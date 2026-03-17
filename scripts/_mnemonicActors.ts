import { mnemonicToPrivateKey } from '@ton/crypto';
import { Address, Cell, ContractProvider, Sender } from '@ton/core';
import { TonClient, WalletContractV4, WalletContractV5R1 } from '@ton/ton';

type SupportedWalletVersion = 'v4r2' | 'v5r1';
type WalletContractLike = {
    readonly address: Address;
    readonly init: { code: Cell; data: Cell };
    sender(provider: ContractProvider, secretKey: Buffer): Sender;
    getSeqno(provider: ContractProvider): Promise<number>;
};

export type ActorName = 'owner' | 'requester' | 'provider';

export type MnemonicActor = {
    name: ActorName;
    mnemonicEnvName: string;
    address: Address;
    walletContract: WalletContractLike;
    walletProviderNoInit: ContractProvider;
    walletProviderWithInit: ContractProvider;
    senderNoInit: Sender;
    senderWithInit: Sender;
    needsInit: boolean;
    getSeqno: () => Promise<number>;
};

const DEFAULT_RPC_ENDPOINT = 'https://testnet.toncenter.com/api/v2/jsonRPC';
const DEFAULT_WALLET_WORKCHAIN = 0;
const DEFAULT_WALLET_VERSION = 'v4r2';
const DEFAULT_WALLET_SUBWALLET = 0;
const DEFAULT_RETRY_ATTEMPTS = 8;
const DEFAULT_RETRY_BASE_MS = 1_500;
const DEFAULT_RETRY_MAX_MS = 12_000;

function readEnv(name: string): string | undefined {
    const value = process.env[name];
    if (!value) return undefined;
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

function parseWalletWorkchain(): number {
    const raw = readEnv('AGENT_ESCROW_WALLET_WORKCHAIN');
    if (!raw) return DEFAULT_WALLET_WORKCHAIN;
    const value = Number(raw);
    if (!Number.isInteger(value)) {
        throw new Error(`Invalid AGENT_ESCROW_WALLET_WORKCHAIN: ${raw}`);
    }
    return value;
}

function parseWalletVersion(actorName: ActorName): SupportedWalletVersion {
    const roleSpecificEnv = `AGENT_ESCROW_${actorName.toUpperCase()}_WALLET_VERSION`;
    const raw = readEnv(roleSpecificEnv) ?? readEnv('AGENT_ESCROW_WALLET_VERSION') ?? readEnv('WALLET_VERSION');
    if (!raw) return DEFAULT_WALLET_VERSION;

    const normalized = raw.toLowerCase();
    if (normalized === 'v4' || normalized === 'v4r2') return 'v4r2';
    if (normalized === 'v5' || normalized === 'v5r1') return 'v5r1';

    throw new Error(`Invalid wallet version "${raw}". Supported values: v4r2, v5r1.`);
}

function parseWalletSubwallet(actorName: ActorName): number {
    const roleSpecificEnv = `AGENT_ESCROW_${actorName.toUpperCase()}_WALLET_SUBWALLET`;
    const raw = readEnv(roleSpecificEnv) ?? readEnv('AGENT_ESCROW_WALLET_SUBWALLET');
    if (!raw) return DEFAULT_WALLET_SUBWALLET;

    const value = Number(raw);
    if (!Number.isInteger(value) || value < 0) {
        throw new Error(`Invalid wallet subwallet "${raw}". Expected a non-negative integer.`);
    }

    return value;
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

function parsePositiveIntEnv(name: string, fallback: number): number {
    const raw = readEnv(name);
    if (!raw) return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value <= 0) {
        throw new Error(`Invalid ${name}: ${raw}`);
    }
    return value;
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRateLimitError(error: unknown): boolean {
    const anyErr = error as {
        response?: { status?: number; data?: { code?: number } };
        status?: number;
        code?: number | string;
        message?: string;
    };

    if (anyErr?.response?.status === 429) return true;
    if (anyErr?.response?.data?.code === 429) return true;
    if (anyErr?.status === 429) return true;
    if (anyErr?.code === 429) return true;
    if (typeof anyErr?.message === 'string' && anyErr.message.includes('429')) return true;
    return false;
}

export async function withRateLimitRetry<T>(
    label: string,
    action: () => Promise<T>,
    onRetry?: (message: string) => void,
): Promise<T> {
    const attempts = parsePositiveIntEnv('AGENT_ESCROW_RPC_RETRY_ATTEMPTS', DEFAULT_RETRY_ATTEMPTS);
    const baseMs = parsePositiveIntEnv('AGENT_ESCROW_RPC_RETRY_BASE_MS', DEFAULT_RETRY_BASE_MS);
    const maxMs = parsePositiveIntEnv('AGENT_ESCROW_RPC_RETRY_MAX_MS', DEFAULT_RETRY_MAX_MS);

    let delayMs = baseMs;
    for (let attempt = 1; attempt <= attempts; attempt++) {
        try {
            return await action();
        } catch (error) {
            const canRetry = isRateLimitError(error) && attempt < attempts;
            if (!canRetry) {
                throw error;
            }
            const waitMs = Math.min(delayMs, maxMs);
            onRetry?.(
                `${label}: RPC rate-limited (429). Retry ${attempt}/${attempts - 1} in ${waitMs}ms...`,
            );
            await sleep(waitMs);
            delayMs = Math.min(delayMs * 2, maxMs);
        }
    }

    throw new Error(`${label}: exhausted retries after rate limits`);
}

export function createTonClientFromEnv(): TonClient {
    const endpoint = readEnv('AGENT_ESCROW_RPC_ENDPOINT') ?? DEFAULT_RPC_ENDPOINT;
    const apiKey = readEnv('AGENT_ESCROW_RPC_API_KEY');
    return new TonClient({ endpoint, apiKey });
}

export async function loadMnemonicActor(
    client: TonClient,
    name: ActorName,
    mnemonicEnvName: string,
): Promise<MnemonicActor> {
    const mnemonicWords = parseMnemonicWords(readRequiredEnv(mnemonicEnvName), mnemonicEnvName);
    const keyPair = await mnemonicToPrivateKey(mnemonicWords);
    const wallet = createWalletContract({
        publicKey: keyPair.publicKey,
        workchain: parseWalletWorkchain(),
        version: parseWalletVersion(name),
        subwalletNumber: parseWalletSubwallet(name),
    });
    const walletProviderNoInit = client.provider(wallet.address, null);
    const walletProviderWithInit = client.provider(wallet.address, wallet.init);
    const senderNoInit = wallet.sender(walletProviderNoInit, keyPair.secretKey);
    const senderWithInit = wallet.sender(walletProviderWithInit, keyPair.secretKey);

    const initialState = await withRateLimitRetry(
        `${name}/getContractState`,
        () => client.getContractState(wallet.address),
    );
    const needsInit = initialState.state !== 'active';

    return {
        name,
        mnemonicEnvName,
        address: wallet.address,
        walletContract: wallet,
        walletProviderNoInit,
        walletProviderWithInit,
        senderNoInit,
        senderWithInit,
        needsInit,
        getSeqno: () => wallet.getSeqno(walletProviderNoInit),
    };
}

export function assertActorsAreDistinct(actors: MnemonicActor[]) {
    for (let i = 0; i < actors.length; i++) {
        for (let j = i + 1; j < actors.length; j++) {
            if (actors[i].address.equals(actors[j].address)) {
                throw new Error(
                    `Actor collision: ${actors[i].name} and ${actors[j].name} resolve to the same address ${actors[
                        i
                    ].address.toString()}`,
                );
            }
        }
    }
}

export async function waitForWalletSeqnoIncrease(
    getSeqno: () => Promise<number>,
    seqnoBefore: number,
    timeoutMs = 120_000,
): Promise<void> {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeoutMs) {
        const current = await withRateLimitRetry('waitForWalletSeqnoIncrease/getSeqno', getSeqno);
        if (current > seqnoBefore) {
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, 1_500));
    }
    throw new Error(`Timed out waiting for wallet seqno to increase from ${seqnoBefore}`);
}

export async function sendWithActorAndWait(
    actor: MnemonicActor,
    sendAction: (sender: Sender) => Promise<unknown>,
): Promise<void> {
    const chooseSender = () => (actor.needsInit ? actor.senderWithInit : actor.senderNoInit);

    const sendOnce = () => withRateLimitRetry(`${actor.name}/send`, () => sendAction(chooseSender()));

    const isNeedsInitError = (error: unknown): boolean => {
        const anyErr = error as {
            response?: { data?: { error?: string } };
            message?: string;
        };
        const backendError = anyErr?.response?.data?.error ?? '';
        const fallbackMessage = anyErr?.message ?? '';
        const combined = `${backendError} ${fallbackMessage}`;
        return (
            combined.includes('cannot apply external message to current state') ||
            combined.includes('Failed to unpack account state')
        );
    };

    const seqnoBefore = actor.needsInit
        ? 0
        : await withRateLimitRetry(`${actor.name}/getSeqno(before)`, actor.getSeqno);

    try {
        await sendOnce();
    } catch (error) {
        // If actor looked initialized but backend rejects external message against current state,
        // retry once with init attached to deploy/activate correct wallet state.
        if (!actor.needsInit && isNeedsInitError(error)) {
            actor.needsInit = true;
            await sendOnce();
        } else {
            throw error;
        }
    }

    if (actor.needsInit) {
        actor.needsInit = false;
    }
    await waitForWalletSeqnoIncrease(actor.getSeqno, seqnoBefore);
}
