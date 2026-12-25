# SealedSale: sealed-bid token launches on BNB Chain

Bots can't snipe what they can't see. Buyers commit **encrypted** cUSDCMock bids (Zama FHE). After the deadline, only the **total demand** is revealed, by Zama's threshold KMS with a proof checked on-chain. The token then launches on **Flap Pool Launch**, everyone pays the same price, no wallet can bid past the seller's public limit, and if the sale is oversubscribed, buyers get their unfilled amount back as an encrypted transfer.

BNB Privacy Hackathon entry for the **Zama track (Confidential Onchain Finance)**. The token launch goes through Flap Pool Launch.

Live site: https://sealedsale.vercel.app (BSC testnet)

## The problem
On a normal public sale, everyone can watch the bids come in. Bots use that to jump ahead or copy large buyers. Commit-reveal sales hide bids only until bidders open them in public.

## How a sale works
1. **Lock.** The seller locks the pool money in the contract before the first bid.
2. **Bid.** Each buyer's amount is encrypted in the browser and sent as an encrypted cUSDCMock transfer.
3. **Close and reveal.** After the deadline anyone can close the sale. Only the total is decrypted, and the contract checks Zama's proof.
4. **Launch.** Anyone can trigger the launch through the Flap Portal. Unsold tokens are burned.
5. **Claim.** Buyers receive tokens, and any unfilled money comes back as an encrypted transfer.

If too few people bid, the minimum isn't reached, or the launch stays stuck for 7 days, buyers can take back their full bid and the seller can take back the pool deposit.

### Who gets what
Everyone pays the same price. When bids exceed the cap, each buyer pays `bid × cap ÷ total bids` and the rest is refunded. Settings of the Batch 2 sale: cap 200 cUSDC, minimum 100, at least 2 bidders, at most 100 per wallet, 200,000 tokens for buyers and 800,000 for the pool.

| Example (total 280, cap 200) | Bid counted | Pays | Refund |
|---|---|---|---|
| A bids 80 | 80 | 57.14 | 22.86 |
| B tries 1,000 | 100 (wallet limit) | 71.43 | 28.57 |
| C bids 100 | 100 | 71.43 | 28.57 |

## What stays private
| | Who can see it |
|---|---|
| One buyer's bid, before settlement | Only that buyer. The seller can't, and neither can we |
| Running total | Nobody |
| Final total | Everyone, once, after the deadline |
| Who bid, and how many bidders | Everyone |
| Tokens a buyer claims | Everyone, because the launched token is a normal public token |

## What makes it different
Other hackathon entries as we read them on 2026-12-20; they may have changed since.

| | SealedSale | ZeroBook Launch | SealedRate |
|---|---|---|---|
| Who can see individual bids before settlement | **Only the buyer** | The operator ("the operator knows the orders", their README) | Nobody (FHE) |
| How the result is revealed | Zama **threshold** KMS, proof checked on-chain (`FHE.checkSignatures`) | Operator-generated ZK proof | Zama KMS |
| Token launch | Through the Flap Portal contract | Flap in fork tests; web demo is a browser simulation | No token launch |
| Settlement asset | cUSDCMock (ERC-7984) on BSC testnet | Simulated ledger | cUSDCMock |

## Known limits
- **A bid can be worked out after its owner claims,** because the claimed tokens and the total are public. Bids are hidden while the sale is running, not forever.
- **The wallet limit applies to wallets, not people.** Someone can still split money across several wallets.
- **Empty bids count as bidders.** Someone could use them to reach the minimum number of bidders, which can expose a lone real bid as the total.
- **The money raised doesn't fund the pool.** It goes to the seller, and the pool uses the deposit locked at the start.
- **Bids can't be withdrawn** before the sale settles.
- **Testnet only.** The contract has not been audited and uses test money.

## Live on BSC testnet
| What | Address |
|---|---|
| SealedSale (Batch 2 sale, finished) | [`0x8eE58EFC55eB01bF4Aa50145aD67dcd5099731e8`](https://testnet.bscscan.com/address/0x8eE58EFC55eB01bF4Aa50145aD67dcd5099731e8) |
| Launched token | [`0x6A60A9371171EC2C9F4c245c0B1F16706Fe37777`](https://testnet.bscscan.com/address/0x6A60A9371171EC2C9F4c245c0B1F16706Fe37777) |
| Flap pool | [`0x3bA0921D7CC9566712d6aCb4ddD4542B363bD3e7`](https://testnet.bscscan.com/address/0x3bA0921D7CC9566712d6aCb4ddD4542B363bD3e7) |
| cUSDCMock (Zama) | `0xbD875FBC6048461f703691793049Da082CeF9e78` |
| Flap Portal v1.3.0 | `0x000042108465206185A077Edc3F3fd2b49060000` |
| Flap test USD (pool money) | `0x190C989D5665a0e404B444b53CAE9AbCfb600157` |

- ✅ **31/31 tests pass:** 27 unit tests, plus 4 against the live Flap Portal and cUSDCMock on a fork.
- ✅ **Batch 1, a sale that missed its minimum:** bids, close, reveal and full encrypted refunds, all live ([transactions](docs/LIVE_PROOF_BATCH1.md)).
- ✅ **Batch 2, a sale that succeeds (2026-12-25):** three encrypted bids, a 280 total verified on-chain, the Flap launch, then token claims and encrypted refunds, all live ([28 transactions](docs/LIVE_PROOF.md)). Buyer A's steps, the reveal and the launch went through the public website. Refunds and balances match the example table above.
- ⏳ **Source verification on BscScan:** not done yet.

## Docs
- Contract: [`contracts/src/SealedSale.sol`](contracts/src/SealedSale.sol)
- Design and privacy in detail: `docs/DESIGN.md`
- Test results: `docs/TEST_RESULTS.md`
- How to repeat the live run: `docs/TESTNET_PROOF.md`
- Sponsor resources reused: `docs/RESOURCES.md`

## Build and test
```bash
cd contracts
forge soldeer install && git submodule update --init --recursive
BNB_SMART_CHAIN_TESTNET_RPC_URL=https://bsc-testnet-rpc.publicnode.com forge test -vv
```

## Web app
```bash
cd web && npm ci && npm run dev     # http://localhost:3000
npm run lint && npm run build
```
Bids are encrypted in the browser, so the plain amount never reaches a server. The page reads chain 97 directly and asks for a wallet only when you press a button that sends a transaction. On Vercel, set the root directory to `web` and keep "Include files outside the root directory" on, because the build reads `docs/LIVE_PROOF.md`.

## Credits
Built on Zama `@fhevm/solidity` and `@fhevm/forge` (BSD-3-Clause-Clear), OpenZeppelin Contracts and Confidential Contracts (MIT), and Flap Pool Launch interfaces (MIT, `flap-sh/FlapPoolLaunchVaultExample`).
