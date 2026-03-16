import { NetworkProvider } from '@ton/blueprint';
import { openAgentEscrow, parseEscrowId, printScriptHeader, resolveGasValue } from './_agentEscrowSmoke';

const USAGE =
    'Usage:\n  npx blueprint run claimTimeoutRelease --testnet --tonconnect --tonviewer -- <escrowId> [gasTon]';

export async function run(provider: NetworkProvider, args?: string[]) {
    const ui = provider.ui();
    const { contract, address } = openAgentEscrow(provider);
    printScriptHeader(provider, 'ClaimTimeoutRelease', address, ui);

    const escrowIdInput = args?.[0];
    if (!escrowIdInput) {
        throw new Error(`Missing escrowId.\n${USAGE}`);
    }
    const escrowId = parseEscrowId(escrowIdInput);
    const gasValue = resolveGasValue(args?.[1]);

    ui.write(`escrowId: ${escrowId.toString()}`);
    ui.write(`Attached gas value: ${gasValue.toString()} nanoTON`);
    ui.write('Precondition: escrow must be Delivered and approval timeout must have elapsed.');

    await contract.send(provider.sender(), { value: gasValue }, { $$type: 'ClaimTimeoutRelease', escrowId });
    ui.write('Transaction sent. Waiting for confirmation...');
    await provider.waitForLastTransaction();

    ui.write(`ClaimTimeoutRelease confirmed for escrowId=${escrowId.toString()}.`);
    ui.write(`Next: npx blueprint run getEscrow --testnet --tonconnect --tonviewer -- ${escrowId.toString()}`);
}
