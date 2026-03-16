# AgentEscrow Deployment Record

## Project

- Name: AgentEscrow
- Environment: testnet

## Canonical Deployment

- Contract address source: `sdk/src/config/contracts.ts` -> `AGENT_ESCROW_DEPLOYMENTS.testnet.address`
- Explorer URL source: `sdk/src/config/contracts.ts` -> `AGENT_ESCROW_DEPLOYMENTS.testnet.tonviewerUrl`
- Deploy script: `deployAgentEscrow.ts`
- Deployment date: `2026-03-15`
- Wallet used: `Tonkeeper / kQD0Fx2XmbJME9W8pZfRNUraYhBzTa0v3kp8_aqma6s623h4`
  - Source: recovered from local TonConnect state in `temp/testnet/tonconnect.json`

## Source Of Truth

From this deployment onward, the contract address/interface are treated as frozen for SDK/demo integration unless a critical redeploy is required.

## Address References In Repo

- Root env vars: `.env`
- Env template: `.env.example`
- Canonical network registry: `sdk/src/config/contracts.ts`
- SDK deployment resolver/helpers: `sdk/src/deployment.ts`
- Demo app deployment source: `apps/demo-web/lib/agentEscrowConfig.ts`
- This record: `docs/deployment.md`

The configured demo baseline is now the canonical `testnet` entry in `sdk/src/config/contracts.ts`.
SDK examples use `getAgentEscrowAddress('testnet')`, and Blueprint scripts resolve via `scripts/_agentEscrowSmoke.ts` -> `sdk/src/deployment.ts`.

## Deploy Command

Command pattern is inferred from the Blueprint script layout (`scripts/deployAgentEscrow.ts`) and package scripts:

```bash
npx blueprint run deployAgentEscrow --testnet --tonconnect --tonviewer
```

## Post-Deploy Verification

1. Open the Tonviewer URL from `sdk/src/config/contracts.ts` (`AGENT_ESCROW_DEPLOYMENTS.testnet.tonviewerUrl`) and confirm deployment on `testnet`.
2. Confirm local `.env` overrides are set only if you intentionally want to override canonical defaults (`.env.example` leaves address/url empty by design).
3. Confirm canonical testnet deployment is set in `sdk/src/config/contracts.ts`.
4. Confirm SDK reads deployment values from `sdk/src/deployment.ts` (`getAgentEscrowDeployment` / `getAgentEscrowAddress`).
5. Confirm Blueprint scripts resolve through `scripts/_agentEscrowSmoke.ts` and target the same configured address by default.
6. Confirm demo app reads deployment values from `apps/demo-web/lib/agentEscrowConfig.ts`.

## Smoke Test Scripts (Blueprint)

Run from repo root:

1. Create escrow:
   `npx blueprint run createEscrow --testnet --tonconnect --tonviewer -- <providerAddress>`
2. Provider accepts:
   `npx blueprint run acceptEscrow --testnet --tonconnect --tonviewer -- <escrowId>`
3. Provider submits delivery:
   `npx blueprint run submitDelivery --testnet --tonconnect --tonviewer -- <escrowId> demo-proof-hash-001 https://example.com/proofs/demo-proof.json`
4. Requester approves:
   `npx blueprint run approveDelivery --testnet --tonconnect --tonviewer -- <escrowId>`
5. Read escrow:
   `npx blueprint run getEscrow --testnet --tonconnect --tonviewer -- <escrowId>`
