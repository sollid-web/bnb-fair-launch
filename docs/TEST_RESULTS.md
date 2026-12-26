# Test results

Run on 2026-12-26.

| What | Result |
|---|---|
| Contract tests | 36 of 36 pass |
| Contract tests against a copy of BSC testnet, with the real Flap Portal and cUSDCMock | 4 of 4 pass |
| Full rehearsal on a local copy of BSC testnet | 45 of 45 checks pass |

Contract tests cover:
- **Privacy:** only the buyer can read their bid and tokens, and nobody can read the total early.
- **Money:** exact shares and refunds, every claim paid in full across 200 random sets of bids, and full refunds when a sale fails.
- **Theft:** forged totals, reused proofs, double claims, double refunds, and moving another buyer's tokens.
- **Stuck sales:** refunds after 7 days if the reveal or launch never happens.

The rehearsal uses the same contracts, scripts and SDK as the live run. With the contract deliberately broken in four ways, it reported a failure for the three it reached before we stopped it: a seller who could read bids, double claims and wrong token amounts.

## Zama's limits per transaction
| | Total work (limit 20,000,000) | Longest chain (limit 5,000,000) |
|---|---|---|
| Heaviest call: `claim` | 5.0 million | 3.5 million |

The largest transaction uses about 8.4 million gas, under BNB Chain's limit of 16.8 million.

## What these tests don't prove
Zama's test library plays the key network in all of them, so nothing is truly encrypted. Only a live run proves that part: see [LIVE_PROOF.md](LIVE_PROOF.md).

## Run them
[LOCAL_REHEARSAL.md](LOCAL_REHEARSAL.md)
