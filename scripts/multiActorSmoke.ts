import { NetworkProvider } from '@ton/blueprint';
import { fromNano, toNano } from '@ton/core';
import {
    AgentEscrow,
    STATUS_ACCEPTED,
    STATUS_COMPLETED,
    STATUS_CREATED,
    STATUS_DELIVERED,
    type Escrow,
} from '../build/AgentEscrow/AgentEscrow_AgentEscrow';
import {
    assertActorsAreDistinct,
    createTonClientFromEnv,
    loadMnemonicActor,
    sendWithActorAndWait,
    withRateLimitRetry,
} from './_mnemonicActors';
import {
    formatAddressForNetwork,
    getEscrowCompat,
    parsePositiveBigInt,
    printScriptHeader,
    readEnv,
    resolveAgentEscrowAddress,
} from './_agentEscrowSmoke';

function statusLabel(status: bigint): string {
    if (status === STATUS_CREATED) return 'Created';
    if (status === STATUS_ACCEPTED) return 'Accepted';
    if (status === STATUS_DELIVERED) return 'Delivered';
    if (status === STATUS_COMPLETED) return 'Completed';
    return `Unknown(${status.toString()})`;
}

function parseGasTon(raw: string | undefined, fallback: string): bigint {
    return toNano(raw ?? fallback);
}

function requireEscrow(value: Escrow | null, escrowId: bigint): Escrow {
    if (!value) {
        throw new Error(`Escrow ${escrowId.toString()} not found`);
    }
    return value;
}

export async function run(provider: NetworkProvider, args?: string[]) {
    const ui = provider.ui();
    const network = provider.network();
    const contractAddress = resolveAgentEscrowAddress(network);
    printScriptHeader(provider, 'MultiActorSmoke', contractAddress, ui);

    const client = createTonClientFromEnv();
    const getterProviderLike = {
        provider: (addressLike: typeof contractAddress) => client.provider(addressLike, null),
    } as unknown as NetworkProvider;

    const runRpc = <T>(label: string, action: () => Promise<T>) =>
        withRateLimitRetry(label, action, (message) => ui.write(message));

    const owner = await loadMnemonicActor(client, 'owner', 'AGENT_ESCROW_OWNER_MNEMONIC');
    const requester = await loadMnemonicActor(client, 'requester', 'AGENT_ESCROW_REQUESTER_MNEMONIC');
    const worker = await loadMnemonicActor(client, 'provider', 'AGENT_ESCROW_PROVIDER_MNEMONIC');
    assertActorsAreDistinct([owner, requester, worker]);

    const requesterStr = formatAddressForNetwork(requester.address, network);
    const providerStr = formatAddressForNetwork(worker.address, network);
    const ownerStr = formatAddressForNetwork(owner.address, network);
    ui.write(`Owner actor: ${ownerStr}`);
    ui.write(`Requester actor: ${requesterStr}`);
    ui.write(`Provider actor: ${providerStr}`);

    if (worker.address.equals(requester.address)) {
        throw new Error('Provider and requester actors must differ');
    }

    const lockAmountTon = args?.[0] ?? readEnv('AGENT_ESCROW_SMOKE_LOCK_TON') ?? '0.2';
    const acceptInSec = parsePositiveBigInt(
        args?.[1] ?? readEnv('AGENT_ESCROW_SMOKE_ACCEPT_IN_SEC') ?? '600',
        'acceptInSec',
    );
    const deliveryInSec = parsePositiveBigInt(
        args?.[2] ?? readEnv('AGENT_ESCROW_SMOKE_DELIVERY_IN_SEC') ?? '1800',
        'deliveryInSec',
    );
    const approvalTimeout = parsePositiveBigInt(
        args?.[3] ?? readEnv('AGENT_ESCROW_SMOKE_APPROVAL_TIMEOUT_SEC') ?? '300',
        'approvalTimeout',
    );
    const taskType = (args?.[4] ?? readEnv('AGENT_ESCROW_SMOKE_TASK_TYPE') ?? 'smoke-multi-actor').trim();
    const nowTs = BigInt(Math.floor(Date.now() / 1000));
    const metadataHash = (
        args?.[5] ??
        readEnv('AGENT_ESCROW_SMOKE_METADATA_HASH') ??
        `smoke-multi-${nowTs.toString()}`
    ).trim();
    const deliveryUri = (args?.[6] ?? readEnv('AGENT_ESCROW_SMOKE_DELIVERY_URI') ?? 'ipfs://smoke-delivery').trim();
    const deliveryHash = parsePositiveBigInt(
        args?.[7] ?? readEnv('AGENT_ESCROW_SMOKE_DELIVERY_HASH') ?? '1',
        'deliveryHash',
    );

    if (deliveryInSec <= acceptInSec) {
        throw new Error('deliveryInSec must be greater than acceptInSec');
    }
    if (taskType.length === 0 || metadataHash.length === 0 || deliveryUri.length === 0) {
        throw new Error('taskType, metadataHash, and deliveryUri must be non-empty');
    }

    const createValue = toNano(lockAmountTon);
    const actionGas = parseGasTon(readEnv('AGENT_ESCROW_ACTION_GAS_TON'), '0.05');
    const acceptDeadline = nowTs + acceptInSec;
    const deliveryDeadline = nowTs + deliveryInSec;

    const contract = client.open(AgentEscrow.fromAddress(contractAddress));

    const ownerBalance = await runRpc('owner balance', () => client.getBalance(owner.address));
    const requesterBalance = await runRpc('requester balance', () => client.getBalance(requester.address));
    const providerBalance = await runRpc('provider balance', () => client.getBalance(worker.address));

    ui.write(`Owner balance: ${fromNano(ownerBalance)} TON`);
    ui.write(`Requester balance: ${fromNano(requesterBalance)} TON`);
    ui.write(`Provider balance: ${fromNano(providerBalance)} TON`);

    const requesterMin = createValue + actionGas * 2n;
    const providerMin = actionGas * 2n;
    if (requesterBalance < requesterMin) {
        throw new Error(
            `Requester wallet balance too low. Need at least ${fromNano(requesterMin)} TON for create+approve path.`,
        );
    }
    if (providerBalance < providerMin) {
        throw new Error(
            `Provider wallet balance too low. Need at least ${fromNano(providerMin)} TON for accept+submit path.`,
        );
    }

    ui.write(`Contract: ${formatAddressForNetwork(contractAddress, network)}`);
    ui.write(`Create value: ${lockAmountTon} TON (${createValue.toString()} nanoTON)`);
    ui.write(`Action gas: ${actionGas.toString()} nanoTON`);
    ui.write(`acceptDeadline: ${acceptDeadline.toString()}`);
    ui.write(`deliveryDeadline: ${deliveryDeadline.toString()}`);
    ui.write(`approvalTimeout: ${approvalTimeout.toString()}`);

    const countBefore = await runRpc('getEscrowCount(before)', () => contract.getGetEscrowCount());
    ui.write(`Escrow count before: ${countBefore.toString()}`);

    ui.write('Step 1/4: requester creates escrow');
    await sendWithActorAndWait(requester, async (sender) => {
        await contract.send(
            sender,
            { value: createValue },
            {
                $$type: 'CreateEscrow',
                provider: worker.address,
                acceptDeadline,
                deliveryDeadline,
                approvalTimeout,
                taskType,
                metadataHash,
            },
        );
    });

    const countAfterCreate = await runRpc('getEscrowCount(after create)', () => contract.getGetEscrowCount());
    if (countAfterCreate <= countBefore) {
        throw new Error(
            `CreateEscrow failed to increment escrow count (before=${countBefore.toString()}, after=${countAfterCreate.toString()})`,
        );
    }
    const escrowId = countAfterCreate;
    ui.write(`Escrow created with id: ${escrowId.toString()}`);

    const created = requireEscrow(
        await runRpc(`getEscrow(${escrowId.toString()}) after create`, () =>
            getEscrowCompat(getterProviderLike, contractAddress, escrowId),
        ),
        escrowId,
    );
    if (!created.requester.equals(requester.address) || !created.provider.equals(worker.address)) {
        throw new Error('Escrow role addresses do not match requester/provider actors');
    }
    if (created.status !== STATUS_CREATED) {
        throw new Error(`Unexpected status after create: ${statusLabel(created.status)}`);
    }

    ui.write('Step 2/4: provider accepts escrow');
    await sendWithActorAndWait(worker, async (sender) => {
        await contract.send(sender, { value: actionGas }, { $$type: 'AcceptEscrow', escrowId });
    });
    const accepted = requireEscrow(
        await runRpc(`getEscrow(${escrowId.toString()}) after accept`, () =>
            getEscrowCompat(getterProviderLike, contractAddress, escrowId),
        ),
        escrowId,
    );
    if (accepted.status !== STATUS_ACCEPTED) {
        throw new Error(`Unexpected status after accept: ${statusLabel(accepted.status)}`);
    }

    ui.write('Step 3/4: provider submits delivery');
    await sendWithActorAndWait(worker, async (sender) => {
        await contract.send(
            sender,
            { value: actionGas },
            {
                $$type: 'SubmitDelivery',
                escrowId,
                deliveryHash,
                deliveryUri,
            },
        );
    });
    const delivered = requireEscrow(
        await runRpc(`getEscrow(${escrowId.toString()}) after submitDelivery`, () =>
            getEscrowCompat(getterProviderLike, contractAddress, escrowId),
        ),
        escrowId,
    );
    if (delivered.status !== STATUS_DELIVERED) {
        throw new Error(`Unexpected status after submitDelivery: ${statusLabel(delivered.status)}`);
    }

    ui.write('Step 4/4: requester approves delivery');
    await sendWithActorAndWait(requester, async (sender) => {
        await contract.send(sender, { value: actionGas }, { $$type: 'ApproveDelivery', escrowId });
    });
    const completed = requireEscrow(
        await runRpc(`getEscrow(${escrowId.toString()}) after approveDelivery`, () =>
            getEscrowCompat(getterProviderLike, contractAddress, escrowId),
        ),
        escrowId,
    );
    if (completed.status !== STATUS_COMPLETED) {
        throw new Error(`Unexpected status after approveDelivery: ${statusLabel(completed.status)}`);
    }

    ui.write(`Smoke flow completed. Final escrow status: ${statusLabel(completed.status)}.`);
    ui.write(
        `Escrow ${escrowId.toString()} requester=${formatAddressForNetwork(
            completed.requester,
            network,
        )} provider=${formatAddressForNetwork(completed.provider, network)}`,
    );
}
