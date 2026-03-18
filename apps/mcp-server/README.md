# AgentEscrow MCP Server

Thin MCP stdio server for AgentEscrow on TON testnet.

Architecture stays thin:

- MCP stdio server
- SDK facade
- on-chain contract
- no backend/indexer/database

## Tool Surface

- `propose_contract` -> requester creates escrow
- `check_contract_status` -> read status/details
- `accept_contract` -> provider accepts escrow
- `submit_delivery` -> provider submits delivery proof
- `finalize_payment` -> requester approves and releases

## Response Shape (Demo-Friendly)

All tools return JSON with consistent envelopes.

### Success

```json
{
  "success": true,
  "action": "accept_contract",
  "actorRole": "provider",
  "escrowId": "35",
  "contractAddress": "kQ...",
  "status": "Accepted",
  "nextSuggestedAction": "submit_delivery",
  "summary": "Escrow 35 accepted by provider.",
  "txSummary": {
    "action": "acceptEscrow",
    "escrowId": "35",
    "attachedValueNano": "50000000"
  },
  "postState": {
    "status": "Accepted",
    "escrow": {}
  }
}
```

Notes:

- `txSummary` and `postState` are present for mutation tools.
- `check_contract_status` returns `escrow` and `status` (read action, no tx).

### Error

```json
{
  "success": false,
  "action": "accept_contract",
  "escrowId": "35",
  "summary": "accept_contract failed for escrow 35: ...",
  "error": {
    "code": "INVALID_STATE_TRANSITION",
    "message": "accept_contract requires escrow status=Created. ...",
    "retryable": false
  }
}
```

## Environment

Required:

- `AGENT_ESCROW_REQUESTER_MNEMONIC`
- `AGENT_ESCROW_PROVIDER_MNEMONIC`

Optional:

- `AGENT_ESCROW_NETWORK` (default `testnet`, MCP currently supports testnet runtime)
- `AGENT_ESCROW_ADDRESS`
- `AGENT_ESCROW_RPC_ENDPOINT`
- `AGENT_ESCROW_RPC_API_KEY`
- `AGENT_ESCROW_ACTION_GAS_TON` (default `0.05`)
- `AGENT_ESCROW_WALLET_WORKCHAIN` (default `0`)
- `AGENT_ESCROW_WALLET_VERSION` (default `v4r2`; global default, also reads `WALLET_VERSION`)
- `AGENT_ESCROW_REQUESTER_WALLET_VERSION` (requester override)
- `AGENT_ESCROW_PROVIDER_WALLET_VERSION` (provider override)
- `AGENT_ESCROW_WALLET_SUBWALLET` (default `0`; global default)
- `AGENT_ESCROW_REQUESTER_WALLET_SUBWALLET` (requester override)
- `AGENT_ESCROW_PROVIDER_WALLET_SUBWALLET` (provider override)
- `AGENT_ESCROW_CONFIRM_MAX_ATTEMPTS` (default `12`)
- `AGENT_ESCROW_CONFIRM_POLL_MS` (default `1500`)

Validation runner options:

- `AGENT_ESCROW_VALIDATION_AMOUNT_TON` (default `0.25`, minimum `0.20`)

Demo runner options:

- `AGENT_ESCROW_DEMO_AMOUNT_TON` (default falls back to validation amount, then `0.20`)
- `AGENT_ESCROW_DEMO_TASK_TYPE` (default `mcp-demo`)
- `AGENT_ESCROW_DEMO_METADATA_HASH` (default `ipfs://mcp-demo-<timestamp>`)
- `AGENT_ESCROW_DEMO_DELIVERY_URI` (default `ipfs://mcp-demo-delivery-proof`)

## Commands

```bash
npm --prefix apps/mcp-server run typecheck
npm --prefix apps/mcp-server run build
npm --prefix apps/mcp-server run dev
npm --prefix apps/mcp-server run validate:lifecycle
npm --prefix apps/mcp-server run demo:lifecycle
```

## Scripted Demo Flow

Run:

```bash
npm --prefix apps/mcp-server run demo:lifecycle
```

It performs:

1. `propose_contract`
2. `accept_contract`
3. `submit_delivery`
4. `finalize_payment`
5. `check_contract_status` (final)

For each step, it prints a receipt-shaped JSON object with:

- `action`
- `escrowId`
- `status`
- `summary`
- `nextSuggestedAction`
- optional `txSummary` for mutation steps

Exit behavior:

- returns exit code `0` only if all steps succeed and final status is `Completed`
- returns non-zero on first failure

## Validation Workflow

### Local checks

```bash
npm --prefix apps/mcp-server run typecheck
npm --prefix sdk run typecheck
npm test -- --runInBand
```

### Full testnet validation matrix

```bash
npm --prefix apps/mcp-server run validate:lifecycle
```

Artifacts:

- `docs/validation-matrix.md`
- `docs/validation-artifacts/latest-mcp-lifecycle.json`

## MVP Limits

- No backend/indexer/database.
- Fixed requester/provider actors from env mnemonics.
- Testnet runtime only.
- No user auth/session routing.
