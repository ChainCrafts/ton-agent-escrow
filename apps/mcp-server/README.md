# AgentEscrow MCP Server (MVP)

Thin MCP stdio server that exposes AgentEscrow lifecycle tools on TON testnet via the existing SDK facade.

## Tool surface

- `propose_contract` -> requester creates escrow
- `check_contract_status` -> read status/details
- `accept_contract` -> provider accepts escrow
- `submit_delivery` -> provider submits proof
- `finalize_payment` -> requester approves and releases

## Example tool calls

### 1) propose_contract

```json
{
  "name": "propose_contract",
  "arguments": {
    "providerAddress": "kQ...provider",
    "amountTon": "1.0",
    "acceptDeadlineUnix": 1765000000,
    "deliveryDeadlineUnix": 1765003600,
    "approvalTimeoutSec": 900,
    "taskType": "data-enrichment",
    "metadataHash": "ipfs://task-meta-001"
  }
}
```

### 2) check_contract_status

```json
{
  "name": "check_contract_status",
  "arguments": {
    "escrowId": "12"
  }
}
```

### 3) accept_contract

```json
{
  "name": "accept_contract",
  "arguments": {
    "escrowId": "12"
  }
}
```

### 4) submit_delivery

```json
{
  "name": "submit_delivery",
  "arguments": {
    "escrowId": "12",
    "deliveryHash": "123456789",
    "deliveryUri": "ipfs://delivery-proof-001"
  }
}
```

### 5) finalize_payment

```json
{
  "name": "finalize_payment",
  "arguments": {
    "escrowId": "12"
  }
}
```

## Environment

Required:

- `AGENT_ESCROW_REQUESTER_MNEMONIC`
- `AGENT_ESCROW_PROVIDER_MNEMONIC`

Optional:

- `AGENT_ESCROW_NETWORK` (default `testnet`, MVP only supports testnet)
- `AGENT_ESCROW_ADDRESS`
- `AGENT_ESCROW_RPC_ENDPOINT`
- `AGENT_ESCROW_RPC_API_KEY`
- `AGENT_ESCROW_ACTION_GAS_TON` (default `0.05`)
- `AGENT_ESCROW_WALLET_WORKCHAIN` (default `0`)

## Scripts

```bash
npm --prefix apps/mcp-server run typecheck
npm --prefix apps/mcp-server run build
npm --prefix apps/mcp-server run dev
```

## MVP limitations

- No backend/indexer/database.
- Single fixed requester/provider actors from env mnemonics.
- No per-user auth/session routing.
- Testnet-only runtime.
- `txSummary` is SDK-derived metadata, not full indexed tx history.

## Next integration step

Run this server as a local stdio subprocess from the Telegram demo app. Telegram intent handlers should call:

- `propose_contract`
- `check_contract_status`
- `accept_contract`
- `submit_delivery`
- `finalize_payment`

This keeps Telegram logic thin and delegates all TON flow handling to MCP + SDK.
