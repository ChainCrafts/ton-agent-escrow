import "@stdlib/deploy";

// Escrow status enum (future-proofed; only CREATED is operational in Day 2).
const STATUS_CREATED: Int = 0;
const STATUS_ACCEPTED: Int = 1;
const STATUS_DELIVERED: Int = 2;
const STATUS_COMPLETED: Int = 3;
const STATUS_REFUNDED: Int = 4;
const STATUS_DISPUTED: Int = 5;

const MAX_UINT64: Int = 18446744073709551615;

struct Escrow {
    escrowId: Int as uint64;
    requester: Address;
    provider: Address;
    amount: Int as coins;
    status: Int as uint8;
    createdAt: Int as uint64;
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

contract AgentEscrow with Deployable {
    nextEscrowId: Int as uint64;
    escrows: map<Int as uint64, Escrow>;

    init() {
        self.nextEscrowId = 1;
    }

    receive(msg: CreateEscrow) {
        let requester = sender();
        let nowTs = now();
        let lockedAmount = context().value;

        // Core creation validations.
        require(lockedAmount > 0, "Attached amount must be > 0");
        require(msg.provider != requester, "Requester and provider must differ");
        require(msg.acceptDeadline > nowTs, "acceptDeadline must be in the future");
        require(msg.deliveryDeadline > msg.acceptDeadline, "deliveryDeadline must be after acceptDeadline");
        require(msg.approvalTimeout > 0, "approvalTimeout must be > 0");
        require(self.nextEscrowId < MAX_UINT64, "Escrow ID overflow");

        let escrowId = self.nextEscrowId;
        self.nextEscrowId = escrowId + 1;

        self.escrows.set(escrowId, Escrow{
            escrowId: escrowId,
            requester: requester,
            provider: msg.provider,
            amount: lockedAmount,
            status: STATUS_CREATED,
            createdAt: nowTs,
            acceptDeadline: msg.acceptDeadline,
            deliveryDeadline: msg.deliveryDeadline,
            approvalTimeout: msg.approvalTimeout,
            deliveryHash: 0,
            deliveryUri: "",
            taskType: msg.taskType,
            metadataHash: msg.metadataHash
        });
    }

    get fun getEscrowCount(): Int {
        return self.nextEscrowId - 1;
    }

    get fun getEscrow(escrowId: Int): Escrow {
        let escrowOpt = self.escrows.get(escrowId);
        require(escrowOpt != null, "Escrow not found");
        return escrowOpt!!;
    }
}
