# Design: SealedSale (as built, Phase 2)

Contract: `contracts/src/SealedSale.sol`. Tests: `contracts/test/`. Results: `docs/TEST_RESULTS.md`.

## Mechanism (one only)
**Fixed-price sealed sale with pro-rata fill.**
- Price = `cap / saleSupply`, public.
- Each buyer's spend is an encrypted cUSDCMock amount (ERC-7984).
- If total demand > cap, every buyer is filled pro-rata at the same price.
- If total demand is between `minRaise` and `cap`, everyone is filled 100% and unsold sale tokens are burned.
- Optional limit per wallet (`maxBidPerWallet`, 0 = none), public before bidding. The contract applies it with `FHE.min` while the bid is encrypted. Only the part that fits is taken, the call never reverts because of it, and nobody else can tell who reached it.
- Below `minRaise`, or with fewer than `minBidders` buyers, the sale fails and everyone gets a full encrypted refund.

## Who can see what
| Data | Before close | After close | Who can decrypt |
|---|---|---|---|
| A buyer's bid | Encrypted | Encrypted | **That buyer only** (`FHE.allow(bid, buyer)`). Creator, deployer, other buyers and the public have no ACL access. Tested in `test_onlyTheBuyerCanDecryptTheirBid` |
| Running total | Encrypted, contract-only | **Public**, once | Zama KMS threshold decryption; accepted only with a KMS proof (`FHE.checkSignatures`) against the stored handle |
| Refund (oversubscribed) | n/a | Sent as an **encrypted** ERC-7984 transfer, never decrypted on-chain | Buyer |
| Token allocation | n/a | Public when that buyer claims (launched token is a public ERC-20) | Everyone |
| Addresses, timing, bidder count | Public | Public | Everyone |

### Four caveats stated precisely (no hand-waving)
1. **A refund is not decrypted, but it can be derived once the buyer claims.** When oversubscribed, allocation ∝ bid. So the public allocation plus the public total reveal the bid, and the refund, at claim time. What FHE buys us is that nothing is visible **before launch**, which is when sniping and copy-trading happen. Hiding post-launch holdings would need a confidential wrapper of the launched token; that's out of scope.
2. **`minBidders` cannot stop sybils.** Bids may be encrypted zeros (indistinguishable on-chain), so an attacker can add zero-bid wallets to reach `minBidders` and get a lone real bid revealed as the total. `minBidders` only protects against accidentally small crowds.
3. **The limit is per wallet, not per person.** Someone can split a large bid across several wallets. Stopping that needs identity checks, which we don't have.
4. **Loading cUSDC is public.** Wrapping USDC shows its amount. In Batch 1 our site wrapped exactly the bid, which gave the bid away. The site and the operator script now wrap the same amount for every bidder: the wallet limit, or the sale cap when there is no limit. Without a limit, a bid above the cap wraps a whole multiple of it, so its rough size shows. Someone who wraps their own amount and calls the contract directly can still give their bid away.

## Decryption (why some flows are two transactions)
Zama decryption is asynchronous: a handle is marked publicly decryptable in tx 1, the value and KMS proof are fetched off-chain from `relayer.testnet.zama.org`, and they are submitted in tx 2. So the requested flows map to:

| Requested flow | Calls | Who |
|---|---|---|
| 1. bid | `bid(encAmount, proof)` (after `cUSDCMock.setOperator(sale, until)`) | Buyer |
| 2. close & reveal total | `close()` → off-chain public decrypt → `revealTotal(total, proof)` | Anyone |
| 3. launch on Flap | `launchOnFlap()` | Anyone |
| 4. claim & refund | `requestClaim()` (sends encrypted refund, marks allocation decryptable) → off-chain public decrypt → `claim(buyer, alloc, proof)` | Buyer, then anyone |
| Failure | `refund()` (encrypted, full bid), `withdrawReserve()` (creator), `failAfterTimeout()` | Buyer / creator / anyone |

## Liquidity is decoupled from settlement
- The creator locks the pool deposit (`liquidityReserve`) **at deployment, before the first bid**. It can be native BNB or any ERC-20 the Portal accepts (`quoteToken`). On testnet we use Flap's test dollar `0x190C989D5665a0e404B444b53CAE9AbCfb600157`, which anyone can mint for free.
- It must clear Flap's creation floor: $750 × totalSupply / poolToken (Flap docs). With 80% of the supply in the pool that is $937.50. We deposit 1,000. On a fork, 937 reverts, and after the timeout everyone gets their money back (`test_fork_usdPoolBelowFloor_everyoneGetsTheirMoneyBack`).
- cUSDCMock proceeds (`min(total, cap)`, already public via the reveal) are paid to the creator as a **confidential transfer** and are never converted into pool liquidity.
- The cUSDCMock sale price and the pool's opening price are therefore two independent, public numbers. The creator chooses both.
- If the floor rises above the reserve before launch (e.g. the BNB price drops), `launchOnFlap()` reverts. After `SETTLEMENT_TIMEOUT` (7 days from close), anyone can fail the sale: buyers get full refunds and the creator gets the reserve back.

## Flap integration
- The sale contract locks its own salt in the constructor and calls the live Portal's `launchTaxTokenV2` as an ordinary caller. This needs **no Flap factory enablement**. It was proven on a fork of the live Portal v1.3.0 with no privileged calls.
- Supply: `saleSupply` comes back to the sale via Flap's `IStrategy.initializeDistribution` callback (EXPLICIT distribution); `poolSupply` seeds the pool.
- Optional later: a `LauncherFactory` wrapper so Flap can list it as a recorded Launcher. Not built: it adds no demo value until Flap enables it.

## Demo fallback
- **A. Pre-seeded live sale:** a full sale run on BSC testnet before submission, with every tx hash in `docs/TESTNET_PROOF.md`.
- **B. Live run:** a fresh sale with a short window.
- **C. Offline:** `forge test`, output in `docs/TEST_RESULTS.md`.

## Out of scope
Dutch or uniform-price discovery, confidential post-launch holdings, vaults/tax dividends, admin dashboards, vesting, Four.meme (until its requirements are supplied), mainnet.
