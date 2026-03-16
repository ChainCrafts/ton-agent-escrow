import { NetworkProvider } from '@ton/blueprint';
import { STATUS_COMPLETED } from '../build/AgentEscrow/AgentEscrow_AgentEscrow';
import {
    getEscrowCompat,
    getContractTxCursor,
    openAgentEscrow,
    parseEscrowId,
    printScriptHeader,
    resolveGasValue,
    statusLabel,
    verifySenderRole,
    verifyTransactionSuccess,
} from './_agentEscrowSmoke';

const USAGE = 'Usage:\n  npx blueprint run approveDelivery --testnet --tonconnect --tonviewer -- <escrowId> [gasTon]';

export async function run(provider: NetworkProvider, args?: string[]) {
    const ui = provider.ui();
    const { contract, address } = openAgentEscrow(provider);
    printScriptHeader(provider, 'ApproveDelivery', address, ui);

    const escrowIdInput = args?.[0];
    if (!escrowIdInput) {
        throw new Error(`Missing escrowId.\n${USAGE}`);
    }
    const escrowId = parseEscrowId(escrowIdInput);
    const gasValue = resolveGasValue(args?.[1]);

    ui.write(`escrowId: ${escrowId.toString()}`);
    ui.write(`Attached gas value: ${gasValue.toString()} nanoTON`);

    const escrowBefore = await getEscrowCompat(provider, address, escrowId);
    if (!escrowBefore) {
        throw new Error(`Escrow ${escrowId.toString()} not found`);
    }

    verifySenderRole(provider.sender().address, escrowBefore, 'requester', provider.network());
    ui.write(
        `Escrow status before ApproveDelivery: ${statusLabel(escrowBefore.status)} (${escrowBefore.status.toString()})`,
    );

    const txBefore = await getContractTxCursor(provider, address);
    await contract.send(provider.sender(), { value: gasValue }, { $$type: 'ApproveDelivery', escrowId });
    ui.write('Transaction sent. Waiting for confirmation...');
    await provider.waitForLastTransaction();
    await verifyTransactionSuccess(provider, address, txBefore, 'ApproveDelivery', ui);

    const escrowAfter = await getEscrowCompat(provider, address, escrowId);
    if (!escrowAfter) {
        throw new Error(`Escrow ${escrowId.toString()} disappeared after ApproveDelivery`);
    }
    if (escrowAfter.status !== STATUS_COMPLETED) {
        throw new Error(
            `ApproveDelivery status check failed for escrowId=${escrowId.toString()}: expected ${STATUS_COMPLETED.toString()}, got ${escrowAfter.status.toString()}`,
        );
    }

    ui.write(`ApproveDelivery confirmed for escrowId=${escrowId.toString()}.`);
    ui.write(
        `Escrow status after ApproveDelivery: ${statusLabel(escrowAfter.status)} (${escrowAfter.status.toString()})`,
    );
}
