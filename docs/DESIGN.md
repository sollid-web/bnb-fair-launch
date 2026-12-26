# Design

Contract: [`SealedSale.sol`](../contracts/src/SealedSale.sol). Results: [TEST_RESULTS.md](TEST_RESULTS.md).

## The sale
- The price is public: `cap ÷ tokens for sale`.
- If bids total more than the cap, each buyer pays `bid × cap ÷ total` and gets the rest back.
- If bids total between the minimum and the cap, everyone is filled in full and unsold tokens are burned.
- Below the minimum, or with too few bidders, the sale fails and everyone gets a full refund.
- Each wallet has a public limit. The contract applies it while the bid is encrypted, so nobody else can tell who reached it.

Example with a cap of 200 cUSDC, a limit of 100 and 200,000 tokens for sale:

| Buyer | Bid counted | Pays | Refund | Tokens |
|---|---|---|---|---|
| A bids 80 | 80 | 57.14 | 22.86 | 57,142.86 |
| B tries 1,000 | 100 (wallet limit) | 71.43 | 28.57 | 71,428.57 |
| C bids 100 | 100 | 71.43 | 28.57 | 71,428.57 |

## Steps
| Step | Contract call | Who |
|---|---|---|
| Bid | `bid(encryptedAmount, proof)`, after letting the sale collect cUSDCMock | Buyer |
| Reveal | `close()`, then Zama's key network signs the total, then `revealTotal(total, proof)` | Anyone |
| Launch | `launchOnFlap()` | Anyone |
| Claim | `claim()` pays private tokens and the encrypted refund | Buyer |
| Convert | `unwrap`, then Zama's key network signs the amount, then `finalizeUnwrap` | Buyer |
| If the sale fails | `refund()`, `withdrawReserve()` | Buyer, seller |
| If it is stuck for 7 days | `failAfterTimeout()`, which allows refunds | Anyone |

Reveal and convert take two transactions because Zama decrypts outside the chain. The contract accepts only a result signed for the exact encrypted value it stored.

## What is encrypted
| Data | Who can decrypt it |
|---|---|
| A buyer's bid | That buyer. The seller, the deployer and other buyers have no access |
| Running total | Nobody |
| Final total | Everyone, once, after bidding closes |
| Refund, and private token balance | That buyer |
| Amount converted to public tokens | Everyone |
| Addresses, timing and bidder count | Always public |

## Limits
1. **Converting everything reveals the bid.** A buyer's share is proportional to their bid, so their full public amount plus the public total gives the bid away.
2. **Empty bids count.** They look like any other bid, so someone could add them to reach the minimum number of bidders and expose a lone real bid as the total.
3. **The limit is per wallet, not per person.** Stopping several wallets would need identity checks.
4. **Loading cUSDC is public.** Our site loads the same amount for every bidder, so it doesn't show the bid. Someone who loads their own amount and calls the contract directly can still give theirs away.

## Private tokens
At launch the sold tokens go into an OpenZeppelin ERC-7984 wrapper, backed 1:1 by the public token. We added no logic to it. A small factory creates the wrapper, because both contracts together would exceed the contract size limit. The factory has no owner and holds no funds.

## Flap launch
- The seller locks the pool deposit when deploying, before the first bid. On testnet it is 1,000 of Flap's free test dollars.
- Flap's minimum is $750 × total supply ÷ tokens in the pool. With 80% of the supply in the pool, that is $937.50.
- The sale calls Flap's Portal directly and needs no special permission from Flap.
- The money raised goes to the seller as a confidential transfer. It does not fund the pool, so the sale price and the pool's opening price are separate public numbers.

## Path to mainnet
Security audit, source verification, a real stablecoin with a confidential form on BNB Chain, and seller settings chosen per sale.
