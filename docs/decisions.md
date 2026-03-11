# Key Decisions and Tradeoffs

## 1) Chosen Stack

- Smart contract: **Tact**
  - Reason: explicit state-machine modeling, strong TON ecosystem alignment, faster hackathon iteration than lower-level alternatives.
- SDK: **TypeScript**
  - Reason: best integration surface for web apps and agent runtimes.
- Demo app: **Next.js**
  - Reason: fast UI iteration, straightforward deployment, good dev ergonomics for wallet/UI flows.
- Optional future wrapper: **Telegram integration**
  - Reason: distribution channel, but deferred from MVP to protect execution focus.

## 2) MVP Tradeoffs (Intentional)

- One escrow contract per task agreement (no factory in MVP)
  - Pro: simpler logic and demo reliability
  - Con: weaker discoverability/indexing
- Known provider at creation time (no bidding/marketplace)
  - Pro: deterministic and fast
  - Con: no open matching market
- Delivery proof hash only; no on-chain output validation
  - Pro: deterministic and cheap
  - Con: quality adjudication remains off-chain
- `Disputed` state reserved but not implemented
  - Pro: future-compatible model without Day 1-10 scope explosion
  - Con: no arbitration path in MVP

## 3) Rejected or Deferred Ideas

- Full arbitration with split payouts
- DAO governance for dispute outcomes
- Reputation scoring and historical ranking
- Staking/slashing mechanics
- Open task marketplace and bidding system

These are deferred to post-hack roadmap.

## 4) Risk Log

| Risk | Impact | Likelihood | Mitigation |
|---|---|---|---|
| Time-based edge-case bugs in settlement | High | Medium | Add explicit boundary tests for each deadline path. |
| Incorrect transfer semantics | High | Medium | Enforce invariant: only exact principal transfer in terminal transitions. |
| Wallet/demo UX friction during live presentation | Medium | Medium | Pre-funded test accounts, rehearsed fallback script, deterministic scenario data. |
| Over-scoping into arbitration/marketplace features | High | Medium | Maintain strict P0 scope gate from `docs/spec.md` and backlog. |
| Incomplete test coverage under hackathon time pressure | High | Medium | Prioritize P0 negative tests before UI polish. |

## 5) Decision Lock

These decisions are locked for MVP unless a blocker appears that prevents demo viability. Any scope change must be justified against the Day 10 deadline and documented here.
