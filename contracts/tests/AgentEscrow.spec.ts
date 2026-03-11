import { Blockchain, SandboxContract, TreasuryContract } from '@ton/sandbox';
import { toNano } from '@ton/core';
import {
    AgentEscrow,
    STATUS_ACCEPTED,
    STATUS_COMPLETED,
    STATUS_CREATED,
    STATUS_DELIVERED,
    STATUS_REFUNDED,
} from '../../build/AgentEscrow/AgentEscrow_AgentEscrow';
import '@ton/test-utils';

describe('AgentEscrow Day 4 - settlement and refunds', () => {
    let blockchain: Blockchain;
    let requester: SandboxContract<TreasuryContract>;
    let provider: SandboxContract<TreasuryContract>;
    let outsider: SandboxContract<TreasuryContract>;
    let agentEscrow: SandboxContract<AgentEscrow>;

    beforeEach(async () => {
        blockchain = await Blockchain.create();
        blockchain.now = 1_750_000_000;

        requester = await blockchain.treasury('requester');
        provider = await blockchain.treasury('provider');
        outsider = await blockchain.treasury('outsider');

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

    async function createEscrow(args?: {
        acceptDeadline?: bigint;
        deliveryDeadline?: bigint;
        approvalTimeout?: bigint;
        value?: bigint;
    }) {
        const now = BigInt(blockchain.now ?? 1_750_000_000);
        const acceptDeadline = args?.acceptDeadline ?? now + 3_600n;
        const deliveryDeadline = args?.deliveryDeadline ?? now + 7_200n;
        const approvalTimeout = args?.approvalTimeout ?? 1_800n;
        const value = args?.value ?? toNano('1');

        return await agentEscrow.send(
            requester.getSender(),
            { value },
            {
                $$type: 'CreateEscrow',
                provider: provider.address,
                acceptDeadline,
                deliveryDeadline,
                approvalTimeout,
                taskType: 'data_enrichment',
                metadataHash: 'meta-hash-001',
            },
        );
    }

    async function acceptEscrow(escrowId: bigint = 1n) {
        return await agentEscrow.send(
            provider.getSender(),
            { value: toNano('0.05') },
            { $$type: 'AcceptEscrow', escrowId },
        );
    }

    async function submitDelivery(escrowId: bigint = 1n, deliveryHash: bigint = 123456789n) {
        return await agentEscrow.send(
            provider.getSender(),
            { value: toNano('0.05') },
            {
                $$type: 'SubmitDelivery',
                escrowId,
                deliveryHash,
                deliveryUri: 'ipfs://delivery-proof-001',
            },
        );
    }

    async function approveDelivery(escrowId: bigint = 1n) {
        return await agentEscrow.send(
            requester.getSender(),
            { value: toNano('0.05') },
            { $$type: 'ApproveDelivery', escrowId },
        );
    }

    async function claimTimeoutRelease(escrowId: bigint = 1n) {
        return await agentEscrow.send(
            provider.getSender(),
            { value: toNano('0.05') },
            { $$type: 'ClaimTimeoutRelease', escrowId },
        );
    }

    async function refundEscrow(escrowId: bigint = 1n) {
        return await agentEscrow.send(
            requester.getSender(),
            { value: toNano('0.05') },
            { $$type: 'RefundEscrow', escrowId },
        );
    }

    async function prepareDeliveredEscrow() {
        await createEscrow();
        await acceptEscrow();
        await submitDelivery();
    }

    it('1) requester can approve a Delivered escrow', async () => {
        await prepareDeliveredEscrow();

        const result = await approveDelivery();

        expect(result.transactions).toHaveTransaction({
            from: requester.address,
            to: agentEscrow.address,
            success: true,
        });
        expect((await agentEscrow.getGetEscrow(1n)).status).toBe(STATUS_COMPLETED);
    });

    it('2) approval transfers funds to provider', async () => {
        await prepareDeliveredEscrow();

        const result = await approveDelivery();

        expect(result.transactions).toHaveTransaction({
            from: agentEscrow.address,
            to: provider.address,
            success: true,
        });
    });

    it('3) non-requester cannot approve', async () => {
        await prepareDeliveredEscrow();

        const result = await agentEscrow.send(
            outsider.getSender(),
            { value: toNano('0.05') },
            { $$type: 'ApproveDelivery', escrowId: 1n },
        );

        expect(result.transactions).toHaveTransaction({
            from: outsider.address,
            to: agentEscrow.address,
            success: false,
        });
    });

    it('4) cannot approve from non-Delivered state', async () => {
        await createEscrow();

        const result = await approveDelivery();

        expect(result.transactions).toHaveTransaction({
            from: requester.address,
            to: agentEscrow.address,
            success: false,
        });
        expect((await agentEscrow.getGetEscrow(1n)).status).toBe(STATUS_CREATED);
    });

    it('5) provider can claim timeout release after approvalTimeout expires', async () => {
        await createEscrow({ approvalTimeout: 100n });
        await acceptEscrow();
        await submitDelivery();

        const delivered = await agentEscrow.getGetEscrow(1n);
        blockchain.now = Number(delivered.deliveredAt + delivered.approvalTimeout + 1n);

        const result = await claimTimeoutRelease();

        expect(result.transactions).toHaveTransaction({
            from: provider.address,
            to: agentEscrow.address,
            success: true,
        });
        expect((await agentEscrow.getGetEscrow(1n)).status).toBe(STATUS_COMPLETED);
    });

    it('6) cannot claim timeout release before timeout expiry', async () => {
        await createEscrow({ approvalTimeout: 100n });
        await acceptEscrow();
        await submitDelivery();

        const delivered = await agentEscrow.getGetEscrow(1n);
        blockchain.now = Number(delivered.deliveredAt + delivered.approvalTimeout);

        const result = await claimTimeoutRelease();

        expect(result.transactions).toHaveTransaction({
            from: provider.address,
            to: agentEscrow.address,
            success: false,
        });
        expect((await agentEscrow.getGetEscrow(1n)).status).toBe(STATUS_DELIVERED);
    });

    it('7) non-provider cannot claim timeout release', async () => {
        await prepareDeliveredEscrow();

        const delivered = await agentEscrow.getGetEscrow(1n);
        blockchain.now = Number(delivered.deliveredAt + delivered.approvalTimeout + 1n);

        const result = await agentEscrow.send(
            outsider.getSender(),
            { value: toNano('0.05') },
            { $$type: 'ClaimTimeoutRelease', escrowId: 1n },
        );

        expect(result.transactions).toHaveTransaction({
            from: outsider.address,
            to: agentEscrow.address,
            success: false,
        });
    });

    it('8) timeout release transfers funds to provider', async () => {
        await prepareDeliveredEscrow();

        const delivered = await agentEscrow.getGetEscrow(1n);
        blockchain.now = Number(delivered.deliveredAt + delivered.approvalTimeout + 1n);

        const result = await claimTimeoutRelease();

        expect(result.transactions).toHaveTransaction({
            from: agentEscrow.address,
            to: provider.address,
            success: true,
        });
    });

    it('9) requester can refund Created escrow after acceptDeadline passes', async () => {
        const now = BigInt(blockchain.now ?? 1_750_000_000);
        await createEscrow({
            acceptDeadline: now + 5n,
            deliveryDeadline: now + 100n,
        });
        blockchain.now = Number(now + 6n);

        const result = await refundEscrow();

        expect(result.transactions).toHaveTransaction({
            from: requester.address,
            to: agentEscrow.address,
            success: true,
        });
        expect((await agentEscrow.getGetEscrow(1n)).status).toBe(STATUS_REFUNDED);
    });

    it('10) requester can refund Accepted escrow after deliveryDeadline passes', async () => {
        const now = BigInt(blockchain.now ?? 1_750_000_000);
        await createEscrow({
            acceptDeadline: now + 10n,
            deliveryDeadline: now + 20n,
        });
        await acceptEscrow();

        blockchain.now = Number(now + 21n);
        const result = await refundEscrow();

        expect(result.transactions).toHaveTransaction({
            from: requester.address,
            to: agentEscrow.address,
            success: true,
        });
        expect((await agentEscrow.getGetEscrow(1n)).status).toBe(STATUS_REFUNDED);
    });

    it('11) cannot refund before deadlines expire', async () => {
        await createEscrow();

        const result = await refundEscrow();

        expect(result.transactions).toHaveTransaction({
            from: requester.address,
            to: agentEscrow.address,
            success: false,
        });
        expect((await agentEscrow.getGetEscrow(1n)).status).toBe(STATUS_CREATED);
    });

    it('12) cannot refund after delivery has been submitted', async () => {
        await prepareDeliveredEscrow();

        const result = await refundEscrow();

        expect(result.transactions).toHaveTransaction({
            from: requester.address,
            to: agentEscrow.address,
            success: false,
        });
        expect((await agentEscrow.getGetEscrow(1n)).status).toBe(STATUS_DELIVERED);
    });

    it('13) cannot refund Completed escrow', async () => {
        await prepareDeliveredEscrow();
        await approveDelivery();

        const result = await refundEscrow();

        expect(result.transactions).toHaveTransaction({
            from: requester.address,
            to: agentEscrow.address,
            success: false,
        });
        expect((await agentEscrow.getGetEscrow(1n)).status).toBe(STATUS_COMPLETED);
    });

    it('14) cannot refund Refunded escrow', async () => {
        const now = BigInt(blockchain.now ?? 1_750_000_000);
        await createEscrow({
            acceptDeadline: now + 5n,
            deliveryDeadline: now + 100n,
        });
        blockchain.now = Number(now + 6n);
        await refundEscrow();

        const secondRefund = await refundEscrow();

        expect(secondRefund.transactions).toHaveTransaction({
            from: requester.address,
            to: agentEscrow.address,
            success: false,
        });
    });

    it('15) no double payout is possible', async () => {
        const createValue = toNano('1');
        await prepareDeliveredEscrow();
        await approveDelivery();

        const secondPayoutAttempt = await claimTimeoutRelease();

        expect(secondPayoutAttempt.transactions).toHaveTransaction({
            from: provider.address,
            to: agentEscrow.address,
            success: false,
        });
        expect(secondPayoutAttempt.transactions).not.toHaveTransaction({
            from: agentEscrow.address,
            to: provider.address,
            value: createValue,
            success: true,
        });
    });

    it('16) contract balance reflects exactly one terminal settlement action', async () => {
        await prepareDeliveredEscrow();
        const balanceBeforeTerminal = (await blockchain.getContract(agentEscrow.address)).balance;

        const firstApprove = await approveDelivery();
        const balanceAfterFirstTerminal = (await blockchain.getContract(agentEscrow.address)).balance;

        const secondAttempt = await approveDelivery();
        const balanceAfterSecondAttempt = (await blockchain.getContract(agentEscrow.address)).balance;

        expect(firstApprove.transactions).toHaveTransaction({
            from: agentEscrow.address,
            to: provider.address,
            success: true,
        });
        expect(secondAttempt.transactions).not.toHaveTransaction({
            from: agentEscrow.address,
            to: provider.address,
            success: true,
        });
        expect(balanceAfterFirstTerminal < balanceBeforeTerminal).toBe(true);
        expect(balanceAfterSecondAttempt > balanceAfterFirstTerminal - toNano('0.2')).toBe(true);
    });

    it('17) full happy path works end to end: Created -> Accepted -> Delivered -> Completed via approve', async () => {
        await createEscrow();
        expect((await agentEscrow.getGetEscrow(1n)).status).toBe(STATUS_CREATED);

        await acceptEscrow();
        expect((await agentEscrow.getGetEscrow(1n)).status).toBe(STATUS_ACCEPTED);

        await submitDelivery();
        expect((await agentEscrow.getGetEscrow(1n)).status).toBe(STATUS_DELIVERED);

        await approveDelivery();
        expect((await agentEscrow.getGetEscrow(1n)).status).toBe(STATUS_COMPLETED);
    });

    it('18) full timeout path works end to end: Created -> Accepted -> Delivered -> Completed via timeout release', async () => {
        await createEscrow({ approvalTimeout: 60n });
        await acceptEscrow();
        await submitDelivery();

        const delivered = await agentEscrow.getGetEscrow(1n);
        blockchain.now = Number(delivered.deliveredAt + 61n);

        await claimTimeoutRelease();
        expect((await agentEscrow.getGetEscrow(1n)).status).toBe(STATUS_COMPLETED);
    });

    it('19) full refund path works end to end: Created -> Refunded', async () => {
        const now = BigInt(blockchain.now ?? 1_750_000_000);
        await createEscrow({
            acceptDeadline: now + 10n,
            deliveryDeadline: now + 100n,
        });
        blockchain.now = Number(now + 11n);

        await refundEscrow();
        expect((await agentEscrow.getGetEscrow(1n)).status).toBe(STATUS_REFUNDED);
    });

    it('20) accepted-but-not-delivered refund path works end to end: Created -> Accepted -> Refunded', async () => {
        const now = BigInt(blockchain.now ?? 1_750_000_000);
        await createEscrow({
            acceptDeadline: now + 10n,
            deliveryDeadline: now + 20n,
        });
        await acceptEscrow();
        expect((await agentEscrow.getGetEscrow(1n)).status).toBe(STATUS_ACCEPTED);

        blockchain.now = Number(now + 21n);
        await refundEscrow();
        expect((await agentEscrow.getGetEscrow(1n)).status).toBe(STATUS_REFUNDED);
    });
});
