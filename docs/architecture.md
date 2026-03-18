# Architecture

AgentEscrow keeps one on-chain source of truth and thin off-chain adapters.

## System Diagram

```mermaid
flowchart LR
    Requester[Requester]
    Provider[Provider]

    subgraph OffChain[Off-chain]
        Telegram[Telegram Bot]
        MCP[MCP Server]
        SDK[TypeScript SDK]
    end

    subgraph OnChain[TON Testnet]
        Contract[AgentEscrow Contract]
    end

    Requester --> Telegram
    Provider --> Telegram
    Telegram --> MCP
    MCP --> SDK
    SDK --> Contract
```

## Layer Responsibilities

| Layer | Owns | Explicitly does not own |
|---|---|---|
| Telegram bot (`apps/tg-bot`) | Command parsing, operator-facing message formatting, per-chat requester/provider role binding and access control | Lifecycle enforcement, escrow custody |
| MCP server (`apps/mcp-server`) | Tool schemas, role-bound tool execution, post-action state confirmation | Background workers, persistence, indexing |
| SDK/client (`sdk`) | Typed read/write contract integration | Chat UX, orchestration policy |
| Contract (`contracts/tact/AgentEscrow.tact`) | Funds custody, role checks, transition checks, payout/refund semantics | Off-chain delivery quality judgment |

## Action Mapping In Shipped Flow

| User intent | Telegram command | MCP tool | SDK call | Contract message |
|---|---|---|---|---|
| Bind requester role (chat-local) | `/bind_requester` | n/a | n/a | n/a |
| Bind provider role (chat-local) | `/bind_provider` | n/a | n/a | n/a |
| Release requester role (chat-local) | `/unbind_requester` | n/a | n/a | n/a |
| Release provider role (chat-local) | `/unbind_provider` | n/a | n/a | n/a |
| Inspect chat role bindings | `/roles` | n/a | n/a | n/a |
| Create escrow | `/create` | `propose_contract` | `createEscrow` | `CreateEscrow` |
| Read status | `/status` | `check_contract_status` | `getEscrow`, `getEscrowStatus` | `getEscrow` getter |
| Accept escrow | `/accept` | `accept_contract` | `acceptEscrow` | `AcceptEscrow` |
| Submit delivery | `/deliver` | `submit_delivery` | `submitDelivery` | `SubmitDelivery` |
| Finalize payment | `/finalize` | `finalize_payment` | `approveDelivery` | `ApproveDelivery` |

`/create` additionally enforces that `providerAddress` matches the configured provider wallet to keep role binding deterministic.

## Contract Paths Not Exposed In Telegram/MCP Demo Surface

The contract also supports:
- `ClaimTimeoutRelease`
- `RefundEscrow`

These paths are implemented and tested at contract/client level, but they are not wired into the current Telegram command surface.

## Design Constraints (Deliberate)

- Architecture is fixed: `Telegram -> MCP -> SDK -> Contract`.
- No backend/indexer/database/queue in the primary demo flow (only local role-binding JSON persistence in bot runtime).
- Testnet is the active validated environment.

## Related Docs

- [Root README](../README.md)
- [State Machine](state-machine.md)
- [Demo Flow](demo-flow.md)
- [Validation](validation.md)
