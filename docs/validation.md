# Validation

This repo includes committed TON testnet validation evidence through the MCP tool layer.

## Latest Committed Run

- Generated at: `2026-03-17T20:25:11.052Z`
- Network: `testnet`
- Matrix: [validation-matrix.md](validation-matrix.md)
- Raw logs: [validation-artifacts/latest-mcp-lifecycle.json](validation-artifacts/latest-mcp-lifecycle.json)

The committed matrix currently shows `14/14` scenarios as `PASS`.

## Coverage Snapshot

| Category | Scenarios covered |
|---|---|
| Happy path | `Created -> Accepted -> Delivered -> Completed` |
| Role enforcement | requester cannot accept, provider cannot finalize |
| State enforcement | submit before accept, finalize before delivery |
| Deadline enforcement | accept after deadline, submit after delivery deadline |
| Idempotency | double accept, double finalize |
| Input and ID validation | malformed address, zero amount, bad deadline ordering, invalid `escrowId` parse, unknown positive `escrowId` |

## Re-Run Command

```bash
npm --prefix apps/mcp-server run validate:lifecycle
```

This command rewrites:
- [validation-matrix.md](validation-matrix.md)
- [validation-artifacts/latest-mcp-lifecycle.json](validation-artifacts/latest-mcp-lifecycle.json)

## Scope Boundaries

- Validation is executed via MCP tools, not one-off manual chain calls.
- Wallet actors come from configured requester/provider mnemonics.
- Evidence here is testnet-only.

## Related Docs

- [Root README](../README.md)
- [Architecture](architecture.md)
- [State Machine](state-machine.md)
- [Deployment](deployment.md)
