import "@stdlib/deploy";

// Escrow status enum.
const STATUS_CREATED: Int = 0;
const STATUS_ACCEPTED: Int = 1;
const STATUS_DELIVERED: Int = 2;
const STATUS_COMPLETED: Int = 3;
const STATUS_REFUNDED: Int = 4;
// STATUS_DISPUTED (5) intentionally removed — reserved for future dispute system.

const MAX_UINT64: Int = 18446744073709551615;

// Gas reserve subtracted from the incoming value so that the stored amount
// reflects what can actually be sent back. Prevents the solvency bug where
// gas consumption during CreateEscrow makes the stored amount unreachable.
const GAS_RESERVE: Int = ton("0.05");

// Minimum escrow amount after gas reserve — prevents griefing with dust escrows.
const MIN_ESCROW_AMOUNT: Int = ton("0.1");

// Maximum approval timeout — 30 days in seconds.
const MAX_APPROVAL_TIMEOUT: Int = 2592000;

struct Escrow {
    escrowId: Int as uint64;
    requester: Address;
    provider: Address;
    amount: Int as coins;
    status: Int as uint8;
    createdAt: Int as uint64;
    deliveredAt: Int as uint64;
    acceptDeadline: Int as uint64;
    deliveryDeadline: Int as uint64;
    approvalTimeout: Int as uint32;
    deliveryHash: Int as uint256;
    deliveryUri: String;
    taskType: String;
    metadataHash: String;
}

message CreateEscrow {
    provider: Address;
    acceptDeadline: Int as uint64;
    deliveryDeadline: Int as uint64;
    approvalTimeout: Int as uint32;
    taskType: String;
    metadataHash: String;
}

message AcceptEscrow {
    escrowId: Int as uint64;
}

message SubmitDelivery {
    escrowId: Int as uint64;
    deliveryHash: Int as uint256;
    deliveryUri: String;
}

message ApproveDelivery {
    escrowId: Int as uint64;
}

message ClaimTimeoutRelease {
    escrowId: Int as uint64;
}

message RefundEscrow {
    escrowId: Int as uint64;
}

// Internal message types used as send() bodies so that bounced messages
// carry the escrowId back for state recovery.
message PayoutTransfer {
    escrowId: Int as uint64;
}

message RefundTransfer {
    escrowId: Int as uint64;
    originalStatus: Int as uint8;
}

contract AgentEscrow with Deployable {
    nextEscrowId: Int as uint64;
    escrows: map<Int as uint64, Escrow>;

    init() {
        self.nextEscrowId = 1;
    }

    receive(msg: CreateEscrow) {
        let requester = sender();
        let nowTs = now();
        let lockedAmount = context().value - GAS_RESERVE;

        // Core creation validations.
        require(lockedAmount >= MIN_ESCROW_AMOUNT, "Below minimum escrow amount");
        require(msg.provider != requester, "Requester and provider must differ");
        require(msg.acceptDeadline > nowTs, "acceptDeadline must be in the future");
        require(msg.deliveryDeadline > msg.acceptDeadline, "deliveryDeadline must be after acceptDeadline");
        require(msg.approvalTimeout > 0, "approvalTimeout must be > 0");
        require(msg.approvalTimeout <= MAX_APPROVAL_TIMEOUT, "approvalTimeout exceeds 30 days");
        require(self.nextEscrowId < MAX_UINT64, "Escrow ID overflow");
        require(msg.taskType != "", "taskType must be non-empty");
        require(msg.metadataHash != "", "metadataHash must be non-empty");

        let escrowId = self.nextEscrowId;
        self.nextEscrowId = escrowId + 1;

        self.escrows.set(escrowId, Escrow{
            escrowId: escrowId,
            requester: requester,
            provider: msg.provider,
            amount: lockedAmount,
            status: STATUS_CREATED,
            createdAt: nowTs,
            deliveredAt: 0,
            acceptDeadline: msg.acceptDeadline,
            deliveryDeadline: msg.deliveryDeadline,
            approvalTimeout: msg.approvalTimeout,
            deliveryHash: 0,
            deliveryUri: "",
            taskType: msg.taskType,
            metadataHash: msg.metadataHash
        });
    }

    receive(msg: AcceptEscrow) {
        let escrowOpt = self.escrows.get(msg.escrowId);
        require(escrowOpt != null, "Escrow not found");
        let escrow = escrowOpt!!;

        require(sender() == escrow.provider, "Only provider can accept");
        require(escrow.status == STATUS_CREATED, "Escrow not in Created state");
        require(now() <= escrow.acceptDeadline, "acceptDeadline passed");

        self.escrows.set(msg.escrowId, Escrow{
            escrowId: escrow.escrowId,
            requester: escrow.requester,
            provider: escrow.provider,
            amount: escrow.amount,
            status: STATUS_ACCEPTED,
            createdAt: escrow.createdAt,
            deliveredAt: escrow.deliveredAt,
            acceptDeadline: escrow.acceptDeadline,
            deliveryDeadline: escrow.deliveryDeadline,
            approvalTimeout: escrow.approvalTimeout,
            deliveryHash: escrow.deliveryHash,
            deliveryUri: escrow.deliveryUri,
            taskType: escrow.taskType,
            metadataHash: escrow.metadataHash
        });
    }

    receive(msg: SubmitDelivery) {
        let escrowOpt = self.escrows.get(msg.escrowId);
        require(escrowOpt != null, "Escrow not found");
        let escrow = escrowOpt!!;

        require(sender() == escrow.provider, "Only provider can submit delivery");
        require(escrow.status == STATUS_ACCEPTED, "Escrow not in Accepted state");
        require(now() <= escrow.deliveryDeadline, "deliveryDeadline passed");
        require(msg.deliveryHash > 0, "deliveryHash must be > 0");
        require(msg.deliveryUri != "", "deliveryUri must be non-empty");

        self.escrows.set(msg.escrowId, Escrow{
            escrowId: escrow.escrowId,
            requester: escrow.requester,
            provider: escrow.provider,
            amount: escrow.amount,
            status: STATUS_DELIVERED,
            createdAt: escrow.createdAt,
            deliveredAt: now(),
            acceptDeadline: escrow.acceptDeadline,
            deliveryDeadline: escrow.deliveryDeadline,
            approvalTimeout: escrow.approvalTimeout,
            deliveryHash: msg.deliveryHash,
            deliveryUri: msg.deliveryUri,
            taskType: escrow.taskType,
            metadataHash: escrow.metadataHash
        });
    }

    receive(msg: ApproveDelivery) {
        let escrowOpt = self.escrows.get(msg.escrowId);
        require(escrowOpt != null, "Escrow not found");
        let escrow = escrowOpt!!;

        require(sender() == escrow.requester, "Only requester can approve");
        require(escrow.status == STATUS_DELIVERED, "Escrow not in Delivered state");

        self.escrows.set(msg.escrowId, Escrow{
            escrowId: escrow.escrowId,
            requester: escrow.requester,
            provider: escrow.provider,
            amount: escrow.amount,
            status: STATUS_COMPLETED,
            createdAt: escrow.createdAt,
            deliveredAt: escrow.deliveredAt,
            acceptDeadline: escrow.acceptDeadline,
            deliveryDeadline: escrow.deliveryDeadline,
            approvalTimeout: escrow.approvalTimeout,
            deliveryHash: escrow.deliveryHash,
            deliveryUri: escrow.deliveryUri,
            taskType: escrow.taskType,
            metadataHash: escrow.metadataHash
        });

        send(SendParameters{
            to: escrow.provider,
            value: escrow.amount,
            mode: 0,
            bounce: true,
            body: PayoutTransfer{escrowId: msg.escrowId}.toCell()
        });
    }

    receive(msg: ClaimTimeoutRelease) {
        let escrowOpt = self.escrows.get(msg.escrowId);
        require(escrowOpt != null, "Escrow not found");
        let escrow = escrowOpt!!;

        require(sender() == escrow.provider, "Only provider can claim timeout release");
        require(escrow.status == STATUS_DELIVERED, "Escrow not in Delivered state");
        require(now() > escrow.deliveredAt + escrow.approvalTimeout, "Approval timeout not reached");

        self.escrows.set(msg.escrowId, Escrow{
            escrowId: escrow.escrowId,
            requester: escrow.requester,
            provider: escrow.provider,
            amount: escrow.amount,
            status: STATUS_COMPLETED,
            createdAt: escrow.createdAt,
            deliveredAt: escrow.deliveredAt,
            acceptDeadline: escrow.acceptDeadline,
            deliveryDeadline: escrow.deliveryDeadline,
            approvalTimeout: escrow.approvalTimeout,
            deliveryHash: escrow.deliveryHash,
            deliveryUri: escrow.deliveryUri,
            taskType: escrow.taskType,
            metadataHash: escrow.metadataHash
        });

        send(SendParameters{
            to: escrow.provider,
            value: escrow.amount,
            mode: 0,
            bounce: true,
            body: PayoutTransfer{escrowId: msg.escrowId}.toCell()
        });
    }

    receive(msg: RefundEscrow) {
        let escrowOpt = self.escrows.get(msg.escrowId);
        require(escrowOpt != null, "Escrow not found");
        let escrow = escrowOpt!!;

        require(sender() == escrow.requester, "Only requester can refund");

        let originalStatus = escrow.status;

        if (escrow.status == STATUS_CREATED) {
            require(now() > escrow.acceptDeadline, "acceptDeadline not passed");
        } else if (escrow.status == STATUS_ACCEPTED) {
            require(now() > escrow.deliveryDeadline, "deliveryDeadline not passed");
        } else {
            require(false, "Refund not allowed in current state");
        }

        self.escrows.set(msg.escrowId, Escrow{
            escrowId: escrow.escrowId,
            requester: escrow.requester,
            provider: escrow.provider,
            amount: escrow.amount,
            status: STATUS_REFUNDED,
            createdAt: escrow.createdAt,
            deliveredAt: escrow.deliveredAt,
            acceptDeadline: escrow.acceptDeadline,
            deliveryDeadline: escrow.deliveryDeadline,
            approvalTimeout: escrow.approvalTimeout,
            deliveryHash: escrow.deliveryHash,
            deliveryUri: escrow.deliveryUri,
            taskType: escrow.taskType,
            metadataHash: escrow.metadataHash
        });

        send(SendParameters{
            to: escrow.requester,
            value: escrow.amount,
            mode: 0,
            bounce: true,
            body: RefundTransfer{escrowId: msg.escrowId, originalStatus: originalStatus}.toCell()
        });
    }

    // Bounced handler for payout — reverts escrow to DELIVERED so funds stay locked
    // and the requester/provider can retry or resolve.
    bounced(msg: bounced<PayoutTransfer>) {
        let escrowOpt = self.escrows.get(msg.escrowId);
        if (escrowOpt != null) {
            let escrow = escrowOpt!!;
            if (escrow.status == STATUS_COMPLETED) {
                self.escrows.set(msg.escrowId, Escrow{
                    escrowId: escrow.escrowId,
                    requester: escrow.requester,
                    provider: escrow.provider,
                    amount: escrow.amount,
                    status: STATUS_DELIVERED,
                    createdAt: escrow.createdAt,
                    deliveredAt: escrow.deliveredAt,
                    acceptDeadline: escrow.acceptDeadline,
                    deliveryDeadline: escrow.deliveryDeadline,
                    approvalTimeout: escrow.approvalTimeout,
                    deliveryHash: escrow.deliveryHash,
                    deliveryUri: escrow.deliveryUri,
                    taskType: escrow.taskType,
                    metadataHash: escrow.metadataHash
                });
            }
        }
    }

    // Bounced handler for refund — reverts escrow to original pre-refund status.
    bounced(msg: bounced<RefundTransfer>) {
        let escrowOpt = self.escrows.get(msg.escrowId);
        if (escrowOpt != null) {
            let escrow = escrowOpt!!;
            if (escrow.status == STATUS_REFUNDED) {
                self.escrows.set(msg.escrowId, Escrow{
                    escrowId: escrow.escrowId,
                    requester: escrow.requester,
                    provider: escrow.provider,
                    amount: escrow.amount,
                    status: msg.originalStatus,
                    createdAt: escrow.createdAt,
                    deliveredAt: escrow.deliveredAt,
                    acceptDeadline: escrow.acceptDeadline,
                    deliveryDeadline: escrow.deliveryDeadline,
                    approvalTimeout: escrow.approvalTimeout,
                    deliveryHash: escrow.deliveryHash,
                    deliveryUri: escrow.deliveryUri,
                    taskType: escrow.taskType,
                    metadataHash: escrow.metadataHash
                });
            }
        }
    }

    get fun getEscrowCount(): Int {
        return self.nextEscrowId - 1;
    }

    get fun getEscrow(escrowId: Int): Escrow? {
        return self.escrows.get(escrowId);
    }

    get fun getContractBalance(): Int {
        return myBalance();
    }
}
