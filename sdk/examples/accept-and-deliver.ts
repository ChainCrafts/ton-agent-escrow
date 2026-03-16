import { type ContractProvider, type Sender } from '@ton/core';
import { AgentEscrowClient, getAgentEscrowAddress } from '../src';

/**
 * Provider flow: accept escrow and submit delivery proof.
 */
export async function runAcceptAndDeliverExample(
    provider: ContractProvider,
    providerSender: Sender,
    escrowId: bigint,
) {
    const contractAddress = getAgentEscrowAddress('testnet');
    const client = AgentEscrowClient.fromAddress(contractAddress, provider, { sender: providerSender });

    await client.acceptEscrow(escrowId);
    const delivery = await client.submitDelivery({
        escrowId,
        deliveryHash: 123456789n,
        deliveryUri: 'ipfs://delivery-proof-001',
    });

    console.log('submitDelivery:', delivery);
}
