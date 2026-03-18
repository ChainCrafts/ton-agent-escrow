# AgentEscrow Telegram Bot (Demo Shell)

Thin Telegram presentation layer over:

`Telegram -> MCP tools -> SDK -> contract`

The bot does not implement escrow state/role business rules. It forwards commands to MCP tool handlers and formats replies.

## Commands

- `/help`
- `/status <escrowId>`
- `/create <providerAddress> <amountTon> <taskType> <metadataHash>`
- `/accept <escrowId>`
- `/deliver <escrowId> <deliveryHash> <deliveryUri>`
- `/finalize <escrowId>`

## Required env

- `TELEGRAM_BOT_TOKEN`
- `AGENT_ESCROW_REQUESTER_MNEMONIC`
- `AGENT_ESCROW_PROVIDER_MNEMONIC`

Usually also required:

- `AGENT_ESCROW_ADDRESS`
- `AGENT_ESCROW_RPC_ENDPOINT`
- `AGENT_ESCROW_RPC_API_KEY` (if your endpoint needs it)
- wallet version/subwallet overrides if you use non-default wallet settings

See `.env.example` for the full list.

## Run

From repo root:

```bash
npm --prefix apps/mcp-server run build
npm --prefix apps/tg-bot run typecheck
npm --prefix apps/tg-bot run build
npm --prefix apps/tg-bot run start
```

For local development:

```bash
npm --prefix apps/mcp-server run build
npm --prefix apps/tg-bot run dev
```

## Notes

- The bot uses the same MCP tool execution path used by the validation/demo scripts.
- Errors returned by MCP are relayed with code/message/summary to keep failure reasons visible in chat.
