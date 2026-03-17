# Escrow Lifecycle Validation Matrix

Generated At: 2026-03-17T20:25:11.052Z
Network: testnet
Contract: EQBZzEOVST2rAiobXPH6a5qOU84Dty0QU0RCSL1o29K_OsKz
Requester: EQDtQpZ0Txd68TE58jGiQDl2aum3vFGFM03kblW-vGIlWI3G
Provider: EQCPzMmEi77L0XcxwCiv1p6BCoIsObp5-iooZ4oemqjABkBk
Default Action Gas (nanoTON): 50000000

| Scenario | Expected | Result | Evidence |
|---|---|---|---|
| malformed TON address fails | propose_contract returns validation error | PASS | log#1 code=PROPOSE_CONTRACT_FAILED |
| zero amount fails | propose_contract rejects amountTon=0 | PASS | log#2 code=PROPOSE_CONTRACT_FAILED |
| deliveryDeadlineUnix <= acceptDeadlineUnix fails | propose_contract rejects invalid deadline ordering | PASS | log#3 code=PROPOSE_CONTRACT_FAILED |
| invalid escrowId parse fails | check_contract_status rejects escrowId=0 | PASS | log#4 code=CHECK_CONTRACT_STATUS_FAILED |
| happy path lifecycle | Created -> Accepted -> Delivered -> Completed | PASS | escrowId=28 logs=#5,#6,#7,#8,#9,#10,#11,#12 |
| requester cannot accept | accept_contract rejected when executed by requester role | PASS | escrowId=29 logs=#13,#14,#15 |
| provider cannot finalize | finalize_payment rejected when executed by provider role | PASS | escrowId=30 logs=#16,#17,#18,#19,#20 |
| submit before accept fails | submit_delivery rejected in Created state | PASS | escrowId=31 logs=#21,#22,#23 |
| finalize before delivery fails | finalize_payment rejected in Accepted state | PASS | escrowId=32 logs=#24,#25,#26,#27 |
| accept after deadline fails | accept_contract rejected after accept deadline | PASS | escrowId=33 logs=#28,#29,#30 |
| submit after delivery deadline fails | submit_delivery rejected after delivery deadline | PASS | escrowId=34 logs=#31,#32,#33,#34 |
| double accept fails | second accept_contract is rejected | PASS | escrowId=35 logs=#35,#36,#37,#38 |
| double finalize fails | second finalize_payment is rejected | PASS | escrowId=36 logs=#39,#40,#41,#42,#43,#44 |
| invalid escrowId not found fails | accept_contract rejects unknown positive escrowId | PASS | escrowId=999999999999999 log#45 code=ACCEPT_CONTRACT_FAILED |

## Evidence File

- `docs/validation-artifacts/latest-mcp-lifecycle.json`
