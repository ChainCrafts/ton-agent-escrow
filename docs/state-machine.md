# Escrow State Machine

## State Definitions

- `Created`: escrow deployed and funded by requester; awaiting provider acceptance.
- `Accepted`: provider accepted; awaiting delivery proof.
- `Delivered`: delivery proof submitted; awaiting requester approval or timeout claim.
- `Completed`: funds released to provider (terminal).
- `Refunded`: funds returned to requester (terminal).
- `Disputed`: reserved for future extension only (not active in MVP transitions).

## Allowed Transitions (MVP)

1. `Created -> Accepted`
   - actor: Provider
   - condition: `now <= acceptanceDeadline`

2. `Accepted -> Delivered`
   - actor: Provider
   - condition: `now <= deliveryDeadline`, valid `deliveryHash`

3. `Delivered -> Completed`
   - actor: Requester
   - action: `approveDelivery`

4. `Delivered -> Completed`
   - actor: Provider
   - condition: `now > deliveredAt + approvalTimeout`
   - action: `claimTimeoutRelease`

5. `Created -> Refunded`
   - actor: Requester
   - condition: `now > acceptanceDeadline`
   - action: `refundExpired`

6. `Accepted -> Refunded`
   - actor: Requester
   - condition: `now > deliveryDeadline`
   - action: `refundExpired`

## Forbidden Transitions

- Any transition out of `Completed`
- Any transition out of `Refunded`
- `Created -> Delivered`
- `Created -> Completed`
- `Accepted -> Completed` (without delivery in MVP)
- Any transition into `Disputed` in MVP implementation

## Actor Permissions by State

### Requester
- `Created`: no state change except waiting or eventual refund after deadline
- `Accepted`: can call `refundExpired` only after `deliveryDeadline`
- `Delivered`: can call `approveDelivery`

### Provider
- `Created`: can call `acceptEscrow`
- `Accepted`: can call `submitDeliveryProof`
- `Delivered`: can call `claimTimeoutRelease` only after timeout

### Contract
- Enforces all sender checks
- Enforces deadline/timeout checks
- Executes exact principal transfer on terminal transition

## Terminal States

- `Completed`
- `Refunded`

Both are terminal and immutable.

## Timeout Behaviors

- Acceptance timeout: requester can recover funds if provider never accepts in time.
- Delivery timeout: requester can recover funds if provider accepted but did not deliver in time.
- Approval timeout: provider can settle if requester does not respond after delivery.

No subjective evaluation is used; all timeout logic is deterministic.
