# Demo Flow

Use this script for a clean live walkthrough.

## 60-Second Script

1. Bind requester role in chat.
2. Bind provider role in chat.
3. Create escrow as requester and lock funds.
4. Accept escrow as provider.
5. Submit delivery proof as provider.
6. Finalize payment as requester.
7. Read final state from chain.

## Command Path (Telegram)

| Step | Command | Expected state |
|---|---|---|
| 1 | `/bind_requester` | requester role bound for current chat |
| 2 | `/bind_provider` | provider role bound for current chat |
| 3 | `/create <providerAddress> <amountTon> <taskType> <metadataHash>` | `Created` |
| 4 | `/accept <escrowId>` | `Accepted` |
| 5 | `/deliver <escrowId> <deliveryHash> <deliveryUri>` | `Delivered` |
| 6 | `/finalize <escrowId>` | `Completed` |
| 7 | `/status <escrowId>` | on-chain snapshot with terminal status |

## Happy Path Sequence

```mermaid
sequenceDiagram
    autonumber
    actor Requester
    actor Provider
    participant Telegram as Telegram Bot
    participant MCP as MCP Server
    participant SDK as SDK
    participant Contract as TON Contract

    Requester->>Telegram: /bind_requester
    Provider->>Telegram: /bind_provider

    Requester->>Telegram: /create provider amount taskType metadataHash
    Telegram->>MCP: propose_contract
    MCP->>SDK: createEscrow
    SDK->>Contract: CreateEscrow
    Contract-->>SDK: status Created

    Provider->>Telegram: /accept escrowId
    Telegram->>MCP: accept_contract
    MCP->>SDK: acceptEscrow
    SDK->>Contract: AcceptEscrow
    Contract-->>SDK: status Accepted

    Provider->>Telegram: /deliver escrowId deliveryHash deliveryUri
    Telegram->>MCP: submit_delivery
    MCP->>SDK: submitDelivery
    SDK->>Contract: SubmitDelivery
    Contract-->>SDK: status Delivered

    Requester->>Telegram: /finalize escrowId
    Telegram->>MCP: finalize_payment
    MCP->>SDK: approveDelivery
    SDK->>Contract: ApproveDelivery
    Contract-->>SDK: status Completed
```

## Fallback Demo Path (No Telegram)

```bash
npm --prefix apps/mcp-server run demo:lifecycle
```

## Pre-Demo Checklist

- requester/provider mnemonics configured in root `.env`
- bot token configured in `apps/tg-bot/.env`
- bot process running: `npm --prefix apps/tg-bot run start`
- requester and provider operators have bound their roles via `/bind_requester` and `/bind_provider`
- `/create` providerAddress equals configured provider wallet address

## What Judges Should Notice

- strict role separation (requester vs provider)
- bot-level access control with per-chat identity binding
- on-chain state transitions after each action
- no hidden backend logic in the execution path

## Related Docs

- [Root README](../README.md)
- [Architecture](architecture.md)
- [State Machine](state-machine.md)
- [Validation](validation.md)
