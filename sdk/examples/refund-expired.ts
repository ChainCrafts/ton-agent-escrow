import { type ContractProvider, type Sender } from '@ton/core';
import { AgentEscrowClient, getAgentEscrowAddress } from '../src';

/**
 * Requester refund path: reclaim expired Created/Accepted escrow.
 */
export async function runRefundExpiredExample(
    provider: ContractProvider,
    requesterSender: Sender,
    escrowId: bigint,
) {
    const contractAddress = getAgentEscrowAddress('testnet');
    const client = AgentEscrowClient.fromAddress(contractAddress, provider, { sender: requesterSender });

    const result = await client.refundEscrow(escrowId);
    const status = await client.getEscrowStatus(escrowId);

    console.log('refundEscrow:', result);
    console.log('status:', status);
}
