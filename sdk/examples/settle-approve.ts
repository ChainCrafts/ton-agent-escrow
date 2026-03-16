import { type ContractProvider, type Sender } from '@ton/core';
import { AgentEscrowClient, getAgentEscrowAddress } from '../src';

/**
 * Requester settlement path: approve delivered escrow.
 */
export async function runSettleApproveExample(
    provider: ContractProvider,
    requesterSender: Sender,
    escrowId: bigint,
) {
    const contractAddress = getAgentEscrowAddress('testnet');
    const client = AgentEscrowClient.fromAddress(contractAddress, provider, { sender: requesterSender });

    const result = await client.approveDelivery(escrowId);
    const status = await client.getEscrowStatus(escrowId);

    console.log('approveDelivery:', result);
    console.log('status:', status);
}
