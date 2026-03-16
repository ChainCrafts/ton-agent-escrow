import { NetworkProvider } from '@ton/blueprint';
import { STATUS_DELIVERED } from '../build/AgentEscrow/AgentEscrow_AgentEscrow';
import {
    getEscrowCompat,
    getContractTxCursor,
    openAgentEscrow,
    parseDeliveryHashInput,
    parseEscrowId,
    printScriptHeader,
    resolveGasValue,
    statusLabel,
    verifySenderRole,
    verifyTransactionSuccess,
} from './_agentEscrowSmoke';

const DEFAULT_HASH_INPUT = 'demo-proof-hash-001';
const DEFAULT_URI = 'https://example.com/proofs/demo-proof.json';
const USAGE = [
    'Usage:',
    '  npx blueprint run submitDelivery --testnet --tonconnect --tonviewer -- <escrowId> [deliveryHash|text] [deliveryUri] [gasTon]',
    'Notes:',
    '  deliveryHash can be decimal, hex (0x...), or plain text (text is hashed to uint256).',
].join('\n');

export async function run(provider: NetworkProvider, args?: string[]) {
    const ui = provider.ui();
    const { contract, address } = openAgentEscrow(provider);
    printScriptHeader(provider, 'SubmitDelivery', address, ui);

    const escrowIdInput = args?.[0];
    if (!escrowIdInput) {
        throw new Error(`Missing escrowId.\n${USAGE}`);
    }

    const escrowId = parseEscrowId(escrowIdInput);
    const deliveryHashInput = args?.[1] ?? DEFAULT_HASH_INPUT;
    const deliveryUri = (args?.[2] ?? DEFAULT_URI).trim();
    if (!deliveryUri) {
        throw new Error('deliveryUri must be non-empty');
    }
    const gasValue = resolveGasValue(args?.[3]);
    const deliveryHash = parseDeliveryHashInput(deliveryHashInput);

    ui.write(`escrowId: ${escrowId.toString()}`);
    ui.write(`deliveryHash input: ${deliveryHashInput}`);
    ui.write(`deliveryHash uint256: ${deliveryHash.toString()}`);
    ui.write(`deliveryUri: ${deliveryUri}`);
    ui.write(`Attached gas value: ${gasValue.toString()} nanoTON`);

    const escrowBefore = await getEscrowCompat(provider, address, escrowId);
    if (!escrowBefore) {
        throw new Error(`Escrow ${escrowId.toString()} not found`);
    }

    verifySenderRole(provider.sender().address, escrowBefore, 'provider', provider.network());
    ui.write(
        `Escrow status before SubmitDelivery: ${statusLabel(escrowBefore.status)} (${escrowBefore.status.toString()})`,
    );

    const txBefore = await getContractTxCursor(provider, address);
    await contract.send(
        provider.sender(),
        { value: gasValue },
        {
            $$type: 'SubmitDelivery',
            escrowId,
            deliveryHash,
            deliveryUri,
        },
    );
    ui.write('Transaction sent. Waiting for confirmation...');
    await provider.waitForLastTransaction();
    await verifyTransactionSuccess(provider, address, txBefore, 'SubmitDelivery', ui);

    const escrowAfter = await getEscrowCompat(provider, address, escrowId);
    if (!escrowAfter) {
        throw new Error(`Escrow ${escrowId.toString()} disappeared after SubmitDelivery`);
    }
    if (escrowAfter.status !== STATUS_DELIVERED) {
        throw new Error(
            `SubmitDelivery status check failed for escrowId=${escrowId.toString()}: expected ${STATUS_DELIVERED.toString()}, got ${escrowAfter.status.toString()}`,
        );
    }

    ui.write(`SubmitDelivery confirmed for escrowId=${escrowId.toString()}.`);
    ui.write(
        `Escrow status after SubmitDelivery: ${statusLabel(escrowAfter.status)} (${escrowAfter.status.toString()})`,
    );
    ui.write(
        `Next (requester approval path): npx blueprint run approveDelivery --testnet --tonconnect --tonviewer -- ${escrowId.toString()}`,
    );
}
