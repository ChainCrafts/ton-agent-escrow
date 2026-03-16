import { NetworkProvider } from '@ton/blueprint';
import { fromNano, toNano } from '@ton/core';
import { GAS_RESERVE, MAX_APPROVAL_TIMEOUT, MIN_ESCROW_AMOUNT } from '../build/AgentEscrow/AgentEscrow_AgentEscrow';
import {
    formatAddressForNetwork,
    getContractTxCursor,
    openAgentEscrow,
    parseAddressOrThrow,
    parsePositiveBigInt,
    printScriptHeader,
    readEnv,
    verifyTransactionSuccess,
} from './_agentEscrowSmoke';

const USAGE = [
    'Usage:',
    '  npx blueprint run createEscrow --testnet --tonconnect --tonviewer -- <providerAddress> [amountTon] [acceptInSec] [deliveryInSec] [approvalTimeoutSec] [taskType] [metadataHash]',
    'Env fallbacks:',
    '  ESCROW_PROVIDER_ADDRESS or AGENT_ESCROW_PROVIDER_ADDRESS',
].join('\n');

export async function run(provider: NetworkProvider, args?: string[]) {
    const ui = provider.ui();
    const { contract, address } = openAgentEscrow(provider);
    printScriptHeader(provider, 'CreateEscrow', address, ui);
    const network = provider.network();

    const requesterAddress = provider.sender().address;
    if (!requesterAddress) {
        throw new Error('Connected sender address is unavailable; cannot safely validate requester/provider roles.');
    }

    const providerArgFromCli = args?.[0];
    const providerArgFromEnv = readEnv('ESCROW_PROVIDER_ADDRESS');
    const providerArgFromLegacyEnv = readEnv('AGENT_ESCROW_PROVIDER_ADDRESS');
    const providerArg = providerArgFromCli ?? providerArgFromEnv ?? providerArgFromLegacyEnv;
    const providerSource = providerArgFromCli
        ? 'arg[0]'
        : providerArgFromEnv
          ? 'ESCROW_PROVIDER_ADDRESS'
          : providerArgFromLegacyEnv
            ? 'AGENT_ESCROW_PROVIDER_ADDRESS'
            : 'none';

    if (!providerArg) {
        throw new Error(`Missing providerAddress.\n${USAGE}`);
    }
    const providerAddress = parseAddressOrThrow(providerArg.trim(), 'providerAddress');
    const providerEqualsRequester = providerAddress.equals(requesterAddress);
    const requesterRaw = requesterAddress.toRawString();
    const providerRaw = providerAddress.toRawString();

    const attachedAmountTon = args?.[1] ?? readEnv('AGENT_ESCROW_CREATE_VALUE_TON') ?? '0.2';
    const acceptInSec = parsePositiveBigInt(args?.[2] ?? readEnv('AGENT_ESCROW_ACCEPT_IN_SEC') ?? '300', 'acceptInSec');
    const deliveryInSec = parsePositiveBigInt(
        args?.[3] ?? readEnv('AGENT_ESCROW_DELIVERY_IN_SEC') ?? '900',
        'deliveryInSec',
    );
    const approvalTimeout = parsePositiveBigInt(
        args?.[4] ?? readEnv('AGENT_ESCROW_APPROVAL_TIMEOUT_SEC') ?? '300',
        'approvalTimeoutSec',
    );
    const taskType = (args?.[5] ?? readEnv('AGENT_ESCROW_TASK_TYPE') ?? 'smoke-test-task').trim();
    const nowTs = BigInt(Math.floor(Date.now() / 1000));
    const metadataHash = (
        args?.[6] ??
        readEnv('AGENT_ESCROW_METADATA_HASH') ??
        `smoke-meta-${nowTs.toString()}`
    ).trim();

    if (deliveryInSec <= acceptInSec) {
        throw new Error('deliveryInSec must be greater than acceptInSec');
    }
    if (approvalTimeout > MAX_APPROVAL_TIMEOUT) {
        throw new Error(`approvalTimeoutSec exceeds max ${MAX_APPROVAL_TIMEOUT.toString()} seconds`);
    }
    if (taskType.length === 0 || metadataHash.length === 0) {
        throw new Error('taskType and metadataHash must be non-empty');
    }

    const attachedValue = toNano(attachedAmountTon);
    const minRecommendedValue = GAS_RESERVE + MIN_ESCROW_AMOUNT;
    if (attachedValue < minRecommendedValue) {
        throw new Error(
            `Attached value too low. Need at least ${fromNano(minRecommendedValue)} TON (gas reserve + min escrow amount)`,
        );
    }

    const acceptDeadline = nowTs + acceptInSec;
    const deliveryDeadline = nowTs + deliveryInSec;

    ui.write(`Connected sender address: ${formatAddressForNetwork(requesterAddress, network)}`);
    ui.write(`Connected sender raw: ${requesterRaw}`);
    ui.write(`Provider source: ${providerSource}`);
    ui.write(`Raw provider argument: ${providerArg}`);
    ui.write(`Parsed provider address: ${formatAddressForNetwork(providerAddress, network)}`);
    ui.write(`Parsed provider raw: ${providerRaw}`);
    ui.write(`Provider equals sender: ${providerEqualsRequester}`);

    if (providerEqualsRequester) {
        throw new Error(
            'Invalid CreateEscrow: provider equals requester (connected sender). Use a different provider raw address. ' +
                'Friendly forms like EQ/UQ/kQ/0Q can be the same account.',
        );
    }

    ui.write(`Attached value: ${attachedAmountTon} TON (${attachedValue.toString()} nanoTON)`);
    ui.write(`acceptDeadline: ${acceptDeadline.toString()}`);
    ui.write(`deliveryDeadline: ${deliveryDeadline.toString()}`);
    ui.write(`approvalTimeout: ${approvalTimeout.toString()} sec`);
    ui.write(`taskType: ${taskType}`);
    ui.write(`metadataHash: ${metadataHash}`);

    const escrowCountBefore = await contract.getGetEscrowCount();
    const txBefore = await getContractTxCursor(provider, address);
    ui.write(`Escrow count before: ${escrowCountBefore.toString()}`);

    await contract.send(
        provider.sender(),
        { value: attachedValue },
        {
            $$type: 'CreateEscrow',
            provider: providerAddress,
            acceptDeadline,
            deliveryDeadline,
            approvalTimeout,
            taskType,
            metadataHash,
        },
    );

    ui.write('Transaction sent. Waiting for confirmation...');
    await provider.waitForLastTransaction();
    await verifyTransactionSuccess(provider, address, txBefore, 'CreateEscrow', ui);

    const escrowCountAfter = await contract.getGetEscrowCount();
    ui.write(`CreateEscrow confirmed.`);
    ui.write(`Escrow count after: ${escrowCountAfter.toString()}`);
    if (escrowCountAfter <= escrowCountBefore) {
        throw new Error(
            `Escrow count validation failed: before=${escrowCountBefore.toString()}, after=${escrowCountAfter.toString()}`,
        );
    }

    const countDelta = escrowCountAfter - escrowCountBefore;
    if (countDelta === 1n) {
        ui.write(`Likely new escrowId: ${escrowCountAfter.toString()}`);
        ui.write(
            `Next: npx blueprint run acceptEscrow --testnet --tonconnect --tonviewer -- ${escrowCountAfter.toString()}`,
        );
    } else {
        const minEscrowId = escrowCountBefore + 1n;
        ui.write(`Warning: escrow count increased by ${countDelta.toString()} (concurrent activity on testnet).`);
        ui.write(
            `Your created escrowId should be in range [${minEscrowId.toString()}, ${escrowCountAfter.toString()}].`,
        );
    }
}
