# demo-web (Next.js placeholder)

Day 1 scaffold for the hackathon demo interface.

Planned Day 2-8 capabilities:
- requester/provider role views
- create/accept/deliver/approve/timeout/refund actions
- on-chain state timeline
- judge-friendly flow controls

Implementation intentionally deferred until contract + SDK P0 tasks begin.

## Deployment config

Demo contract defaults are centralized in `lib/agentEscrowConfig.ts`.

Override with env vars when needed:
- `NEXT_PUBLIC_AGENT_ESCROW_ADDRESS` (or `AGENT_ESCROW_ADDRESS`)
- `NEXT_PUBLIC_AGENT_ESCROW_NETWORK` (or `AGENT_ESCROW_NETWORK`)
- `NEXT_PUBLIC_AGENT_ESCROW_TONVIEWER_URL` (or `AGENT_ESCROW_TONVIEWER_URL`)
