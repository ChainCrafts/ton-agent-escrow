import { mnemonicToPrivateKey } from '@ton/crypto';
import { Address, toNano, type Sender } from '@ton/core';
import { TonClient, WalletContractV4 } from '@ton/ton';
import {
    createAgentEscrowSdk,
    getAgentEscrowAddress,
    getAgentEscrowDeployment,
    type AgentEscrowSdk,
} from '../../../sdk/src';

const DEFAULT_RPC_ENDPOINT = 'https://testnet.toncenter.com/api/v2/jsonRPC';
const DEFAULT_SEND_VALUE_TON = '0.05';
const DEFAULT_WORKCHAIN = 0;

type RuntimeRole = 'requester' | 'provider';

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

async function createWalletSender(client: TonClient, role: RuntimeRole): Promise<{ sender: Sender; address: Address }> {
    const envName = role === 'requester' ? 'AGENT_ESCROW_REQUESTER_MNEMONIC' : 'AGENT_ESCROW_PROVIDER_MNEMONIC';
    const mnemonicWords = parseMnemonicWords(readRequiredEnv(envName), envName);
    const keyPair = await mnemonicToPrivateKey(mnemonicWords);

    const wallet = WalletContractV4.create({
        workchain: parseWalletWorkchain(),
        publicKey: keyPair.publicKey,
    });

    const walletState = await client.getContractState(wallet.address);
    const walletProvider = client.provider(wallet.address, walletState.state === 'active' ? null : wallet.init);
    const sender = wallet.sender(walletProvider, keyPair.secretKey);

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
    const contractProvider = tonClient.provider(contractAddress);

    const defaultSendValue = resolveDefaultSendValue();

    const readSdk = createAgentEscrowSdk({
        network: 'testnet',
        contractProvider,
        address: contractAddress,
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
