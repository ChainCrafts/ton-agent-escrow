# AgentEscrow Telegram Bot

Telegram command shell for the judge demo.

## Role In The Stack

`Telegram command -> MCP tool -> SDK -> Contract`

The bot is presentation logic only. Contract rules remain on-chain.

## Supported Commands

| Command | Purpose |
|---|---|
| `/help` | Show command reference |
| `/roles` | Show requester/provider role bindings for current chat |
| `/bind_requester` | Bind caller as requester for current chat (self-claim) |
| `/bind_provider` | Bind caller as provider for current chat (self-claim) |
| `/unbind_requester` | Release requester role (only current requester) |
| `/unbind_provider` | Release provider role (only current provider) |
| `/create <providerAddress> <amountTon> <taskType> <metadataHash>` | Create escrow as requester |
| `/accept <escrowId>` | Accept escrow as provider |
| `/deliver <escrowId> <deliveryHash> <deliveryUri>` | Submit delivery proof as provider |
| `/finalize <escrowId>` | Finalize payment as requester |
| `/status <escrowId>` | Read full escrow state |

## Run

```bash
npm --prefix apps/tg-bot run typecheck
npm --prefix apps/tg-bot run build
npm --prefix apps/tg-bot run start
```

## Required Environment

In `apps/tg-bot/.env`:
- `TELEGRAM_BOT_TOKEN`

Also required by runtime/SDK (usually loaded from root `.env`):
- `AGENT_ESCROW_REQUESTER_MNEMONIC`
- `AGENT_ESCROW_PROVIDER_MNEMONIC`

Common network vars:
- `AGENT_ESCROW_NETWORK`
- `AGENT_ESCROW_ADDRESS`
- `AGENT_ESCROW_RPC_ENDPOINT`
- `AGENT_ESCROW_RPC_API_KEY`
- `AGENT_ESCROW_BINDINGS_PATH` (optional override for persisted per-chat role bindings)

## Access Control and Role Binding

- Role bindings are per chat and persisted locally.
- `/create` and `/finalize` require the bound requester.
- `/accept` and `/deliver` require the bound provider.
- `/status` requires bound requester/provider, with group/supergroup admin override.
- Requester and provider must be different Telegram users.
- Existing role bindings cannot be overwritten by another user; holder must explicitly unbind first.
- `/create` requires `providerAddress` to match the configured provider wallet address.

## Judge Happy Path

1. `/bind_requester` (requester user)
2. `/bind_provider` (provider user)
3. `/create ...`
4. `/accept <escrowId>`
5. `/deliver <escrowId> <deliveryHash> <deliveryUri>`
6. `/finalize <escrowId>`
7. `/status <escrowId>`

## Related Docs

- [Root README](../../README.md)
- [Demo Flow](../../docs/demo-flow.md)
- [Validation](../../docs/validation.md)
- [MCP Server README](../mcp-server/README.md)
