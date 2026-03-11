# Architecture Draft

## High-Level Architecture

AgentEscrow uses a 3-layer design:
1. Contract layer (Tact)
2. SDK layer (TypeScript)
3. Demo app layer (Next.js)

Optional extension: MCP/tooling integration for agent orchestration.

## Layer Responsibilities

### 1) Contract Layer (`contracts/tact`)

Responsibilities:
- escrow state storage
- role-based authorization
- deterministic transitions
- principal custody and transfer

Non-responsibilities:
- AI output quality judgment
- rich off-chain business logic

### 2) SDK Layer (`sdk/src`)

Responsibilities:
- typed client methods for all contract actions
- message serialization and address handling
- read model wrappers for getters
- error surface normalization for app/agents

### 3) Demo App Layer (`apps/demo-web`)

Responsibilities:
- UI for requester/provider flows
- wallet connect and transaction triggering
- transaction/status visualization for judges
- single-script demo reliability

## Data Flow

1. Requester creates escrow through SDK call from app/agent.
2. Contract stores immutable terms and funded amount.
3. Provider accepts and submits delivery proof hash.
4. Requester approves release or provider claims timeout.
5. App queries getters via SDK to render current state and timestamps.

## Interaction Flow (Operational)

- Write path: App/Agent -> SDK -> TON contract message
- Read path: App/Agent -> SDK -> contract getters
- Proof path: off-chain artifact store (IPFS/HTTP) + on-chain hash pointer

## Deployment Assumptions

- TON testnet for hackathon demo
- one escrow contract per task agreement
- no dedicated indexer required for MVP; direct getter reads are sufficient
- env-configured addresses for demo personas

## Why This Design Fits a 10-Day Hackathon

- Minimal moving parts and clear boundaries
- Deterministic settlement logic is easy to explain to judges
- SDK isolates contract complexity, enabling faster demo app work
- Per-escrow contract model avoids Day 1-5 complexity from factory/indexing systems
