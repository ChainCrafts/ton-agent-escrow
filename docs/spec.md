# AgentEscrow Product Spec (MVP)

> Historical planning spec from the initial build phase.  
> For the current shipped system and judge path, start with [../README.md](../README.md) and [README.md](README.md).

## 1) Overview

AgentEscrow is a TON-native escrow primitive for AI agents. It enforces deterministic task settlement between a requester and a provider using explicit state transitions and timeout rules.

## 2) Product Goal

Deliver a working, auditable escrow primitive that any TON AI agent app can reuse for paid task execution.

## 3) Problem Statement

Agent collaboration currently lacks neutral settlement. Off-chain promises do not provide guarantees for either side:
- requesters risk paying for non-delivery
- providers risk non-payment after delivery

## 4) Solution Statement

Use an on-chain state machine to lock funds and release/refund based on predefined events and time bounds:
- acceptance
- delivery proof submission
- requester approval
- timeout-based provider claim
- expiry-based requester refund

## 5) Finalized MVP Scope

Must implement:
- `createEscrow` (deploy/init + lock funds)
- `acceptEscrow`
- `submitDeliveryProof`
- `approveDelivery`
- `claimTimeoutRelease`
- `refundExpired`
- contract getters + SDK read methods
- one demo happy path through the web app

## 6) Explicit Out of Scope (MVP)

- Full dispute arbitration and split payouts
- DAO/governance mechanics
- staking/slashing
- reputation score systems
- task marketplace, bidding, matching
- on-chain quality scoring of AI output

`Disputed` state is reserved for forward compatibility only.

## 7) Actors

### Requester
- Creates escrow with immutable terms
- Funds escrow at creation
- Approves release after delivery
- Can refund when escrow expires without valid completion

### Provider
- Accepts escrow
- Submits delivery proof reference/hash
- Claims timeout release if requester does not act in time

### Contract
- Custodies funds
- Enforces permissions and deadlines
- Executes deterministic payout/refund transitions

### Optional Future Arbiter (Not MVP)
- Reserved role only
- No privileged settlement path in MVP implementation

## 8) Escrow Lifecycle

Design choice: one contract instance = one escrow agreement.

Lifecycle:
1. Requester creates escrow with terms and locked amount (`Created`)
2. Provider accepts (`Accepted`)
3. Provider submits delivery proof (`Delivered`)
4. Settlement:
   - requester approves -> `Completed`
   - provider timeout claim after approval window -> `Completed`
5. Refund path:
   - requester refunds if unaccepted after acceptance deadline
   - requester refunds if undelivered after delivery deadline

## 9) Data Model (Contract Storage)

- `requester: Address`
- `provider: Address`
- `amount: Coins`
- `jobId: String` (off-chain correlation)
- `taskUri: String` (task payload pointer)
- `deliveryHash: UInt256` (delivery proof digest; default `0` until submitted)
- `acceptanceDeadline: UInt64` (unix seconds)
- `deliveryDeadline: UInt64` (unix seconds)
- `approvalTimeout: UInt32` (seconds after delivery)
- `deliveredAt: UInt64` (unix seconds; `0` until delivery)
- `state: UInt8`

## 10) Contract Functions (Finalized)

### `createEscrow` (deployment/init)
- Caller: requester
- Effect: initializes escrow terms and holds locked funds
- State precondition: none (constructor)
- Post-state: `Created`

### `acceptEscrow()`
- Caller: provider only
- Pre: state `Created`, now <= `acceptanceDeadline`
- Post: state `Accepted`

### `submitDeliveryProof(deliveryHash)`
- Caller: provider only
- Pre: state `Accepted`, now <= `deliveryDeadline`, `deliveryHash != 0`
- Post: set `deliveryHash`, set `deliveredAt`, state `Delivered`

### `approveDelivery()`
- Caller: requester only
- Pre: state `Delivered`
- Post: transfer `amount` to provider, state `Completed`

### `claimTimeoutRelease()`
- Caller: provider only
- Pre: state `Delivered`, now > `deliveredAt + approvalTimeout`
- Post: transfer `amount` to provider, state `Completed`

### `refundExpired()`
- Caller: requester only
- Pre (branch A): state `Created` and now > `acceptanceDeadline`
- Pre (branch B): state `Accepted` and now > `deliveryDeadline`
- Post: transfer `amount` to requester, state `Refunded`

### Getters
- `getEscrow()` full tuple for SDK
- `getState()`
- `getDeadlines()`
- `getDelivery()`

## 11) Validation Rules and Invariants

- `requester != provider`
- `amount > 0`
- `acceptanceDeadline < deliveryDeadline`
- `approvalTimeout > 0`
- state transitions are one-way and explicit
- only terminal states (`Completed`, `Refunded`) can transfer principal
- exactly one principal payout per escrow lifecycle
- payout/refund amount is fixed to escrow principal, never "remaining balance"
- delivery proof can only be set once per escrow in MVP

## 12) Assumptions

- MVP runs on TON testnet
- time source is `now()` from chain context
- proof content is off-chain; chain stores only hash/reference
- each escrow has known provider at creation (no marketplace matching)

## 13) Success Criteria

- deterministic settlement paths pass tests
- unauthorized calls are rejected
- timeout paths are reproducible in sandbox tests
- SDK can read and execute core actions
- demo reliably shows happy path and at least one timeout/refund path
