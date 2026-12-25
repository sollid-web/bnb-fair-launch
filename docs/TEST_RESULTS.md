# Test results

## Gate 2A: unit + live-fork tests (PASSED)

- Date: 2026-12-20. BSC testnet fork block ~149.64M. Foundry 1.5.1, solc 0.8.27, `@fhevm/solidity` 0.14.9, `@fhevm/forge` 0.14.1, OZ 5.6.1, OZ confidential 0.5.3.
- Reproduce: `cd contracts && forge soldeer install && BNB_SMART_CHAIN_TESTNET_RPC_URL=https://bsc-testnet-rpc.publicnode.com forge test -vv`

```
[PASS] test_belowMinBidders_failsWithoutRevealingTheLoneBid() (gas: 1380552)
[PASS] test_belowMinRaise_failsAndRefundsInFull() (gas: 2969044)
[PASS] test_bidWithoutFunds_isCreditedZero() (gas: 1051532)
[PASS] test_claimIsNotReentrant() (gas: 4554034)
[PASS] test_distributionCallbackOnlyFromPortalDuringLaunch() (gas: 15179)
[PASS] test_doubleClaimAndDoubleRequestRevert() (gas: 3963576)
[PASS] test_doubleRefundReverts() (gas: 1410506)
[PASS] test_forgedTotalOrSwappedProofReverts() (gas: 4829670)
[PASS] test_hcuEveryFheCallFitsLiveCaps() (gas: 4380623)
[PASS] test_launchStuck_timeoutRefundsEveryoneAndReturnsReserve() (gas: 3011652)
[PASS] test_onlyTheBuyerCanDecryptTheirBid() (gas: 2023415)
[PASS] test_oversubscribed_proRataFillAndConfidentialRefund() (gas: 4645666)
[PASS] test_oversubscribed_roundingNeverShortsTheContract() (gas: 9262833)
[PASS] test_preCloseRevealAndDecryptRevert() (gas: 1061070)
[PASS] test_revealTimeout_failsSale() (gas: 2420809)
[PASS] test_timeoutCannotFailALaunchedSale() (gas: 3234901)
[PASS] test_topUpBidAccumulates() (gas: 2914813)
[PASS] test_undersubscribed_fullFillAndBurnUnsold() (gas: 3974073)
[PASS] test_zeroBids_failsWithoutRevealAndReturnsReserve() (gas: 92174)
Suite result: ok. 19 passed; 0 failed; 0 skipped; finished in 159.64ms (424.05ms CPU time)
[PASS] test_fork_oversubscribed_bidRevealLaunchClaimRefund() (gas: 20962452)
[PASS] test_fork_undersubscribed_burnsUnsoldThroughTaxToken() (gas: 20333751)
Suite result: ok. 2 passed; 0 failed; 0 skipped; finished in 32.49s (23.36s CPU time)
Ran 2 test suites in 32.49s (32.65s CPU time): 21 tests passed, 0 failed, 0 skipped (21 total tests)
```

### HCU per call vs live BSC testnet caps (HCULimit `0x7bDf…441E`: 20,000,000 per tx, 5,000,000 depth)

| Call | HCU (tx) | HCU (depth) |
|---|---|---|
| bid (first) | 586,064 | 586,032 |
| bid (top-up) | 910,032 | 803,032 |
| close | 0 | 0 |
| launchOnFlap | 586,096 | 1,334,032 |
| requestClaim (alloc + refund) | 4,428,032 | 3,093,032 (62% of depth cap) |

### Caveats
- Fork tests use fhevm-forge cleartext signers registered on the real Zama contracts. Real KMS proofs are only proven by Gate 2B (`docs/TESTNET_PROOF.md`).
- Fork test states one `forkUnknown`: cUSDCMock's pre-fork encrypted total supply, set to the USDCMock the wrapper holds. `wrap` only uses it for an overflow check, so it cannot change any assertion.

## Per-wallet limit and hidden loading (2026-12-25)
Not deployed to the live chain yet. The Batch 1 contract does not have the limit.

- **27/27 contract tests pass:** 24 unit tests and 3 against a fork of BSC testnet with the live Flap Portal v1.3.0 and live cUSDCMock.
- On the fork, with a limit of 100 cUSDC, a wallet that tries to bid 1,000 has 100 taken and gets the same tokens as two wallets bidding 100.
- With the rule switched off, 3 of the 5 new unit tests fail, so they do detect a missing limit. The other 2 cover normal bids and who can decrypt, which don't depend on it.
- **Website on a fork:** two wallets bid 80 and 35.5 cUSDC. Every public amount (mint, approve, wrap) was 100 for both, and neither bid appeared in any transaction or log.

| Call with the limit on | HCU (tx) | HCU (depth, cap 5,000,000) |
|---|---|---|
| bid (first) | 736,064 | 586,032 |
| bid (top-up) | 1,291,064 | 1,174,032 |
| launchOnFlap | 586,096 | 1,705,032 |
| requestClaim (alloc + refund) | 4,428,032 | 3,464,032 (69%) |
