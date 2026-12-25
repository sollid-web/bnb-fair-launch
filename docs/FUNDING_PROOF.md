# Pool deposit in tBNB: why it takes 1.6

> **No longer needed (2026-12-25).** The Portal also accepts Flap's free test dollar, so the live run uses that and tBNB only pays for gas and the 0.005 salt fee. This page stays as the record for a tBNB pool.

Run on 2026-12-22 against a live fork of BSC testnet, around block 149,999,500. Split: 80% of the supply to the Flap pool, 20% to bidders, as in [`Deploy.s.sol`](../contracts/script/Deploy.s.sol). Test: [`SealedSale.fork.t.sol`](../contracts/test/fork/SealedSale.fork.t.sol), which launches through the Flap Portal at `0x000042108465206185A077Edc3F3fd2b49060000`.

Flap's minimum is $750 × total supply ÷ tokens in the pool = $750 × 1,000,000 ÷ 800,000 = **$937.50**. The Portal prices tBNB at $600 (`launchQuoteConfig`), so the minimum is **1.5625 tBNB**. The script uses 1.6 to leave a small margin.

## Reserve 1.6 tBNB: passes

```
$ RESERVE_WEI=1600000000000000000 forge test -vv --match-path test/fork/SealedSale.fork.t.sol
Ran 2 tests for test/fork/SealedSale.fork.t.sol:SealedSaleForkTest
[PASS] test_fork_oversubscribed_bidRevealLaunchClaimRefund() (gas: 19513458)
[PASS] test_fork_undersubscribed_burnsUnsoldThroughTaxToken() (gas: 18884830)
Suite result: ok. 2 passed; 0 failed; 0 skipped; finished in 27.42s (20.54s CPU time)
Ran 1 test suite in 27.43s (27.42s CPU time): 2 tests passed, 0 failed, 0 skipped (2 total tests)
```

## Reserve 1.55 tBNB: the Flap Portal rejects the launch

```
$ RESERVE_WEI=1550000000000000000 forge test -vv --match-path test/fork/SealedSale.fork.t.sol
Ran 2 tests for test/fork/SealedSale.fork.t.sol:SealedSaleForkTest
[FAIL: custom error 0xa32ef056: 0000000000000000000000000000000000000000000000326a57b8a619480000000000000000000000000000000000000000000000000032d26d12e980b60000] test_fork_oversubscribed_bidRevealLaunchClaimRefund() (gas: 15444898)
[FAIL: custom error 0xa32ef056: 0000000000000000000000000000000000000000000000326a57b8a619480000000000000000000000000000000000000000000000000032d26d12e980b60000] test_fork_undersubscribed_burnsUnsoldThroughTaxToken() (gas: 15442547)
Suite result: FAILED. 0 passed; 2 failed; 0 skipped; finished in 25.29s (15.75s CPU time)
Ran 1 test suite in 25.29s (25.29s CPU time): 0 tests passed, 2 failed, 0 skipped (2 total tests)
```

The two values in Flap's error are 18-decimal USD: offered **$930.00**, minimum **$937.50**.

## Reproduce

```bash
cd contracts && forge soldeer install
export BNB_SMART_CHAIN_TESTNET_RPC_URL=https://bsc-testnet-rpc.publicnode.com
RESERVE_WEI=1600000000000000000 forge test -vv --match-path test/fork/SealedSale.fork.t.sol
```
