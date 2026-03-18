# Escrow State Machine

The contract state machine is the settlement source of truth.

## State Diagram

```mermaid
stateDiagram-v2
    [*] --> Created : CreateEscrow
    Created --> Accepted : AcceptEscrow
    Accepted --> Delivered : SubmitDelivery
    Delivered --> Completed : ApproveDelivery
    Delivered --> Completed : ClaimTimeoutRelease
    Created --> Refunded : RefundEscrow
    Accepted --> Refunded : RefundEscrow
    Completed --> [*]
    Refunded --> [*]
```

## Transition Rules

| From | To | Contract message | Caller | Key condition |
|---|---|---|---|---|
| `[*]` | `Created` | `CreateEscrow` | Requester | valid params and locked amount after reserve |
| `Created` | `Accepted` | `AcceptEscrow` | Provider | `now <= acceptDeadline` |
| `Accepted` | `Delivered` | `SubmitDelivery` | Provider | `now <= deliveryDeadline`, non-empty `deliveryUri`, `deliveryHash > 0` |
| `Delivered` | `Completed` | `ApproveDelivery` | Requester | requester-only approval |
| `Delivered` | `Completed` | `ClaimTimeoutRelease` | Provider | `now > deliveredAt + approvalTimeout` |
| `Created` | `Refunded` | `RefundEscrow` | Requester | `now > acceptDeadline` |
| `Accepted` | `Refunded` | `RefundEscrow` | Requester | `now > deliveryDeadline` |

## Create-Time Guardrails

`CreateEscrow` enforces:
- requester and provider are different addresses
- locked amount after gas reserve is at least `0.1 TON`
- `acceptDeadline` is in the future
- `deliveryDeadline > acceptDeadline`
- `approvalTimeout > 0` and `<= 30 days`
- non-empty `taskType` and `metadataHash`

## Rejected Paths (Examples)

- requester trying to accept
- provider trying to finalize
- submit before accept
- finalize before delivery
- accept after acceptance deadline
- submit after delivery deadline
- transitions out of terminal states

## Bounce Recovery Behavior

The contract has explicit bounced-message recovery:
- bounced payout transfer (`Completed`) reverts status back to `Delivered`
- bounced refund transfer (`Refunded`) restores the previous pre-refund status

## Demo Surface vs Full Contract Surface

Current Telegram + MCP flow exposes role binding (`/bind_requester`, `/bind_provider`) plus
`Create -> Accept -> Deliver -> Finalize`.
Timeout and refund transitions exist on-chain but are not wired into Telegram commands.

## Related Docs

- [Architecture](architecture.md)
- [Demo Flow](demo-flow.md)
- [Validation](validation.md)
- [Contract Source](../contracts/tact/AgentEscrow.tact)
