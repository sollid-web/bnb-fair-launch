# Design: confidentiality spec (draft for approval, no code yet)

## Mechanism: one sale type only
**Fixed-price sealed sale with pro-rata fill.** Price per token is public. Each buyer's spend is encrypted. If demand exceeds supply, everyone is filled pro-rata at the same price. No Dutch auction, no price discovery and no custom tokenomics. Uniform price falls out of the design, and a "highest bidder" leak can't occur.

## Who sees what
| Data | During sale | After close | Who can decrypt |
|---|---|---|---|
| Each buyer's spend (cUSDCMock) | Encrypted (`euint64`, ERC-7984 transfer) | Encrypted | The buyer only (user decryption via `FHE.allow`) |
| Total demand | Encrypted | **Public** (one public decryption, KMS proof checked on-chain) | Everyone, after `close()` |
| Fill ratio, launch go/no-go | n/a | Public, computed from the revealed total | Everyone |
| Buyer's refund (unfilled part) | n/a | Encrypted, paid as a confidential cUSDCMock transfer, **never decrypted** | The buyer only |
| Buyer's token allocation | n/a | Made public **only when that buyer claims** (launched token is a public ERC-20) | Everyone, at claim time |
| Addresses, timing, number of bids | Public (chain metadata) | Public | Everyone |

## Decryption path
Settlement uses **public decryption** (Zama KMS threshold network via `relayer.testnet.zama.org`). It never uses a trusted operator: no party, including us, can read a bid before close.
`close()` → `FHE.makePubliclyDecryptable(totalDemand)` → anyone fetches `(clear, proof)` off-chain → `settle(clear, proof)` checks `FHE.checkSignatures` against the **stored** handle and advances the stage once.
Per-buyer claim works the same way: `requestClaim()` marks that buyer's allocation decryptable, then `claim(clear, proof)`.

## Flow (exactly four user steps)
1. **Bid**: encrypt amount in browser → `bid(encAmount, proof)`; contract pulls cUSDCMock with `confidentialTransferFrom` and credits the **amount actually transferred**.
2. **Close & reveal**: after the deadline, `close()`, then `settle(total, proof)`.
3. **Launch**: if `total ≥ minRaise` (public, after reveal) → contract calls Flap `launchTaxTokenV2` with creator-seeded tBNB liquidity (≥ floor) and keeps the sale allocation of the supply. Otherwise the stage becomes `Failed`.
4. **Claim / refund**: buyers claim tokens (allocation = `spend × saleTokens / max(total, cap)` via `FHE.mulDiv` with the plaintext divisor) and get the encrypted unfilled remainder back. If `Failed`, full encrypted refund.

## Known leaks (stated, not hidden)
- With very few buyers, the revealed total ≈ an individual spend. Mitigation: `minBidders` before `close()` is allowed (bid count is public anyway).
- Claiming reveals that buyer's allocation, and so their spend when oversubscribed. Sniping protection holds because nothing is visible until launch.
- Wrapping/unwrapping USDCMock ↔ cUSDCMock at the edges is public.

## Demo fallback (judge flow never stalls)
- **A. Pre-seeded live sale**: a full sale run on BSC testnet before submission (bid → close → reveal → Flap launch → claim). The demo page shows every tx hash from chain reads.
- **B. Live run**: a fresh sale with a 2-minute window, driven by the judge.
- **C. Offline proof**: `forge test` fork suite (Zama + live Flap Portal bytecode), output committed in `docs/TEST_RESULTS.md`.
If B stalls (relayer or RPC), the page stays on A, which is already settled on-chain.

## Out of scope (cut)
Dutch/uniform-price discovery, confidential post-launch trading, vaults/tax dividends, Four.meme specifics (until the guide is read), mainnet.
