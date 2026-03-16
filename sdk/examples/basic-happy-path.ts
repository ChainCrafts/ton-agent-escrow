import { toNano, type ContractProvider, type Sender } from '@ton/core';
import { createAgentEscrowSdk, type AddressLike } from '../src';

export interface BasicHappyPathParams {
    /**
     * TON contract provider bound to the deployed AgentEscrow address on testnet.
     * Usually comes from your runtime layer:
     * - Blueprint: networkProvider.provider(agentEscrowAddress)
     * - TonClient: tonClient.provider(agentEscrowAddress)
     */
    contractProvider: ContractProvider;

    /**
     * Requester wallet sender (escrow creator + approver).
     * Example source: TonConnect sender / wallet.sender(...)
     */
    requesterSender: Sender;

    /**
     * Provider wallet sender (accept + submit delivery actor).
     * Example source: second wallet sender from mnemonic/secret in scripts.
     */
    providerSender: Sender;

    /**
     * Provider wallet address on-chain (the worker account to be paid).
     * This should match the account behind `providerSender`.
     */
    workerAddress: AddressLike;
}

/**
 * Testnet happy path using canonical configured deployment:
 * create -> accept -> submit -> approve -> read.
 */
export async function runBasicHappyPathExample(params: BasicHappyPathParams) {
    const requesterSdk = createAgentEscrowSdk({
        network: 'testnet',
        contractProvider: params.contractProvider,
        sender: params.requesterSender,
    });
    const providerSdk = requesterSdk.withSender(params.providerSender);

    const now = BigInt(Math.floor(Date.now() / 1000));
    const create = await requesterSdk.createEscrow({
        providerAddress: params.workerAddress,
        amount: toNano('1'),
        acceptDeadline: now + 600n,
        deliveryDeadline: now + 1800n,
        approvalTimeout: 900n,
        taskType: 'basic-happy-path',
        metadataHash: 'ipfs://task-meta-basic-happy-path',
    });

    const escrowId = create.escrowId;
    if (!escrowId) {
        throw new Error(
            'createEscrow did not return escrowId hint. Read getEscrowCount/getEscrow externally, then continue flow.',
        );
    }

    await providerSdk.acceptEscrow({ escrowId });
    await providerSdk.submitDelivery({
        escrowId,
        deliveryHash: 123456789n,
        deliveryUri: 'ipfs://delivery-proof-basic-happy-path',
    });
    await requesterSdk.approveDelivery({ escrowId });

    const escrow = await requesterSdk.getEscrow({ escrowId });
    const status = await requesterSdk.getEscrowStatus({ escrowId });

    console.log('contract:', requesterSdk.address);
    console.log('escrowId:', escrowId.toString());
    console.log('status:', status);
    console.log('escrow:', escrow);
}
