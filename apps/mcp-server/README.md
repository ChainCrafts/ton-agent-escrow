# AgentEscrow MCP Server

Thin MCP stdio layer over the AgentEscrow SDK and TON contract.

## Role In The Stack

`Telegram -> MCP -> SDK -> Contract`

This service does not add custody, persistence, or arbitration logic.

## Tool Surface

| Tool | Actor wallet | Expected pre-state | Post-state on success |
|---|---|---|---|
| `propose_contract` | requester | none | `Created` |
| `check_contract_status` | read-only | any | unchanged |
| `accept_contract` | provider | `Created` | `Accepted` |
| `submit_delivery` | provider | `Accepted` | `Delivered` |
| `finalize_payment` | requester | `Delivered` | `Completed` |

## Response Envelope

Every tool returns structured JSON.

- Success: `success=true`, action metadata, status, suggested next action, tx summary, post-state snapshot.
- Failure: `success=false`, stable error code, message, retryability hint.

## Commands

```bash
npm --prefix apps/mcp-server run typecheck
npm --prefix apps/mcp-server run build
npm --prefix apps/mcp-server run dev
npm --prefix apps/mcp-server run demo:lifecycle
npm --prefix apps/mcp-server run validate:lifecycle
```

## Environment

Required:
- `AGENT_ESCROW_REQUESTER_MNEMONIC`
- `AGENT_ESCROW_PROVIDER_MNEMONIC`

Common runtime vars:
- `AGENT_ESCROW_NETWORK` (default `testnet`)
- `AGENT_ESCROW_ADDRESS` (optional override)
- `AGENT_ESCROW_RPC_ENDPOINT`
- `AGENT_ESCROW_RPC_API_KEY`
- `AGENT_ESCROW_ACTION_GAS_TON`

Confirmation tuning:
- `AGENT_ESCROW_CONFIRM_MAX_ATTEMPTS`
- `AGENT_ESCROW_CONFIRM_POLL_MS`

Validation amount override:
- `AGENT_ESCROW_VALIDATION_AMOUNT_TON`

## Related Docs

- [Root README](../../README.md)
- [Architecture](../../docs/architecture.md)
- [Demo Flow](../../docs/demo-flow.md)
- [Validation](../../docs/validation.md)
