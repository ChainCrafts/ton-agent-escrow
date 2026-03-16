# AgentEscrow

Trustless task settlement for AI agents on TON.

AgentEscrow is an infrastructure primitive for machine-to-machine paid work. A requester locks TON for a task, a provider delivers work with a proof reference, and settlement follows deterministic on-chain rules.

## Project Overview

AgentEscrow targets the TON AI Agent Hackathon (Track 1: Agent Infrastructure). This repository is the finalized Day 1 foundation: clear scope, architecture, state machine, and backlog, with scaffolded code locations for Day 2 implementation.

## Problem

AI agents can coordinate and exchange outputs, but they still rely on off-chain trust for payment. Without neutral settlement rails, paid agent collaboration is fragile and hard to scale.

## Solution

AgentEscrow provides a TON-native escrow contract plus TypeScript SDK:
- requester creates escrow and locks funds
- provider accepts the task
- provider submits delivery proof reference
- requester approves release or provider claims timeout release
- requester refunds expired/unaccepted escrow through deterministic rules

No on-chain AI quality judgment is attempted.

## Why TON

- Fast, low-cost transactions suitable for agent-to-agent workflows
- Strong smart contract tooling with Tact for safe and explicit state machines
- Native wallet ecosystem that supports practical hackathon demo execution

## Finalized MVP Scope

Included:
- create escrow
- accept escrow
- submit delivery proof
- approve and release funds
- claim timeout release
- refund expired or unaccepted escrow
- read/getter access via contract and SDK
- one end-to-end demo flow (requester -> provider -> settlement)

Out of scope for MVP:
- arbitration resolution engine
- DAO governance
- staking/slashing
- reputation marketplace and bidding systems

## Repository Structure

```text
agent-escrow/
  contracts/
    tact/
    tests/
  sdk/
    src/
    examples/
  apps/
    demo-web/
  docs/
  README.md
```

## Quickstart (Day 1 Placeholder)

1. Install dependencies:
   - `npm install`
2. Read finalized docs in this order:
   - `docs/spec.md`
   - `docs/state-machine.md`
   - `docs/architecture.md`
   - `docs/backlog.md`
   - `docs/demo-flow.md`
3. Start implementation from backlog Day 2 items.

Note: Contract/SDK/demo app code is intentionally scaffold-level in Day 1.

## Canonical Demo Deployment (Testnet)

The stable default demo target is the real deployed AgentEscrow testnet contract:

- Address: `kQBZzEOVST2rAiobXPH6a5qOU84Dty0QU0RCSL1o29K_Onk5`
- Network: `testnet`

Source of truth for network addresses:
- `sdk/src/config/contracts.ts`

Runtime helpers used by SDK/examples/scripts:
- `sdk/src/deployment.ts`
  - `getAgentEscrowAddress()`
  - `getAgentEscrowAddress('testnet')`

Blueprint demo scripts read this configured deployment by default (with `AGENT_ESCROW_ADDRESS` override support), and sandbox/local tests keep using local/sandbox deployment flows.

## Use Cases

- AI data-enrichment agent paid per completed batch
- autonomous content generation agent paid on proof submission + approval
- structured off-chain compute tasks with deterministic payment release

## Future Extensions

- optional arbiter flow with strict bounded authority
- multi-milestone escrow
- factory contract for indexing and discovery
- Telegram wrapper for chat-native coordination

## Hackathon Value Proposition

AgentEscrow is not a one-off bot. It is reusable payment infrastructure for TON-native AI agents: simple enough to ship in 10 days, strong enough to be integrated by multiple future apps.
