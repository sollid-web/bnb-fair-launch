# SealedSale

**A token sale where nobody can see your bid.**

In a public token sale, everyone watches the bids arrive. Big bids scare off or sway other buyers, and bots copy or jump ahead of them. SealedSale encrypts every bid. Only the total is ever revealed, then the token launches on Flap.

BNB Chain Privacy Hackathon, **Zama track: Confidential Onchain Finance**. Site: https://sealedsale.vercel.app (BSC testnet, test money only)

## How it works
1. **Bid.** Your amount is encrypted in your browser. The seller can't see it, and neither can we.
2. **Reveal.** When bidding ends, Zama's key network decrypts only the total. The contract checks the proof.
3. **Launch.** One transaction creates the token and its trading pool on Flap.
4. **Claim.** One transaction pays your tokens and any refund. Both amounts stay encrypted.

Everyone pays the same price. If bids add up to more than the sale needs, everyone gets the same share of what they bid and the rest is refunded. If the sale fails, everyone gets their full bid back.

## Who can see what
| | Who can see it |
|---|---|
| Your bid | Only you |
| Your refund | Only you |
| Tokens you claimed | Only you, until you convert some to public tokens to trade |
| Total raised | Nobody while bidding is open, then everyone |
| Who bid, and how many bidders | Everyone |

## Why it needs FHE
The contract adds up, caps and shares out amounts it can't read. Fully homomorphic encryption (FHE) makes that possible: no operator sees the bids, and bidders never have to open them.

## Built with
| Part | What we use |
|---|---|
| Encrypted bids, limits, shares and refunds | Zama Protocol (`@fhevm/solidity`, `@zama-fhe/sdk`) |
| Payments | cUSDCMock, Zama's confidential test USDC |
| Private tokens | OpenZeppelin Confidential Contracts (ERC-7984 wrapper) |
| Token and trading pool | Flap Pool Launch |

## Status
- **Tests:** 40 contract tests pass, 4 of them against a copy of BSC testnet with the real Flap and cUSDCMock contracts.
- **Rehearsal:** 45 checks pass on a local copy of BSC testnet, covering full sales, failed sales and theft attempts.
- **Live run:** see [docs/LIVE_PROOF.md](docs/LIVE_PROOF.md).

## Known limits
- If you convert **all** your tokens to public ones, anyone can work out your bid.
- The bid limit is per wallet. One person can use several wallets.
- Empty bids count as bidders, so someone could use them to reach the minimum and expose a lone real bid as the total.
- Bids can't be withdrawn while a sale is running.
- The code has not been audited. It is not ready for real money.

## Run it
[docs/LOCAL_REHEARSAL.md](docs/LOCAL_REHEARSAL.md) has the full setup. It needs no wallet and costs nothing.

```bash
cd ops
node local.mjs rehearse   # every check
node local.mjs web 3      # the website, with a 3-minute sale
```

Contract tests:

```bash
cd contracts
BNB_SMART_CHAIN_TESTNET_RPC_URL=https://bsc-testnet-rpc.publicnode.com forge test
```

## Read more
- [Contract](contracts/src/SealedSale.sol)
- [Design and privacy in detail](docs/DESIGN.md)
- [Test results](docs/TEST_RESULTS.md)

Flap interfaces come from `flap-sh/FlapPoolLaunchVaultExample` (MIT).
