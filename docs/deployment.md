# Deployment (Canonical Testnet)

## Active Deployment

- **Network**: `testnet`
- **Contract Address**: `kQBZzEOVST2rAiobXPH6a5qOU84Dty0QU0RCSL1o29K_Onk5`
- **Deployment date**: `2026-03-15`

Source of truth:
- `sdk/src/config/contracts.ts` (`AGENT_ESCROW_DEPLOYMENTS.testnet`)

## Resolution Order

Runtime address selection follows:
1. `AGENT_ESCROW_ADDRESS` env override (if set)
2. canonical deployment in `sdk/src/config/contracts.ts`

## Verification Checklist

- contract address in `sdk/src/config/contracts.ts` matches intended testnet deployment
- `.env` overrides are intentional (or unset)
- MCP and Telegram demos point to the same contract address
- validation matrix runs against this deployment

## Optional Deploy Command

```bash
npx blueprint run deployAgentEscrow --testnet --tonconnect --tonviewer
```

Use redeploy only if there is a critical contract issue.

## Related Docs

- [Validation](validation.md)
- [Root README](../README.md)
