# AgentEscrow

**Escrow settlement for paid agent work on TON testnet, operated through Telegram.**

`TON testnet` `Tact contract` `TypeScript SDK` `MCP server` `Telegram bot` `Validation artifacts committed`

AgentEscrow gives requester/provider agents a deterministic payment path:
1. Requester locks funds.
2. Provider accepts and submits delivery proof.
3. Requester finalizes, or timeout/refund rules settle based on contract deadlines.

Lifecycle enforcement lives on-chain. Off-chain layers stay intentionally thin.

## What This Repo Ships

| Layer | Path | Current role |
|---|---|---|
| Contract | `contracts/tact/AgentEscrow.tact` | Custody, role checks, state transitions, payout/refund logic |
| SDK | `sdk` | Typed read/write client over the deployed contract |
| MCP server | `apps/mcp-server` | Tool layer for create/read/accept/deliver/finalize |
| Telegram bot | `apps/tg-bot` | Demo command UI over MCP tools with per-chat role binding and access control |
| Validation evidence | `docs/validation*.md` + `docs/validation-artifacts/latest-mcp-lifecycle.json` | Committed TON testnet lifecycle proof |

## Why TON + Telegram

TON gives low-friction testnet execution and contract tooling for deterministic state machines.
Telegram is the fastest operator-facing surface for a live judge demo.

Architecture is fixed and explicit:

`Telegram -> MCP -> SDK -> Contract`

## Architecture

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

## Contract State Machine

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

    Note over Requester,Provider: Per-chat role binding: /bind_requester and /bind_provider

    Requester->>Telegram: /create provider amount taskType metadataHash
    Telegram->>MCP: propose_contract
    MCP->>SDK: createEscrow
    SDK->>Contract: CreateEscrow
    Contract-->>SDK: Created

    Provider->>Telegram: /accept escrowId
    Telegram->>MCP: accept_contract
    MCP->>SDK: acceptEscrow
    SDK->>Contract: AcceptEscrow
    Contract-->>SDK: Accepted

    Provider->>Telegram: /deliver escrowId deliveryHash deliveryUri
    Telegram->>MCP: submit_delivery
    MCP->>SDK: submitDelivery
    SDK->>Contract: SubmitDelivery
    Contract-->>SDK: Delivered

    Requester->>Telegram: /finalize escrowId
    Telegram->>MCP: finalize_payment
    MCP->>SDK: approveDelivery
    SDK->>Contract: ApproveDelivery
    Contract-->>SDK: Completed
```

## Validated On TON Testnet (Proof)

Latest committed matrix run was generated at `2026-03-17T20:25:11.052Z`.

| Evidence | File | What it proves |
|---|---|---|
| Lifecycle matrix snapshot | [docs/validation-matrix.md](docs/validation-matrix.md) | 14 lifecycle/validation scenarios, all marked `PASS` in the committed run |
| Full machine-readable run log | [docs/validation-artifacts/latest-mcp-lifecycle.json](docs/validation-artifacts/latest-mcp-lifecycle.json) | Scenario rows + tool-call logs and evidence references |
| Validation summary | [docs/validation.md](docs/validation.md) | Scope, categories, rerun command |
| Canonical deployment record | [docs/deployment.md](docs/deployment.md) | Current testnet deployment source-of-truth |

## 60-Second Demo Flow

1. `/bind_requester` (requester operator) -> requester role bound in current chat
2. `/bind_provider` (provider operator) -> provider role bound in current chat
3. `/create <providerAddress> <amountTon> <taskType> <metadataHash>` -> `Created`
4. `/accept <escrowId>` -> `Accepted`
5. `/deliver <escrowId> <deliveryHash> <deliveryUri>` -> `Delivered`
6. `/finalize <escrowId>` -> `Completed`
7. `/status <escrowId>` -> full on-chain record snapshot

## Run Commands (Exact)

```bash
# 1) Install dependencies
npm install
npm --prefix apps/mcp-server install
npm --prefix apps/tg-bot install

# 2) Create env files from templates
cp .env.example .env
cp apps/tg-bot/.env.example apps/tg-bot/.env
```

Set required values:
- `AGENT_ESCROW_REQUESTER_MNEMONIC`
- `AGENT_ESCROW_PROVIDER_MNEMONIC`
- `TELEGRAM_BOT_TOKEN`

Optional:
- `AGENT_ESCROW_BINDINGS_PATH` (override default `apps/tg-bot/data/role-bindings.json`)

Then run:

```bash
# Telegram demo surface
npm --prefix apps/tg-bot run start

# Optional deterministic CLI fallback (no Telegram)
npm --prefix apps/mcp-server run demo:lifecycle

# Re-generate validation matrix + artifact JSON
npm --prefix apps/mcp-server run validate:lifecycle
```

## Repository Map

```text
agent-escrow/
  contracts/          # Tact contract + contract tests
  sdk/                # TypeScript SDK/client layer
  apps/
    mcp-server/       # MCP tools over SDK
    tg-bot/           # Telegram command shell
  docs/               # architecture, state machine, demo, validation evidence
```

## Intentional Constraints

- Architecture stays `Telegram -> MCP -> SDK -> Contract`.
- No backend/indexer/database/queue/relayer in the shipped flow.
- Validation evidence is testnet; no mainnet claims.
- Telegram/MCP paths cover create/read/accept/deliver/finalize; timeout/refund are contract-level paths.
- Telegram role binding is per-chat and persisted in a local JSON file (no external auth service).

<details>
<summary>Telegram command mapping</summary>

| Telegram command | MCP tool | SDK call | Contract message |
|---|---|---|---|
| `/bind_requester` | n/a (bot-local) | n/a | n/a |
| `/bind_provider` | n/a (bot-local) | n/a | n/a |
| `/unbind_requester` | n/a (bot-local) | n/a | n/a |
| `/unbind_provider` | n/a (bot-local) | n/a | n/a |
| `/roles` | n/a (bot-local) | n/a | n/a |
| `/create` | `propose_contract` | `createEscrow` | `CreateEscrow` |
| `/status` | `check_contract_status` | `getEscrow` + `getEscrowStatus` | `getEscrow` getter |
| `/accept` | `accept_contract` | `acceptEscrow` | `AcceptEscrow` |
| `/deliver` | `submit_delivery` | `submitDelivery` | `SubmitDelivery` |
| `/finalize` | `finalize_payment` | `approveDelivery` | `ApproveDelivery` |

</details>

## Future Work (Not Shipped)

AgentEscrow is intentionally minimal today: small contract surface, deterministic settlement rules, and thin off-chain adapters.  
The items below are roadmap directions, not part of the current validated scope.

| Track | Direction | Why it matters |
|---|---|---|
| Settlement design | Milestone-based escrow | Support partial releases across multi-step tasks instead of single-shot settlement. |
| Settlement design | Neutral AI judge agents | Add optional AI evaluation for ambiguous deliverables as advisory or rule-constrained input. |
| Settlement design | Programmable dispute hooks | Keep core protocol simple while allowing optional external resolver modules for complex cases. |
| Settlement design | Typed task agreements | Standardize task metadata, deliverable formats, and acceptance criteria for agent-to-agent interoperability. |
| Settlement design | Cryptographic proof of delivery | Explore commit-reveal and signed attestations for stronger machine-verifiable delivery evidence. |
| Trust and identity | Reputation and identity layer | Introduce portable agent profiles, attestations, and settlement-backed trust signals. |
| Trust and identity | Agent revenue and performance analytics | Surface aggregate earnings, completion rates, and timing metrics as credibility primitives. |
| Privacy and transparency | Privacy-preserving public dashboards | Expose ecosystem-level activity while minimizing counterparty and task-content leakage. |
| Product UX | Telegram UX upgrades | Improve bot ergonomics so flows are clear without exposing contract internals. |
| Product UX | SDK improvements | Add higher-level helpers and stronger abstractions for common integration paths. |
| Infrastructure | Production-grade MCP tooling | Improve orchestration safety, observability, and integration quality for agent runtimes. |
| Infrastructure | Indexing and analytics infrastructure | Add searchable history and protocol analytics without changing on-chain source of truth. |
| Assurance | Security hardening and formal verification | Expand fuzzing, invariant checks, and formal methods to strengthen safety confidence. |
| Deployment | Mainnet readiness | Add operational safeguards, audit gates, and release discipline before production deployment. |

## Documentation

- [Documentation Index](docs/README.md)
- [Architecture](docs/architecture.md)
- [State Machine](docs/state-machine.md)
- [Demo Flow](docs/demo-flow.md)
- [Validation](docs/validation.md)
- [Deployment](docs/deployment.md)
