# Delivery Backlog (Day 1-10)

## Priority Legend

- `P0`: must ship for MVP demo
- `P1`: high-value hardening if time allows
- `P2`: post-demo or stretch

## Epic E1: Foundation and Spec Lock

| ID | User Story | Priority | Acceptance Criteria | Dependencies | Suggested Day |
|---|---|---|---|---|---|
| E1-S1 | As a team, we need a finalized product spec so implementation has no ambiguity. | P0 | `docs/spec.md` defines scope, actors, lifecycle, validations, assumptions, success metrics. | None | Day 1 |
| E1-S2 | As a team, we need a locked state machine to avoid logic drift during coding. | P0 | `docs/state-machine.md` contains allowed/forbidden transitions, permissions, terminal states, timeout rules. | E1-S1 | Day 1 |
| E1-S3 | As a team, we need scaffolded monorepo layout to start parallel workstreams. | P0 | `contracts`, `sdk`, `apps/demo-web`, `docs` folders exist with placeholder files. | None | Day 1 |

## Epic E2: Contract MVP (Tact)

| ID | User Story | Priority | Acceptance Criteria | Dependencies | Suggested Day |
|---|---|---|---|---|---|
| E2-S1 | As a requester, I can create and fund an escrow with immutable terms. | P0 | Contract init stores terms; invalid params rejected (`amount>0`, valid deadlines, distinct roles). | E1-S1 | Day 2 |
| E2-S2 | As a provider, I can accept an escrow before acceptance deadline. | P0 | `acceptEscrow` enforces sender+state+time checks and transitions `Created->Accepted`. | E2-S1 | Day 2 |
| E2-S3 | As a provider, I can submit one delivery proof before delivery deadline. | P0 | `submitDeliveryProof` stores hash and timestamp, transitions `Accepted->Delivered`. | E2-S2 | Day 3 |
| E2-S4 | As a requester, I can approve delivery and release funds. | P0 | `approveDelivery` transitions `Delivered->Completed`, transfers exact principal to provider. | E2-S3 | Day 3 |
| E2-S5 | As a provider, I can claim release after requester timeout. | P0 | `claimTimeoutRelease` enforces timeout and performs exact transfer. | E2-S3 | Day 3 |
| E2-S6 | As a requester, I can refund expired or unaccepted escrow. | P0 | `refundExpired` handles `Created` and `Accepted` timeout branches; transitions to `Refunded`. | E2-S2 | Day 4 |
| E2-S7 | As an integrator, I can read escrow state via getters. | P0 | Getters expose full escrow tuple and helper reads. | E2-S1 | Day 4 |
| E2-S8 | As a maintainer, I need guardrail tests for unauthorized and invalid transitions. | P0 | Contract tests cover all valid transitions and key revert cases. | E2-S1..E2-S7 | Day 4 |

## Epic E3: SDK MVP (TypeScript)

| ID | User Story | Priority | Acceptance Criteria | Dependencies | Suggested Day |
|---|---|---|---|---|---|
| E3-S1 | As a developer, I can create typed clients for contract actions. | P0 | SDK exports methods: create/accept/submit/approve/claim/refund/getters. | E2-S1..E2-S7 | Day 5 |
| E3-S2 | As a developer, I can consume normalized read models in app code. | P0 | SDK maps raw getter data into typed interfaces. | E3-S1 | Day 5 |
| E3-S3 | As a developer, I can run a scripted happy path example. | P0 | `sdk/examples` contains runnable example for full happy flow. | E3-S1 | Day 6 |
| E3-S4 | As a developer, I get predictable error handling. | P1 | SDK surfaces typed errors/reason codes for common failure cases. | E3-S1 | Day 6 |

## Epic E4: Demo Web App (Next.js)

| ID | User Story | Priority | Acceptance Criteria | Dependencies | Suggested Day |
|---|---|---|---|---|---|
| E4-S1 | As a judge, I can see requester and provider roles in one UI. | P0 | Role toggle or two-pane view for both actors. | E3-S1 | Day 6 |
| E4-S2 | As a requester, I can create escrow and see on-chain state updates. | P0 | Form + transaction trigger + status polling via SDK getters. | E4-S1 | Day 7 |
| E4-S3 | As a provider, I can accept and submit delivery proof from UI. | P0 | Accept and submit actions wired to contract; state visibly changes. | E4-S2 | Day 7 |
| E4-S4 | As either actor, I can trigger settlement/refund paths for demo. | P0 | Approve, timeout claim, refund actions exposed with clear preconditions. | E4-S3 | Day 8 |
| E4-S5 | As a judge, I can understand each transaction quickly. | P1 | UI timeline shows tx hash, actor, state before/after, rule triggered. | E4-S4 | Day 8 |

## Epic E5: QA, Security Pass, and Demo Packaging

| ID | User Story | Priority | Acceptance Criteria | Dependencies | Suggested Day |
|---|---|---|---|---|---|
| E5-S1 | As a team, we need deterministic end-to-end demo reliability. | P0 | Runbook executes happy path + refund/timeout without ad-hoc fixes. | E2, E3, E4 | Day 9 |
| E5-S2 | As a team, we need a concise architecture and decision narrative for judges. | P0 | `docs/architecture.md`, `docs/decisions.md`, `docs/demo-flow.md` aligned with shipped behavior. | E1, E4 | Day 9 |
| E5-S3 | As a team, we need basic security sanity checks. | P1 | Checklist completed: auth checks, one-time payout invariant, no unsafe send mode usage. | E2 | Day 9 |
| E5-S4 | As presenters, we need a 60-90 second script and fallback plan. | P0 | Script rehearsed, fallback path prepared if wallet/network issues occur. | E4-S4 | Day 10 |
| E5-S5 | As maintainers, we need post-hack extension roadmap. | P2 | Deferred items prioritized in `docs/decisions.md` and backlog appendix. | E1 | Day 10 |

## Day-by-Day Execution Plan

- Day 1: scope lock, docs, repo scaffold
- Day 2: contract init + accept
- Day 3: delivery + settlement paths
- Day 4: refund path + contract tests + getters
- Day 5: SDK typed client + reads
- Day 6: SDK example + demo app skeleton
- Day 7: complete happy path UI integration
- Day 8: timeout/refund UI + transaction timeline
- Day 9: QA, security pass, pitch materials
- Day 10: final rehearsal and submission hardening
