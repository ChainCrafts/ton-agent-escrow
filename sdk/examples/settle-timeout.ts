import { type ContractProvider, type Sender } from '@ton/core';
import { AgentEscrowClient, getAgentEscrowAddress } from '../src';

/**
 * Provider settlement path: claim timeout release after approval timeout.
 */
export async function runSettleTimeoutExample(
    provider: ContractProvider,
    providerSender: Sender,
    escrowId: bigint,
) {
    const contractAddress = getAgentEscrowAddress('testnet');
    const client = AgentEscrowClient.fromAddress(contractAddress, provider, { sender: providerSender });

    const result = await client.claimTimeoutRelease(escrowId);
    const status = await client.getEscrowStatus(escrowId);

    console.log('claimTimeoutRelease:', result);
    console.log('status:', status);
}
