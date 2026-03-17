import { Blockchain, type SandboxContract, type TreasuryContract } from '@ton/sandbox';
import { Cell, packExtraCurrencyDict, toNano, type Address, type Sender } from '@ton/core';
import { AgentEscrow } from '../../build/AgentEscrow/AgentEscrow_AgentEscrow';
import { EscrowStatus, createAgentEscrowSdk, type AgentEscrowSdk } from '../src';
import '@ton/test-utils';

const DEPLOY_GAS = toNano('0.05');
const LOCK_AMOUNT = toNano('1');
const ACTION_GAS = toNano('0.05');
const START_UNIX = 1_800_000_000;

type CreateEscrowOptions = {
    acceptOffsetSec?: bigint;
    deliveryOffsetSec?: bigint;
};

describe('AgentEscrowSdk lifecycle integration', () => {
    let blockchain: Blockchain;
    let requesterWallet: SandboxContract<TreasuryContract>;
    let providerWallet: SandboxContract<TreasuryContract>;
    let outsiderWallet: SandboxContract<TreasuryContract>;
    let readSdk: AgentEscrowSdk;
    let requesterSdk: AgentEscrowSdk;
    let providerSdk: AgentEscrowSdk;
    let outsiderSdk: AgentEscrowSdk;

    beforeEach(async () => {
        blockchain = await Blockchain.create();
        blockchain.now = START_UNIX;

        requesterWallet = await blockchain.treasury('sdk-requester');
        providerWallet = await blockchain.treasury('sdk-provider');
        outsiderWallet = await blockchain.treasury('sdk-outsider');

        const contract = blockchain.openContract(await AgentEscrow.fromInit());
        await contract.send(
            requesterWallet.getSender(),
            { value: DEPLOY_GAS },
            { $$type: 'Deploy', queryId: 0n },
        );

        const baseSdk = createAgentEscrowSdk({
            network: 'testnet',
            contractProvider: blockchain.provider(contract.address),
            address: contract.address,
            defaultSendValue: ACTION_GAS,
        });

        const requesterSender = createSdkSender(requesterWallet.address);
        const providerSender = createSdkSender(providerWallet.address);
        const outsiderSender = createSdkSender(outsiderWallet.address);

        readSdk = baseSdk;
        requesterSdk = baseSdk.withSender(requesterSender);
        providerSdk = baseSdk.withSender(providerSender);
        outsiderSdk = baseSdk.withSender(outsiderSender);
    });

    function nowTs(): bigint {
        return BigInt(blockchain.now ?? START_UNIX);
    }

    function setNow(ts: bigint) {
        blockchain.now = Number(ts);
    }

    function createSdkSender(address: Address): Sender {
        return {
            address,
            send: async (args) => {
                await blockchain.sendMessage({
                    info: {
                        type: 'internal',
                        ihrDisabled: true,
                        ihrFee: 0n,
                        bounce: args.bounce ?? true,
                        bounced: false,
                        src: address,
                        dest: args.to,
                        value: {
                            coins: args.value,
                            other: args.extracurrency ? packExtraCurrencyDict(args.extracurrency) : undefined,
                        },
                        forwardFee: 0n,
                        createdAt: 0,
                        createdLt: 0n,
                    },
                    init: args.init,
                    body: args.body ?? new Cell(),
                });
            },
        };
    }

    async function waitForEscrowCountIncrease(beforeCount: bigint): Promise<bigint> {
        let lastCount = beforeCount;
        for (let attempt = 0; attempt < 10; attempt++) {
            const currentCount = await readSdk.getEscrowCount();
            lastCount = currentCount;
            if (currentCount > beforeCount) {
                return currentCount;
            }
            await new Promise((resolve) => setTimeout(resolve, 5));
        }

        throw new Error(
            `Escrow count did not increase after createEscrow (before=${beforeCount.toString()}, last=${lastCount.toString()})`,
        );
    }

    async function createEscrow(options?: CreateEscrowOptions): Promise<{
        escrowId: bigint;
        acceptDeadline: bigint;
        deliveryDeadline: bigint;
    }> {
        const acceptOffsetSec = options?.acceptOffsetSec ?? 300n;
        const deliveryOffsetSec = options?.deliveryOffsetSec ?? 900n;
        const acceptDeadline = nowTs() + acceptOffsetSec;
        const deliveryDeadline = nowTs() + deliveryOffsetSec;
        const countBefore = await readSdk.getEscrowCount();

        const createResult = await requesterSdk.createEscrow({
            providerAddress: providerWallet.address,
            amount: LOCK_AMOUNT,
            acceptDeadline,
            deliveryDeadline,
            approvalTimeout: 300n,
            taskType: 'sdk-lifecycle-integration',
            metadataHash: `sdk-lifecycle-${nowTs().toString()}`,
        });
        const countAfter = await waitForEscrowCountIncrease(countBefore);
        const escrowId =
            createResult.escrowId !== undefined &&
            createResult.escrowId > countBefore &&
            createResult.escrowId <= countAfter
                ? createResult.escrowId
                : countAfter;
        return {
            escrowId,
            acceptDeadline,
            deliveryDeadline,
        };
    }

    async function expectStatus(escrowId: bigint, status: EscrowStatus) {
        await expect(readSdk.getEscrowStatus({ escrowId })).resolves.toBe(status);
    }

    async function toDeliveredState(): Promise<bigint> {
        const { escrowId } = await createEscrow();
        await providerSdk.acceptEscrow({ escrowId });
        await providerSdk.submitDelivery({
            escrowId,
            deliveryHash: 123n,
            deliveryUri: 'ipfs://sdk-delivery',
        });
        await expectStatus(escrowId, EscrowStatus.Delivered);
        return escrowId;
    }

    it('happy path lifecycle reaches Completed', async () => {
        const { escrowId } = await createEscrow();
        await expectStatus(escrowId, EscrowStatus.Created);

        await providerSdk.acceptEscrow({ escrowId });
        await expectStatus(escrowId, EscrowStatus.Accepted);

        await providerSdk.submitDelivery({
            escrowId,
            deliveryHash: 111n,
            deliveryUri: 'ipfs://sdk-happy',
        });
        await expectStatus(escrowId, EscrowStatus.Delivered);

        await requesterSdk.approveDelivery({ escrowId });
        await expectStatus(escrowId, EscrowStatus.Completed);
    });

    it('requester cannot accept', async () => {
        const { escrowId } = await createEscrow();
        await requesterSdk.acceptEscrow({ escrowId });
        await expectStatus(escrowId, EscrowStatus.Created);
    });

    it('provider cannot finalize', async () => {
        const escrowId = await toDeliveredState();
        await providerSdk.approveDelivery({ escrowId });
        await expectStatus(escrowId, EscrowStatus.Delivered);
    });

    it('submit before accept fails', async () => {
        const { escrowId } = await createEscrow();
        await providerSdk.submitDelivery({
            escrowId,
            deliveryHash: 222n,
            deliveryUri: 'ipfs://sdk-submit-before-accept',
        });
        await expectStatus(escrowId, EscrowStatus.Created);
    });

    it('finalize before delivery fails', async () => {
        const { escrowId } = await createEscrow();
        await providerSdk.acceptEscrow({ escrowId });
        await requesterSdk.approveDelivery({ escrowId });
        await expectStatus(escrowId, EscrowStatus.Accepted);
    });

    it('accept after deadline fails', async () => {
        const { escrowId, acceptDeadline } = await createEscrow({
            acceptOffsetSec: 2n,
            deliveryOffsetSec: 60n,
        });
        setNow(acceptDeadline + 1n);
        await providerSdk.acceptEscrow({ escrowId });
        await expectStatus(escrowId, EscrowStatus.Created);
    });

    it('submit after delivery deadline fails', async () => {
        const { escrowId, deliveryDeadline } = await createEscrow({
            acceptOffsetSec: 30n,
            deliveryOffsetSec: 35n,
        });
        await providerSdk.acceptEscrow({ escrowId });
        setNow(deliveryDeadline + 1n);
        await providerSdk.submitDelivery({
            escrowId,
            deliveryHash: 333n,
            deliveryUri: 'ipfs://sdk-submit-after-deadline',
        });
        await expectStatus(escrowId, EscrowStatus.Accepted);
    });

    it('double accept fails', async () => {
        const { escrowId } = await createEscrow();
        await providerSdk.acceptEscrow({ escrowId });
        await expectStatus(escrowId, EscrowStatus.Accepted);

        await providerSdk.acceptEscrow({ escrowId });
        await expectStatus(escrowId, EscrowStatus.Accepted);
    });

    it('double finalize fails', async () => {
        const escrowId = await toDeliveredState();
        await requesterSdk.approveDelivery({ escrowId });
        await expectStatus(escrowId, EscrowStatus.Completed);

        await requesterSdk.approveDelivery({ escrowId });
        await expectStatus(escrowId, EscrowStatus.Completed);
    });

    it('invalid escrowId fails with SDK validation', async () => {
        await expect(providerSdk.acceptEscrow({ escrowId: 0n })).rejects.toMatchObject({
            code: 'INVALID_ESCROW_ID',
        });
        await expect(outsiderSdk.getEscrowStatus({ escrowId: 0n })).rejects.toMatchObject({
            code: 'INVALID_ESCROW_ID',
        });
    });
});
