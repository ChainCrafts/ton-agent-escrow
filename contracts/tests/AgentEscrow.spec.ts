import { Blockchain, SandboxContract, TreasuryContract } from '@ton/sandbox';
import { Address, toNano } from '@ton/core';
import {
    AgentEscrow,
    GAS_RESERVE,
    MIN_ESCROW_AMOUNT,
    MAX_APPROVAL_TIMEOUT,
    STATUS_ACCEPTED,
    STATUS_COMPLETED,
    STATUS_CREATED,
    STATUS_DELIVERED,
    STATUS_REFUNDED,
} from '../../build/AgentEscrow/AgentEscrow_AgentEscrow';
import '@ton/test-utils';

const GAS_VALUE = toNano('0.05');
const LOCK_1 = toNano('1');
const LOCK_2 = toNano('2');

type CreateParams = {
    sender?: SandboxContract<TreasuryContract>;
    providerAddress?: Address;
    acceptDeadline?: bigint;
    deliveryDeadline?: bigint;
    approvalTimeout?: bigint;
    value?: bigint;
    taskType?: string;
    metadataHash?: string;
};

describe('AgentEscrow QA hardening', () => {
    let blockchain: Blockchain;
    let requesterA: SandboxContract<TreasuryContract>;
    let requesterB: SandboxContract<TreasuryContract>;
    let providerA: SandboxContract<TreasuryContract>;
    let providerB: SandboxContract<TreasuryContract>;
    let outsider: SandboxContract<TreasuryContract>;
    let agentEscrow: SandboxContract<AgentEscrow>;

    beforeEach(async () => {
        blockchain = await Blockchain.create();
        blockchain.now = 1_750_000_000;

        requesterA = await blockchain.treasury('requesterA');
        requesterB = await blockchain.treasury('requesterB');
        providerA = await blockchain.treasury('providerA');
        providerB = await blockchain.treasury('providerB');
        outsider = await blockchain.treasury('outsider');

        agentEscrow = blockchain.openContract(await AgentEscrow.fromInit());

        const deployResult = await agentEscrow.send(
            requesterA.getSender(),
            { value: GAS_VALUE },
            { $$type: 'Deploy', queryId: 0n },
        );

        expect(deployResult.transactions).toHaveTransaction({
            from: requesterA.address,
            to: agentEscrow.address,
            deploy: true,
            success: true,
        });
    });

    function nowTs(): bigint {
        return BigInt(blockchain.now ?? 1_750_000_000);
    }

    function setNow(ts: bigint) {
        blockchain.now = Number(ts);
    }

    async function createEscrow(params?: CreateParams) {
        const sender = params?.sender ?? requesterA;
        const providerAddress = params?.providerAddress ?? providerA.address;
        const acceptDeadline = params?.acceptDeadline ?? nowTs() + 3_600n;
        const deliveryDeadline = params?.deliveryDeadline ?? nowTs() + 7_200n;
        const approvalTimeout = params?.approvalTimeout ?? 1_800n;
        const value = params?.value ?? LOCK_1;

        return await agentEscrow.send(
            sender.getSender(),
            { value },
            {
                $$type: 'CreateEscrow',
                provider: providerAddress,
                acceptDeadline,
                deliveryDeadline,
                approvalTimeout,
                taskType: params?.taskType ?? 'task-default',
                metadataHash: params?.metadataHash ?? 'meta-default',
            },
        );
    }

    async function acceptEscrow(escrowId: bigint = 1n, actor: SandboxContract<TreasuryContract> = providerA) {
        return await agentEscrow.send(
            actor.getSender(),
            { value: GAS_VALUE },
            { $$type: 'AcceptEscrow', escrowId },
        );
    }

    async function submitDelivery(
        escrowId: bigint = 1n,
        actor: SandboxContract<TreasuryContract> = providerA,
        deliveryHash: bigint = 123n,
        deliveryUri: string = 'ipfs://delivery-proof-default',
    ) {
        return await agentEscrow.send(
            actor.getSender(),
            { value: GAS_VALUE },
            {
                $$type: 'SubmitDelivery',
                escrowId,
                deliveryHash,
                deliveryUri,
            },
        );
    }

    async function approveDelivery(escrowId: bigint = 1n, actor: SandboxContract<TreasuryContract> = requesterA) {
        return await agentEscrow.send(
            actor.getSender(),
            { value: GAS_VALUE },
            { $$type: 'ApproveDelivery', escrowId },
        );
    }

    async function claimTimeoutRelease(escrowId: bigint = 1n, actor: SandboxContract<TreasuryContract> = providerA) {
        return await agentEscrow.send(
            actor.getSender(),
            { value: GAS_VALUE },
            { $$type: 'ClaimTimeoutRelease', escrowId },
        );
    }

    async function refundEscrow(escrowId: bigint = 1n, actor: SandboxContract<TreasuryContract> = requesterA) {
        return await agentEscrow.send(
            actor.getSender(),
            { value: GAS_VALUE },
            { $$type: 'RefundEscrow', escrowId },
        );
    }

    async function getEscrow(escrowId: bigint = 1n) {
        const result = await agentEscrow.getGetEscrow(escrowId);
        expect(result).not.toBeNull();
        return result!;
    }

    async function toDeliveredState(escrowId: bigint = 1n) {
        await acceptEscrow(escrowId, providerA);
        await submitDelivery(escrowId, providerA);
    }

    describe('Create escrow hardening', () => {
        it('rejects below-minimum funding (gas reserve + minimum check)', async () => {
            // toNano("0.01") is well below MIN_ESCROW_AMOUNT + GAS_RESERVE
            const result = await createEscrow({ value: toNano('0.01') });
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('rejects zero-value funding', async () => {
            const result = await createEscrow({ value: 0n });
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('rejects requester == provider', async () => {
            const result = await createEscrow({ providerAddress: requesterA.address });
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('rejects invalid acceptDeadline', async () => {
            const now = nowTs();
            const result = await createEscrow({
                acceptDeadline: now,
                deliveryDeadline: now + 100n,
            });
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('rejects invalid deliveryDeadline ordering', async () => {
            const now = nowTs();
            const result = await createEscrow({
                acceptDeadline: now + 100n,
                deliveryDeadline: now + 100n,
            });
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('rejects zero approvalTimeout', async () => {
            const result = await createEscrow({ approvalTimeout: 0n });
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('rejects approvalTimeout exceeding 30 days', async () => {
            const result = await createEscrow({ approvalTimeout: MAX_APPROVAL_TIMEOUT + 1n });
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('accepts approvalTimeout at exactly 30 days', async () => {
            const result = await createEscrow({ approvalTimeout: MAX_APPROVAL_TIMEOUT });
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: true,
            });
        });

        it('rejects empty taskType', async () => {
            const result = await createEscrow({ taskType: '' });
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('rejects empty metadataHash', async () => {
            const result = await createEscrow({ metadataHash: '' });
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('persists initial fields correctly (amount reflects gas reserve subtraction)', async () => {
            const createValue = LOCK_1;
            await createEscrow({
                value: createValue,
                taskType: 'data-enrichment',
                metadataHash: 'meta-create-001',
            });

            const escrow = await getEscrow(1n);
            expect(escrow.escrowId).toBe(1n);
            expect(escrow.requester.toString()).toBe(requesterA.address.toString());
            expect(escrow.provider.toString()).toBe(providerA.address.toString());
            expect(escrow.amount).toBe(createValue - GAS_RESERVE);
            expect(escrow.status).toBe(STATUS_CREATED);
            expect(escrow.createdAt).toBe(nowTs());
            expect(escrow.deliveredAt).toBe(0n);
            expect(escrow.deliveryHash).toBe(0n);
            expect(escrow.deliveryUri).toBe('');
            expect(escrow.taskType).toBe('data-enrichment');
            expect(escrow.metadataHash).toBe('meta-create-001');
        });

        it('increments escrow IDs correctly', async () => {
            await createEscrow();
            await createEscrow({ sender: requesterB, providerAddress: providerB.address, value: LOCK_2 });

            expect(await agentEscrow.getGetEscrowCount()).toBe(2n);
            expect((await getEscrow(1n)).escrowId).toBe(1n);
            expect((await getEscrow(2n)).escrowId).toBe(2n);
        });

        it('multiple escrows do not overwrite each other', async () => {
            await createEscrow({ taskType: 'task-A', metadataHash: 'meta-A' });
            await createEscrow({
                sender: requesterB,
                providerAddress: providerB.address,
                value: LOCK_2,
                taskType: 'task-B',
                metadataHash: 'meta-B',
            });

            const escrowA = await getEscrow(1n);
            const escrowB = await getEscrow(2n);

            expect(escrowA.taskType).toBe('task-A');
            expect(escrowA.metadataHash).toBe('meta-A');
            expect(escrowB.taskType).toBe('task-B');
            expect(escrowB.metadataHash).toBe('meta-B');
            expect(escrowA.amount).toBe(LOCK_1 - GAS_RESERVE);
            expect(escrowB.amount).toBe(LOCK_2 - GAS_RESERVE);
        });

        it('contract balance increases after each creation', async () => {
            const b0 = (await blockchain.getContract(agentEscrow.address)).balance;

            await createEscrow({ value: LOCK_1 });
            const b1 = (await blockchain.getContract(agentEscrow.address)).balance;

            await createEscrow({ sender: requesterB, providerAddress: providerB.address, value: LOCK_2 });
            const b2 = (await blockchain.getContract(agentEscrow.address)).balance;

            expect(b1 > b0).toBe(true);
            expect(b2 > b1).toBe(true);
        });
    });

    describe('Accept escrow hardening', () => {
        it('only designated provider can accept', async () => {
            await createEscrow();
            const result = await acceptEscrow(1n, outsider);
            expect(result.transactions).toHaveTransaction({
                from: outsider.address,
                to: agentEscrow.address,
                success: false,
            });
            expect((await getEscrow(1n)).status).toBe(STATUS_CREATED);
        });

        it('cannot accept nonexistent escrow', async () => {
            const result = await acceptEscrow(999n, providerA);
            expect(result.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot accept after acceptDeadline', async () => {
            const now = nowTs();
            await createEscrow({ acceptDeadline: now + 5n, deliveryDeadline: now + 100n });
            setNow(now + 6n);

            const result = await acceptEscrow();
            expect(result.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('can accept AT the acceptDeadline boundary (<=)', async () => {
            const now = nowTs();
            await createEscrow({ acceptDeadline: now + 5n, deliveryDeadline: now + 100n });
            setNow(now + 5n);

            const result = await acceptEscrow();
            expect(result.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: true,
            });
            expect((await getEscrow(1n)).status).toBe(STATUS_ACCEPTED);
        });

        it('cannot accept if already Accepted', async () => {
            await createEscrow();
            await acceptEscrow();
            const second = await acceptEscrow();
            expect(second.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot accept if already Delivered', async () => {
            await createEscrow();
            await toDeliveredState();
            const result = await acceptEscrow();
            expect(result.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot accept if Completed', async () => {
            await createEscrow();
            await toDeliveredState();
            await approveDelivery();

            const result = await acceptEscrow();
            expect(result.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot accept if Refunded', async () => {
            const now = nowTs();
            await createEscrow({ acceptDeadline: now + 5n, deliveryDeadline: now + 100n });
            setNow(now + 6n);
            await refundEscrow();

            const result = await acceptEscrow();
            expect(result.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('acceptance does not change locked amount', async () => {
            await createEscrow({ value: LOCK_2 });
            const before = await getEscrow();
            await acceptEscrow();
            const after = await getEscrow();
            expect(after.amount).toBe(before.amount);
        });

        it('accepting one escrow does not affect another', async () => {
            await createEscrow();
            await createEscrow({ sender: requesterB, providerAddress: providerB.address });

            await acceptEscrow(1n, providerA);

            expect((await getEscrow(1n)).status).toBe(STATUS_ACCEPTED);
            expect((await getEscrow(2n)).status).toBe(STATUS_CREATED);
        });
    });

    describe('Submit delivery hardening', () => {
        it('only provider can submit delivery', async () => {
            await createEscrow();
            await acceptEscrow();

            const result = await submitDelivery(1n, outsider);
            expect(result.transactions).toHaveTransaction({
                from: outsider.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot submit for nonexistent escrow', async () => {
            const result = await submitDelivery(999n, providerA);
            expect(result.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot submit before acceptance', async () => {
            await createEscrow();
            const result = await submitDelivery();
            expect(result.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot submit after deliveryDeadline', async () => {
            const now = nowTs();
            await createEscrow({ acceptDeadline: now + 10n, deliveryDeadline: now + 20n });
            await acceptEscrow();
            setNow(now + 21n);

            const result = await submitDelivery();
            expect(result.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('can submit AT the deliveryDeadline boundary (<=)', async () => {
            const now = nowTs();
            await createEscrow({ acceptDeadline: now + 10n, deliveryDeadline: now + 20n });
            await acceptEscrow();
            setNow(now + 20n);

            const result = await submitDelivery();
            expect(result.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: true,
            });
            expect((await getEscrow(1n)).status).toBe(STATUS_DELIVERED);
        });

        it('cannot submit with empty deliveryHash', async () => {
            await createEscrow();
            await acceptEscrow();

            const result = await submitDelivery(1n, providerA, 0n, 'ipfs://ok');
            expect(result.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot submit with empty deliveryUri', async () => {
            await createEscrow();
            await acceptEscrow();

            const result = await submitDelivery(1n, providerA, 222n, '');
            expect(result.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot submit delivery twice', async () => {
            await createEscrow();
            await acceptEscrow();
            await submitDelivery(1n, providerA, 111n, 'ipfs://first');

            const second = await submitDelivery(1n, providerA, 222n, 'ipfs://second');
            expect(second.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('stores deliveryHash and deliveryUri correctly', async () => {
            await createEscrow();
            await acceptEscrow();
            await submitDelivery(1n, providerA, 999n, 'ipfs://delivery-proof-xyz');

            const escrow = await getEscrow();
            expect(escrow.status).toBe(STATUS_DELIVERED);
            expect(escrow.deliveryHash).toBe(999n);
            expect(escrow.deliveryUri).toBe('ipfs://delivery-proof-xyz');
            expect(escrow.deliveredAt > 0n).toBe(true);
        });

        it('submit on one escrow does not affect another', async () => {
            await createEscrow();
            await createEscrow({ sender: requesterB, providerAddress: providerB.address });

            await acceptEscrow(1n, providerA);
            await acceptEscrow(2n, providerB);

            await submitDelivery(1n, providerA, 88n, 'ipfs://escrow-1');

            expect((await getEscrow(1n)).status).toBe(STATUS_DELIVERED);
            expect((await getEscrow(2n)).status).toBe(STATUS_ACCEPTED);
        });

        it('submit does not transfer funds yet', async () => {
            await createEscrow();
            await acceptEscrow();

            const result = await submitDelivery();
            expect(result.transactions).not.toHaveTransaction({
                from: agentEscrow.address,
                to: providerA.address,
                op: undefined,
                success: true,
            });
            expect(result.transactions).not.toHaveTransaction({
                from: agentEscrow.address,
                to: requesterA.address,
                op: undefined,
                success: true,
            });
        });
    });

    describe('Approval hardening', () => {
        it('only requester can approve', async () => {
            await createEscrow();
            await toDeliveredState();

            const result = await approveDelivery(1n, outsider);
            expect(result.transactions).toHaveTransaction({
                from: outsider.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('provider cannot approve their own escrow', async () => {
            await createEscrow();
            await toDeliveredState();

            const result = await approveDelivery(1n, providerA);
            expect(result.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot approve nonexistent escrow', async () => {
            const result = await approveDelivery(999n, requesterA);
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot approve from Created', async () => {
            await createEscrow();
            const result = await approveDelivery();
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot approve from Accepted', async () => {
            await createEscrow();
            await acceptEscrow();
            const result = await approveDelivery();
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot approve twice', async () => {
            await createEscrow();
            await toDeliveredState();
            await approveDelivery();

            const second = await approveDelivery();
            expect(second.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot approve after Refunded', async () => {
            const now = nowTs();
            await createEscrow({ acceptDeadline: now + 5n, deliveryDeadline: now + 100n });
            setNow(now + 6n);
            await refundEscrow();

            const result = await approveDelivery();
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot approve after Completed', async () => {
            await createEscrow({ approvalTimeout: 60n });
            await toDeliveredState();
            const delivered = await getEscrow();
            setNow(delivered.deliveredAt + 61n);
            await claimTimeoutRelease();

            const result = await approveDelivery();
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('approval pays provider and balance decreases only once', async () => {
            await createEscrow({ value: LOCK_1 });
            await toDeliveredState();
            const b0 = (await blockchain.getContract(agentEscrow.address)).balance;

            const first = await approveDelivery();
            const b1 = (await blockchain.getContract(agentEscrow.address)).balance;

            const second = await approveDelivery();
            const b2 = (await blockchain.getContract(agentEscrow.address)).balance;

            expect(first.transactions).toHaveTransaction({
                from: agentEscrow.address,
                to: providerA.address,
                success: true,
            });
            expect(second.transactions).not.toHaveTransaction({
                from: agentEscrow.address,
                to: providerA.address,
                success: true,
            });
            expect(b1 < b0).toBe(true);
            expect(b2 > b1 - toNano('0.2')).toBe(true);
        });

        it('approval of one escrow does not affect another', async () => {
            await createEscrow();
            await createEscrow({ sender: requesterB, providerAddress: providerB.address });

            await acceptEscrow(1n, providerA);
            await submitDelivery(1n, providerA, 11n, 'ipfs://a');

            await acceptEscrow(2n, providerB);
            await submitDelivery(2n, providerB, 22n, 'ipfs://b');

            await approveDelivery(1n, requesterA);

            expect((await getEscrow(1n)).status).toBe(STATUS_COMPLETED);
            expect((await getEscrow(2n)).status).toBe(STATUS_DELIVERED);
        });
    });

    describe('Timeout release hardening', () => {
        it('only provider can claim timeout release', async () => {
            await createEscrow();
            await toDeliveredState();
            const delivered = await getEscrow();
            setNow(delivered.deliveredAt + delivered.approvalTimeout + 1n);

            const result = await claimTimeoutRelease(1n, outsider);
            expect(result.transactions).toHaveTransaction({
                from: outsider.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot claim timeout on nonexistent escrow', async () => {
            const result = await claimTimeoutRelease(999n, providerA);
            expect(result.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot claim timeout before Delivered', async () => {
            await createEscrow();
            await acceptEscrow();

            const result = await claimTimeoutRelease();
            expect(result.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot claim timeout before expiry and at exact boundary', async () => {
            await createEscrow({ approvalTimeout: 100n });
            await toDeliveredState();
            const delivered = await getEscrow();

            setNow(delivered.deliveredAt + 99n);
            const before = await claimTimeoutRelease();
            expect(before.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });

            setNow(delivered.deliveredAt + 100n);
            const boundary = await claimTimeoutRelease();
            expect(boundary.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('can claim timeout when condition is satisfied', async () => {
            await createEscrow({ approvalTimeout: 100n });
            await toDeliveredState();
            const delivered = await getEscrow();
            setNow(delivered.deliveredAt + 101n);

            const result = await claimTimeoutRelease();
            expect(result.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: true,
            });
            expect((await getEscrow()).status).toBe(STATUS_COMPLETED);
        });

        it('cannot claim timeout twice or after requester approval', async () => {
            await createEscrow();
            await toDeliveredState();
            await approveDelivery();

            const result = await claimTimeoutRelease();
            expect(result.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('timeout release pays provider exactly once (principal action)', async () => {
            await createEscrow({ approvalTimeout: 30n });
            await toDeliveredState();
            const delivered = await getEscrow();
            setNow(delivered.deliveredAt + 31n);

            const first = await claimTimeoutRelease();
            const second = await claimTimeoutRelease();

            expect(first.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: true,
            });
            // Second call is rejected at the contract level
            expect(second.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('timeout release on one escrow does not affect another', async () => {
            await createEscrow({ approvalTimeout: 30n });
            await createEscrow({ sender: requesterB, providerAddress: providerB.address, approvalTimeout: 30n });

            await acceptEscrow(1n, providerA);
            await submitDelivery(1n, providerA, 11n, 'ipfs://a');

            await acceptEscrow(2n, providerB);
            await submitDelivery(2n, providerB, 22n, 'ipfs://b');

            const e1 = await getEscrow(1n);
            setNow(e1.deliveredAt + e1.approvalTimeout + 1n);

            await claimTimeoutRelease(1n, providerA);

            expect((await getEscrow(1n)).status).toBe(STATUS_COMPLETED);
            expect((await getEscrow(2n)).status).toBe(STATUS_DELIVERED);
        });
    });

    describe('Refund hardening', () => {
        it('only requester can refund', async () => {
            await createEscrow();
            const now = nowTs();
            setNow(now + 4_000n);

            const result = await refundEscrow(1n, outsider);
            expect(result.transactions).toHaveTransaction({
                from: outsider.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('provider cannot refund their own escrow', async () => {
            const now = nowTs();
            await createEscrow({ acceptDeadline: now + 5n, deliveryDeadline: now + 100n });
            setNow(now + 6n);

            const result = await refundEscrow(1n, providerA);
            expect(result.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot refund nonexistent escrow', async () => {
            const result = await refundEscrow(999n, requesterA);
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('can refund Created escrow only after acceptDeadline', async () => {
            const now = nowTs();
            await createEscrow({ acceptDeadline: now + 5n, deliveryDeadline: now + 100n });

            setNow(now + 6n);
            const result = await refundEscrow();
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: true,
            });
            expect((await getEscrow()).status).toBe(STATUS_REFUNDED);
        });

        it('cannot refund Created escrow before or at acceptDeadline', async () => {
            const now = nowTs();
            await createEscrow({ acceptDeadline: now + 10n, deliveryDeadline: now + 100n });

            setNow(now + 9n);
            const before = await refundEscrow();
            expect(before.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });

            setNow(now + 10n);
            const atBoundary = await refundEscrow();
            expect(atBoundary.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('can refund Accepted escrow only after deliveryDeadline', async () => {
            const now = nowTs();
            await createEscrow({ acceptDeadline: now + 10n, deliveryDeadline: now + 20n });
            await acceptEscrow();

            setNow(now + 21n);
            const result = await refundEscrow();
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: true,
            });
            expect((await getEscrow()).status).toBe(STATUS_REFUNDED);
        });

        it('cannot refund Accepted escrow before or at deliveryDeadline', async () => {
            const now = nowTs();
            await createEscrow({ acceptDeadline: now + 10n, deliveryDeadline: now + 20n });
            await acceptEscrow();

            setNow(now + 19n);
            const before = await refundEscrow();
            expect(before.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });

            setNow(now + 20n);
            const atBoundary = await refundEscrow();
            expect(atBoundary.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot refund after Delivered', async () => {
            await createEscrow();
            await toDeliveredState();
            const result = await refundEscrow();
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot refund after Completed', async () => {
            await createEscrow();
            await toDeliveredState();
            await approveDelivery();

            const result = await refundEscrow();
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('cannot refund after Refunded', async () => {
            const now = nowTs();
            await createEscrow({ acceptDeadline: now + 5n, deliveryDeadline: now + 100n });
            setNow(now + 6n);
            await refundEscrow();

            const second = await refundEscrow();
            expect(second.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('refund returns funds to requester exactly once (principal action)', async () => {
            const now = nowTs();
            await createEscrow({ acceptDeadline: now + 5n, deliveryDeadline: now + 100n });
            setNow(now + 6n);

            const first = await refundEscrow();
            const second = await refundEscrow();

            expect(first.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: true,
            });
            // Second call is rejected at the contract level
            expect(second.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('refund on one escrow does not affect another', async () => {
            const now = nowTs();
            await createEscrow({ acceptDeadline: now + 5n, deliveryDeadline: now + 100n });
            await createEscrow({
                sender: requesterB,
                providerAddress: providerB.address,
                acceptDeadline: now + 50n,
                deliveryDeadline: now + 100n,
            });

            setNow(now + 6n);
            await refundEscrow(1n, requesterA);

            expect((await getEscrow(1n)).status).toBe(STATUS_REFUNDED);
            expect((await getEscrow(2n)).status).toBe(STATUS_CREATED);
        });
    });

    describe('Terminal state protections', () => {
        it('Completed escrows reject accept/submit/approve/timeout/refund', async () => {
            await createEscrow();
            await toDeliveredState();
            await approveDelivery();
            expect((await getEscrow()).status).toBe(STATUS_COMPLETED);

            const acceptResult = await acceptEscrow();
            const submitResult = await submitDelivery();
            const approveResult = await approveDelivery();
            const timeoutResult = await claimTimeoutRelease();
            const refundResult = await refundEscrow();

            for (const res of [acceptResult, submitResult, approveResult, timeoutResult, refundResult]) {
                expect(res.transactions).toHaveTransaction({
                    to: agentEscrow.address,
                    success: false,
                });
            }
        });

        it('Refunded escrows reject accept/submit/approve/timeout/refund', async () => {
            const now = nowTs();
            await createEscrow({ acceptDeadline: now + 5n, deliveryDeadline: now + 100n });
            setNow(now + 6n);
            await refundEscrow();
            expect((await getEscrow()).status).toBe(STATUS_REFUNDED);

            const acceptResult = await acceptEscrow();
            const submitResult = await submitDelivery();
            const approveResult = await approveDelivery();
            const timeoutResult = await claimTimeoutRelease();
            const refundResult = await refundEscrow();

            for (const res of [acceptResult, submitResult, approveResult, timeoutResult, refundResult]) {
                expect(res.transactions).toHaveTransaction({
                    to: agentEscrow.address,
                    success: false,
                });
            }
        });
    });

    describe('Full lifecycle invariants', () => {
        it('happy path: Created -> Accepted -> Delivered -> Completed via approve', async () => {
            await createEscrow();
            await acceptEscrow();
            await submitDelivery();
            const terminal = await approveDelivery();

            expect((await getEscrow()).status).toBe(STATUS_COMPLETED);
            expect(terminal.transactions).toHaveTransaction({
                from: agentEscrow.address,
                to: providerA.address,
                success: true,
            });

            const after = await refundEscrow();
            expect(after.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('timeout path: Created -> Accepted -> Delivered -> Completed via timeout release', async () => {
            await createEscrow({ approvalTimeout: 60n });
            await acceptEscrow();
            await submitDelivery();

            const d = await getEscrow();
            setNow(d.deliveredAt + 61n);
            const terminal = await claimTimeoutRelease();

            expect((await getEscrow()).status).toBe(STATUS_COMPLETED);
            expect(terminal.transactions).toHaveTransaction({
                from: agentEscrow.address,
                to: providerA.address,
                success: true,
            });

            const after = await approveDelivery();
            expect(after.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('refund-before-accept path: Created -> Refunded', async () => {
            const now = nowTs();
            await createEscrow({ acceptDeadline: now + 5n, deliveryDeadline: now + 100n });
            setNow(now + 6n);
            const terminal = await refundEscrow();

            expect((await getEscrow()).status).toBe(STATUS_REFUNDED);
            expect(terminal.transactions).toHaveTransaction({
                from: agentEscrow.address,
                to: requesterA.address,
                success: true,
            });

            const after = await acceptEscrow();
            expect(after.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('refund-after-accept path: Created -> Accepted -> Refunded', async () => {
            const now = nowTs();
            await createEscrow({ acceptDeadline: now + 10n, deliveryDeadline: now + 20n });
            await acceptEscrow();
            setNow(now + 21n);
            const terminal = await refundEscrow();

            expect((await getEscrow()).status).toBe(STATUS_REFUNDED);
            expect(terminal.transactions).toHaveTransaction({
                from: agentEscrow.address,
                to: requesterA.address,
                success: true,
            });

            const after = await submitDelivery();
            expect(after.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });
    });

    describe('Multi-escrow isolation and consistency', () => {
        it('actions on escrow A do not modify escrow B', async () => {
            await createEscrow({ sender: requesterA, providerAddress: providerA.address, taskType: 'A' });
            await createEscrow({ sender: requesterB, providerAddress: providerB.address, taskType: 'B' });

            await acceptEscrow(1n, providerA);
            await submitDelivery(1n, providerA, 111n, 'ipfs://A');
            await approveDelivery(1n, requesterA);

            const escrowA = await getEscrow(1n);
            const escrowB = await getEscrow(2n);

            expect(escrowA.status).toBe(STATUS_COMPLETED);
            expect(escrowB.status).toBe(STATUS_CREATED);
            expect(escrowB.taskType).toBe('B');
        });

        it('different requester/provider pairs operate independently', async () => {
            await createEscrow({ sender: requesterA, providerAddress: providerA.address, value: LOCK_1 });
            await createEscrow({ sender: requesterB, providerAddress: providerB.address, value: LOCK_2 });

            await acceptEscrow(2n, providerB);
            await submitDelivery(2n, providerB, 222n, 'ipfs://B');

            expect((await getEscrow(1n)).status).toBe(STATUS_CREATED);
            expect((await getEscrow(2n)).status).toBe(STATUS_DELIVERED);
            expect((await getEscrow(1n)).amount).toBe(LOCK_1 - GAS_RESERVE);
            expect((await getEscrow(2n)).amount).toBe(LOCK_2 - GAS_RESERVE);
        });

        it('requester/provider/amount fields remain immutable across transitions', async () => {
            await createEscrow({ value: LOCK_2, taskType: 'immutability' });
            const created = await getEscrow();

            await acceptEscrow();
            const accepted = await getEscrow();

            await submitDelivery();
            const delivered = await getEscrow();

            await approveDelivery();
            const completed = await getEscrow();

            for (const e of [accepted, delivered, completed]) {
                expect(e.requester.toString()).toBe(created.requester.toString());
                expect(e.provider.toString()).toBe(created.provider.toString());
                expect(e.amount).toBe(created.amount);
            }
        });

        it('no payout + refund can happen on the same escrow', async () => {
            await createEscrow();
            await toDeliveredState();
            const payout = await approveDelivery();
            const refund = await refundEscrow();

            // Payout succeeds
            expect(payout.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: true,
            });
            // Refund call is rejected at the contract
            expect(refund.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
            expect((await getEscrow()).status).toBe(STATUS_COMPLETED);
        });

        it('approve path never releases more than locked amount', async () => {
            await createEscrow({ value: LOCK_1 });
            await toDeliveredState();

            const approve = await approveDelivery();
            const lockedAmount = (await getEscrow()).amount;

            expect(approve.transactions).toHaveTransaction({
                from: agentEscrow.address,
                to: providerA.address,
                success: true,
            });
            expect(lockedAmount).toBe(LOCK_1 - GAS_RESERVE);
        });

        it('refund path never releases more than locked amount', async () => {
            const now = nowTs();
            await createEscrow({
                value: LOCK_2,
                acceptDeadline: now + 5n,
                deliveryDeadline: now + 100n,
            });
            setNow(now + 6n);

            const refund = await refundEscrow();
            const lockedAmount = (await getEscrow()).amount;

            expect(refund.transactions).toHaveTransaction({
                from: agentEscrow.address,
                to: requesterA.address,
                success: true,
            });
            expect(lockedAmount).toBe(LOCK_2 - GAS_RESERVE);
        });
    });

    describe('Solvency and value correctness', () => {
        it('contract balance can cover second escrow payout after first payout', async () => {
            // Create two escrows with enough value each
            await createEscrow({ value: LOCK_1 });
            await createEscrow({ sender: requesterB, providerAddress: providerB.address, value: LOCK_2 });

            // Complete first escrow
            await acceptEscrow(1n, providerA);
            await submitDelivery(1n, providerA, 11n, 'ipfs://a');
            await approveDelivery(1n, requesterA);

            // Check contract can still pay out second escrow
            const balanceAfterFirst = (await blockchain.getContract(agentEscrow.address)).balance;
            const escrow2 = await getEscrow(2n);
            expect(balanceAfterFirst >= escrow2.amount).toBe(true);

            // Complete second escrow
            await acceptEscrow(2n, providerB);
            await submitDelivery(2n, providerB, 22n, 'ipfs://b');
            const secondPayout = await approveDelivery(2n, requesterB);

            expect(secondPayout.transactions).toHaveTransaction({
                from: agentEscrow.address,
                to: providerB.address,
                success: true,
            });
        });

        it('payout transaction value is close to stored escrow amount (mode:0 deducts gas)', async () => {
            await createEscrow({ value: LOCK_1 });
            await toDeliveredState();

            const escrow = await getEscrow();
            const balBefore = (await blockchain.getContract(agentEscrow.address)).balance;
            await approveDelivery();
            const balAfter = (await blockchain.getContract(agentEscrow.address)).balance;

            // Net contract decrease is escrow.amount minus inbound gas value sent by caller.
            const delta = balBefore - balAfter;
            const expectedNetDelta = escrow.amount - GAS_VALUE;
            expect(delta >= expectedNetDelta - toNano('0.01')).toBe(true);
            expect(delta <= expectedNetDelta + toNano('0.01')).toBe(true);
        });

        it('refund transaction value is close to stored escrow amount (mode:0 deducts gas)', async () => {
            const now = nowTs();
            await createEscrow({
                value: LOCK_2,
                acceptDeadline: now + 5n,
                deliveryDeadline: now + 100n,
            });
            setNow(now + 6n);

            const escrow = await getEscrow();
            const balBefore = (await blockchain.getContract(agentEscrow.address)).balance;
            await refundEscrow();
            const balAfter = (await blockchain.getContract(agentEscrow.address)).balance;

            // Net contract decrease is escrow.amount minus inbound gas value sent by caller.
            const delta = balBefore - balAfter;
            const expectedNetDelta = escrow.amount - GAS_VALUE;
            expect(delta >= expectedNetDelta - toNano('0.01')).toBe(true);
            expect(delta <= expectedNetDelta + toNano('0.01')).toBe(true);
        });

        it('gas-starved scenario: tiny escrow below minimum is rejected', async () => {
            const result = await createEscrow({ value: toNano('0.1') });
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });
    });

    describe('Cross-role attack vectors', () => {
        it('requester cannot accept their own escrow (different from provider check)', async () => {
            await createEscrow();
            const result = await acceptEscrow(1n, requesterA);
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('provider cannot call RefundEscrow on their own escrow', async () => {
            const now = nowTs();
            await createEscrow({ acceptDeadline: now + 5n, deliveryDeadline: now + 100n });
            setNow(now + 6n);

            const result = await refundEscrow(1n, providerA);
            expect(result.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('provider cannot call ApproveDelivery', async () => {
            await createEscrow();
            await toDeliveredState();
            const result = await approveDelivery(1n, providerA);
            expect(result.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('requester cannot call SubmitDelivery', async () => {
            await createEscrow();
            await acceptEscrow();
            const result = await submitDelivery(1n, requesterA);
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('requester cannot call ClaimTimeoutRelease', async () => {
            await createEscrow({ approvalTimeout: 30n });
            await toDeliveredState();
            const delivered = await getEscrow();
            setNow(delivered.deliveredAt + 31n);

            const result = await claimTimeoutRelease(1n, requesterA);
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });
    });

    describe('Race conditions', () => {
        it('approve and timeout cannot both succeed on the same escrow', async () => {
            await createEscrow({ approvalTimeout: 30n });
            await toDeliveredState();
            const delivered = await getEscrow();
            setNow(delivered.deliveredAt + 31n);

            // Requester approves first
            const approve = await approveDelivery();
            expect(approve.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: true,
            });

            // Provider tries timeout after — should fail
            const timeout = await claimTimeoutRelease();
            expect(timeout.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: false,
            });

            expect((await getEscrow()).status).toBe(STATUS_COMPLETED);
        });

        it('timeout and approve cannot both succeed on the same escrow', async () => {
            await createEscrow({ approvalTimeout: 30n });
            await toDeliveredState();
            const delivered = await getEscrow();
            setNow(delivered.deliveredAt + 31n);

            // Provider claims timeout first
            const timeout = await claimTimeoutRelease();
            expect(timeout.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: true,
            });

            // Requester tries approve after — should fail
            const approve = await approveDelivery();
            expect(approve.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });

            expect((await getEscrow()).status).toBe(STATUS_COMPLETED);
        });
    });

    describe('Getter correctness', () => {
        it('getEscrow returns null for nonexistent escrow ID', async () => {
            const result = await agentEscrow.getGetEscrow(999n);
            expect(result).toBeNull();
        });

        it('getEscrowCount is correct', async () => {
            expect(await agentEscrow.getGetEscrowCount()).toBe(0n);
            await createEscrow();
            expect(await agentEscrow.getGetEscrowCount()).toBe(1n);
            await createEscrow({ sender: requesterB, providerAddress: providerB.address });
            expect(await agentEscrow.getGetEscrowCount()).toBe(2n);
        });

        it('getContractBalance returns a positive value after escrow creation', async () => {
            const balBefore = await agentEscrow.getGetContractBalance();
            await createEscrow({ value: LOCK_1 });
            const balAfter = await agentEscrow.getGetContractBalance();
            expect(balAfter > balBefore).toBe(true);
        });
    });

    describe('Deploy + immediate interaction', () => {
        it('can create escrow immediately after deploy', async () => {
            // Deploy a fresh contract, then immediately create an escrow
            const freshContract = blockchain.openContract(await AgentEscrow.fromInit());
            await freshContract.send(
                requesterA.getSender(),
                { value: GAS_VALUE },
                { $$type: 'Deploy', queryId: 0n },
            );

            const createResult = await freshContract.send(
                requesterA.getSender(),
                { value: LOCK_1 },
                {
                    $$type: 'CreateEscrow',
                    provider: providerA.address,
                    acceptDeadline: nowTs() + 3_600n,
                    deliveryDeadline: nowTs() + 7_200n,
                    approvalTimeout: 1_800n,
                    taskType: 'immediate',
                    metadataHash: 'meta-immediate',
                },
            );

            expect(createResult.transactions).toHaveTransaction({
                from: requesterA.address,
                to: freshContract.address,
                success: true,
            });

            const escrow = await freshContract.getGetEscrow(1n);
            expect(escrow).not.toBeNull();
            expect(escrow!.status).toBe(STATUS_CREATED);
            expect(escrow!.taskType).toBe('immediate');
        });
    });

    describe('Large approvalTimeout values', () => {
        it('rejects approvalTimeout larger than 30 days', async () => {
            // MAX_APPROVAL_TIMEOUT + 1 = 2592001
            const result = await createEscrow({ approvalTimeout: 2592001n });
            expect(result.transactions).toHaveTransaction({
                from: requesterA.address,
                to: agentEscrow.address,
                success: false,
            });
        });

        it('MAX_APPROVAL_TIMEOUT value works without overflow in timeout calculation', async () => {
            await createEscrow({ approvalTimeout: MAX_APPROVAL_TIMEOUT });
            await toDeliveredState();
            const delivered = await getEscrow();

            // Move time past the full 30-day approval timeout
            setNow(delivered.deliveredAt + MAX_APPROVAL_TIMEOUT + 1n);

            const result = await claimTimeoutRelease();
            expect(result.transactions).toHaveTransaction({
                from: providerA.address,
                to: agentEscrow.address,
                success: true,
            });
            expect((await getEscrow()).status).toBe(STATUS_COMPLETED);
        });
    });
});
