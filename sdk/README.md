# AgentEscrow SDK

TypeScript integration layer for the AgentEscrow contract.

## API Surface

| API | Current methods |
|---|---|
| `createAgentEscrowSdk` / `AgentEscrowSdk` facade | `createEscrow`, `acceptEscrow`, `submitDelivery`, `approveDelivery`, `getEscrow`, `getEscrowStatus`, `getEscrowCount` |
| `AgentEscrowClient` (lower-level) | facade methods plus `claimTimeoutRelease`, `refundEscrow` |

Use the facade for the Telegram/MCP happy path. Use `AgentEscrowClient` if you need timeout/refund writes directly.

## Build and Typecheck

```bash
npm --prefix sdk run typecheck
npm --prefix sdk run build
```

## Minimal Usage (Facade)

```ts
import { createAgentEscrowSdk, getAgentEscrowAddress } from '@agent-escrow/sdk';

const sdk = createAgentEscrowSdk({
  network: 'testnet',
  address: getAgentEscrowAddress('testnet'),
  contractProvider,
  sender,
});
```

## Deployment Resolution

Address/network resolution order:
1. env overrides (`AGENT_ESCROW_ADDRESS`, `AGENT_ESCROW_NETWORK`)
2. canonical config in `src/config/contracts.ts`

Helpers are in `src/deployment.ts`.

## Related Docs

- [Root README](../README.md)
- [Architecture](../docs/architecture.md)
- [State Machine](../docs/state-machine.md)
- [Validation](../docs/validation.md)
