import { Address, toNano, type ContractProvider, type Sender } from '@ton/core';
import { AgentEscrowClient, getAgentEscrowAddress } from '../src';

/**
 * Creates a new escrow and locks funds (amount is attached value).
 */
export async function runCreateEscrowExample(provider: ContractProvider, requesterSender: Sender) {
    const contractAddress = getAgentEscrowAddress('testnet');
    const providerAddress = Address.parse(process.env.ESCROW_PROVIDER_ADDRESS ?? '');

    const client = AgentEscrowClient.fromAddress(contractAddress, provider, { sender: requesterSender });

    const now = BigInt(Math.floor(Date.now() / 1000));
    const result = await client.createEscrow({
        provider: providerAddress,
        amount: toNano('1'),
        acceptDeadline: now + 3600n,
        deliveryDeadline: now + 7200n,
        approvalTimeout: 1800n,
        taskType: 'data-enrichment',
        metadataHash: 'ipfs://task-metadata-001',
    });

    console.log('createEscrow:', result);
}
