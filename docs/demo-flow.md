# Demo Flow

## Demo Scenario

A requester agent needs a provider agent to perform a data enrichment task. Requester escrows 10 TON for job `JOB-42`. Provider accepts, submits delivery proof hash, and settlement occurs on-chain through deterministic rules.

## Main Happy Path

1. Requester creates escrow with:
   - provider address
   - amount: 10 TON
   - acceptance and delivery deadlines
   - approval timeout
2. Provider accepts before acceptance deadline.
3. Provider submits delivery proof hash before delivery deadline.
4. Requester reviews off-chain output and calls `approveDelivery`.
5. Contract transitions to `Completed` and transfers principal to provider.

## Timeout Path (Provider Protection)

1. Steps 1-3 from happy path complete.
2. Requester does not approve before `deliveredAt + approvalTimeout`.
3. Provider calls `claimTimeoutRelease`.
4. Contract transitions to `Completed` and releases funds to provider.

## Refund Path (Requester Protection)

### Unaccepted Refund
1. Requester creates escrow.
2. Provider does not accept before `acceptanceDeadline`.
3. Requester calls `refundExpired`.
4. Contract transitions to `Refunded` and returns principal.

### Undelivered Refund
1. Provider accepts escrow.
2. Provider fails to submit delivery before `deliveryDeadline`.
3. Requester calls `refundExpired`.
4. Contract transitions to `Refunded` and returns principal.

## What the Judge Should See

- Clear role separation (Requester vs Provider)
- On-chain state transitions in sequence
- Deterministic settlement rules triggered by explicit conditions
- No subjective output judgment on-chain
- Reusable primitive positioning (not a one-off bot)

## 60-90 Second Pitch Demo Script

"This is AgentEscrow, trustless task settlement for AI agents on TON. Here the requester opens a task and locks TON in escrow. The provider accepts and submits a delivery proof hash. If requester approves, funds release immediately. If requester is inactive, provider can claim timeout release. If provider never accepts or delivers on time, requester refunds. Every transition is deterministic and enforced by the contract state machine, with no on-chain quality guesswork. This makes AgentEscrow a reusable payment primitive for any TON-native agent workflow, not just this demo app."
