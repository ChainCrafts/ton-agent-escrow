import { compile, NetworkProvider } from '@ton/blueprint';
import { toNano } from '@ton/core';
import { AgentEscrow } from '../build/AgentEscrow/AgentEscrow_AgentEscrow';

const DEFAULT_DEPLOY_VALUE = '0.05';

function getExplorerLink(address: string, network: string, explorer: string): string {
    const networkPrefix = network === 'testnet' || network === 'tetra' ? `${network}.` : '';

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

export async function run(provider: NetworkProvider, args?: string[]) {
    const ui = provider.ui();
    const network = provider.network();
    const explorer = provider.explorer();
    const deployValueTon = args?.[0] ?? DEFAULT_DEPLOY_VALUE;
    const deployValue = toNano(deployValueTon);

    ui.write(`Compiling AgentEscrow (compile target: "AgentEscrow")...`);
    await compile('AgentEscrow');

    const agentEscrow = provider.open(await AgentEscrow.fromInit());
    const displayAddress = agentEscrow.address.toString({
        testOnly: network === 'testnet' || network === 'tetra',
    });
    const explorerLink = getExplorerLink(displayAddress, network, explorer);

    ui.write(`Network: ${network}`);
    ui.write(`Explorer: ${explorer}`);
    ui.write(`Predicted AgentEscrow address: ${displayAddress}`);
    ui.write(`Explorer link: ${explorerLink}`);

    if (network === 'mainnet') {
        const confirmed = await ui.prompt(
            `You are about to deploy AgentEscrow on MAINNET with ${deployValueTon} TON. Continue?`,
        );
        if (!confirmed) {
            ui.write('Deployment cancelled.');
            return;
        }
    }

    const alreadyDeployed = await provider.isContractDeployed(agentEscrow.address);
    if (alreadyDeployed) {
        ui.write('Contract is already deployed at this deterministic address. Skipping deploy.');
        ui.write(`Address: ${displayAddress}`);
        ui.write(`Explorer: ${explorerLink}`);
        return;
    }

    ui.write(`Sending deploy transaction with value ${deployValueTon} TON...`);
    await agentEscrow.send(
        provider.sender(),
        { value: deployValue },
        { $$type: 'Deploy', queryId: 0n },
    );

    ui.write('Waiting for deployment confirmation...');
    await provider.waitForDeploy(agentEscrow.address);

    ui.write(`AgentEscrow deployed successfully.`);
    ui.write(`Address: ${displayAddress}`);
    ui.write(`Explorer: ${explorerLink}`);
    ui.write('Next step: run SDK/app interaction scripts against this deployed address.');
}
