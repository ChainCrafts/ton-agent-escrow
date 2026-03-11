import { Blockchain, SandboxContract, TreasuryContract } from '@ton/sandbox';
import { toNano } from '@ton/core';
import { AgentEscrow, STATUS_CREATED } from '../../build/AgentEscrow/AgentEscrow_AgentEscrow';
import '@ton/test-utils';

describe('AgentEscrow createEscrow', () => {
    let blockchain: Blockchain;
    let requester: SandboxContract<TreasuryContract>;
    let provider: SandboxContract<TreasuryContract>;
    let provider2: SandboxContract<TreasuryContract>;
    let agentEscrow: SandboxContract<AgentEscrow>;

    beforeEach(async () => {
        blockchain = await Blockchain.create();
        blockchain.now = 1_750_000_000;

        requester = await blockchain.treasury('requester');
        provider = await blockchain.treasury('provider');
        provider2 = await blockchain.treasury('provider2');

        agentEscrow = blockchain.openContract(await AgentEscrow.fromInit());

        const deployResult = await agentEscrow.send(
            requester.getSender(),
            { value: toNano('0.05') },
            { $$type: 'Deploy', queryId: 0n },
        );

        expect(deployResult.transactions).toHaveTransaction({
            from: requester.address,
            to: agentEscrow.address,
            deploy: true,
            success: true,
        });
    });

    it('creates a valid escrow successfully', async () => {
        const createResult = await agentEscrow.send(
            requester.getSender(),
            { value: toNano('1') },
            {
                $$type: 'CreateEscrow',
                provider: provider.address,
                acceptDeadline: BigInt((blockchain.now ?? 1_750_000_000) + 3_600),
                deliveryDeadline: BigInt((blockchain.now ?? 1_750_000_000) + 7_200),
                approvalTimeout: 1_800n,
                taskType: 'data_enrichment',
                metadataHash: 'bafybeigdyrztaskmeta',
            },
        );

        expect(createResult.transactions).toHaveTransaction({
            from: requester.address,
            to: agentEscrow.address,
            success: true,
        });

        expect(await agentEscrow.getGetEscrowCount()).toBe(1n);
    });

    it('stores requester/provider/amount/state correctly', async () => {
        const createValue = toNano('1.5');
        await agentEscrow.send(
            requester.getSender(),
            { value: createValue },
            {
                $$type: 'CreateEscrow',
                provider: provider.address,
                acceptDeadline: BigInt((blockchain.now ?? 1_750_000_000) + 3_600),
                deliveryDeadline: BigInt((blockchain.now ?? 1_750_000_000) + 7_200),
                approvalTimeout: 1_800n,
                taskType: 'translation',
                metadataHash: 'QmHashMeta001',
            },
        );

        const escrow = await agentEscrow.getGetEscrow(1n);

        expect(escrow.escrowId).toBe(1n);
        expect(escrow.requester.toString()).toBe(requester.address.toString());
        expect(escrow.provider.toString()).toBe(provider.address.toString());
        expect(escrow.amount).toBe(createValue);
        expect(escrow.status).toBe(STATUS_CREATED);
        expect(escrow.deliveryHash).toBe(0n);
        expect(escrow.deliveryUri).toBe('');
        expect(escrow.taskType).toBe('translation');
        expect(escrow.metadataHash).toBe('QmHashMeta001');
    });

    it('rejects zero-value escrow', async () => {
        const result = await agentEscrow.send(
            requester.getSender(),
            { value: 0n },
            {
                $$type: 'CreateEscrow',
                provider: provider.address,
                acceptDeadline: BigInt((blockchain.now ?? 1_750_000_000) + 3_600),
                deliveryDeadline: BigInt((blockchain.now ?? 1_750_000_000) + 7_200),
                approvalTimeout: 1_800n,
                taskType: 'classification',
                metadataHash: 'meta-zero',
            },
        );

        expect(result.transactions).toHaveTransaction({
            from: requester.address,
            to: agentEscrow.address,
            success: false,
        });
    });

    it('rejects requester == provider', async () => {
        const result = await agentEscrow.send(
            requester.getSender(),
            { value: toNano('1') },
            {
                $$type: 'CreateEscrow',
                provider: requester.address,
                acceptDeadline: BigInt((blockchain.now ?? 1_750_000_000) + 3_600),
                deliveryDeadline: BigInt((blockchain.now ?? 1_750_000_000) + 7_200),
                approvalTimeout: 1_800n,
                taskType: 'classification',
                metadataHash: 'meta-same-actor',
            },
        );

        expect(result.transactions).toHaveTransaction({
            from: requester.address,
            to: agentEscrow.address,
            success: false,
        });
    });

    it('rejects invalid deadline ordering', async () => {
        const now = BigInt(blockchain.now ?? 1_750_000_000);
        const result = await agentEscrow.send(
            requester.getSender(),
            { value: toNano('1') },
            {
                $$type: 'CreateEscrow',
                provider: provider.address,
                acceptDeadline: now + 3_600n,
                deliveryDeadline: now + 3_599n, // Invalid: delivery <= accept
                approvalTimeout: 1_800n,
                taskType: 'classification',
                metadataHash: 'meta-bad-deadlines',
            },
        );

        expect(result.transactions).toHaveTransaction({
            from: requester.address,
            to: agentEscrow.address,
            success: false,
        });
    });

    it('increments escrowId correctly across multiple creations', async () => {
        await agentEscrow.send(
            requester.getSender(),
            { value: toNano('1') },
            {
                $$type: 'CreateEscrow',
                provider: provider.address,
                acceptDeadline: BigInt((blockchain.now ?? 1_750_000_000) + 3_600),
                deliveryDeadline: BigInt((blockchain.now ?? 1_750_000_000) + 7_200),
                approvalTimeout: 1_800n,
                taskType: 'task-one',
                metadataHash: 'meta-one',
            },
        );

        await agentEscrow.send(
            requester.getSender(),
            { value: toNano('2') },
            {
                $$type: 'CreateEscrow',
                provider: provider2.address,
                acceptDeadline: BigInt((blockchain.now ?? 1_750_000_000) + 3_700),
                deliveryDeadline: BigInt((blockchain.now ?? 1_750_000_000) + 7_300),
                approvalTimeout: 1_900n,
                taskType: 'task-two',
                metadataHash: 'meta-two',
            },
        );

        expect(await agentEscrow.getGetEscrowCount()).toBe(2n);

        const escrow1 = await agentEscrow.getGetEscrow(1n);
        const escrow2 = await agentEscrow.getGetEscrow(2n);

        expect(escrow1.escrowId).toBe(1n);
        expect(escrow2.escrowId).toBe(2n);
        expect(escrow2.provider.toString()).toBe(provider2.address.toString());
    });

    it('keeps funds locked in contract after creation', async () => {
        const balanceBefore = (await blockchain.getContract(agentEscrow.address)).balance;
        const createValue = toNano('1');

        const createResult = await agentEscrow.send(
            requester.getSender(),
            { value: createValue },
            {
                $$type: 'CreateEscrow',
                provider: provider.address,
                acceptDeadline: BigInt((blockchain.now ?? 1_750_000_000) + 3_600),
                deliveryDeadline: BigInt((blockchain.now ?? 1_750_000_000) + 7_200),
                approvalTimeout: 1_800n,
                taskType: 'locked-funds-check',
                metadataHash: 'meta-lock',
            },
        );

        const balanceAfter = (await blockchain.getContract(agentEscrow.address)).balance;

        expect(createResult.transactions).toHaveTransaction({
            from: requester.address,
            to: agentEscrow.address,
            success: true,
        });
        expect(balanceAfter).toBeGreaterThan(balanceBefore);

        const escrow = await agentEscrow.getGetEscrow(1n);
        expect(escrow.amount).toBe(createValue);
    });
});
