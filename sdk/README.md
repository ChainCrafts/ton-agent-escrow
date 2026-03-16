# AgentEscrow SDK v1

TypeScript SDK for interacting with the AgentEscrow TON smart contract without handling raw message plumbing.

## What it provides

- Strong types for escrow records and action params
- Clean `AgentEscrowClient` wrapper over generated Tact contract bindings
- Read helpers for escrow count/state/details
- Write helpers for full lifecycle actions:
  - `createEscrow`
  - `acceptEscrow`
  - `submitDelivery`
  - `approveDelivery`
  - `claimTimeoutRelease`
  - `refundEscrow`
- Example scripts for common flows

## Package layout

```text
sdk/
  src/
    index.ts
    config/
      contracts.ts
    client.ts
    contract.ts
    deployment.ts
    types.ts
    errors.ts
    utils.ts
    read.ts
    write.ts
  examples/
    create-escrow.ts
    accept-and-deliver.ts
    settle-approve.ts
    settle-timeout.ts
    refund-expired.ts
  package.json
  tsconfig.json
  README.md
```

## Build / typecheck

From repo root:

```bash
npx tsc -p sdk/tsconfig.json --noEmit
npx tsc -p sdk/tsconfig.json
```

## Initialization

You need:
- a TON `ContractProvider`
- a `Sender` for write calls

```ts
import { AgentEscrowClient, getAgentEscrowAddress } from './src';

const client = AgentEscrowClient.fromAddress(
  getAgentEscrowAddress('testnet'),
  provider,
  { sender }
);
```

Canonical network deployments are defined in `src/config/contracts.ts` (currently testnet + mainnet placeholder).

Deployment values are resolved from env first and fall back to the configured network deployment via `src/deployment.ts`:
- `AGENT_ESCROW_ADDRESS`
- `AGENT_ESCROW_NETWORK`
- `AGENT_ESCROW_DEPLOY_SCRIPT`
- `AGENT_ESCROW_DEPLOY_DATE`
- `AGENT_ESCROW_TONVIEWER_URL`
- `AGENT_ESCROW_DEPLOY_WALLET`

Helper examples:
- `getAgentEscrowAddress()` -> env-aware default network address (default network is `testnet`)
- `getAgentEscrowAddress('testnet')` -> explicit testnet address path for demos/examples

You can switch sender per role (requester/provider):

```ts
const requesterClient = client.withSender(requesterSender);
const providerClient = client.withSender(providerSender);
```

## Public API

### Reads

- `getEscrowCount(): Promise<bigint>`
- `getEscrow(escrowId): Promise<EscrowRecord>`
- `getEscrowStatus(escrowId): Promise<EscrowStatus>`

### Writes

- `createEscrow(params, options?)`
  - `params.amount` is attached TON lock value
- `acceptEscrow(escrowId, options?)`
- `submitDelivery({ escrowId, deliveryHash, deliveryUri }, options?)`
- `approveDelivery(escrowId | { escrowId }, options?)`
- `claimTimeoutRelease(escrowId | { escrowId }, options?)`
- `refundEscrow(escrowId | { escrowId }, options?)`

Each write returns an `AgentEscrowActionResult` with:
- `action`
- `escrowId` (when available)
- `attachedValue`
- `rawResult` (provider-specific send result)

## Notes / assumptions

- SDK maps on-chain status codes to readable enum values.
- Client-side validation is lightweight and mirrors obvious contract checks (positive IDs, non-empty delivery proof fields, deadline ordering, etc.).
- Contract-level validation remains the source of truth.
- `createEscrow` returns latest escrow count as `escrowId` best-effort hint after send.

## Current limitations

- No event indexing/history APIs in v1
- No batch or pagination APIs (contract exposes single-escrow getters)
- No MCP wrapper in this package yet (SDK is designed so MCP can wrap it cleanly)
