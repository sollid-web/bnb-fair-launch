# SealedSale: sealed-bid token launches on BNB Chain

Bots can't snipe what they can't see. Buyers commit **encrypted** cUSDCMock bids (Zama FHE). After the deadline, only the **total demand** is revealed, by Zama's threshold KMS with a proof checked on-chain. The token then launches on **Flap Pool Launch**, everyone pays the same price, no wallet can bid past the seller's public limit, and oversubscribed buyers get their unfilled amount back as an encrypted transfer.

BNB Privacy Hackathon entry for the **Zama track (Confidential Onchain Finance)**. The token launch goes through Flap Pool Launch.

## What makes it different
| | SealedSale | ZeroBook Launch | SealedRate |
|---|---|---|---|
| Who can see individual bids before settlement | **Nobody**, not even us: only the buyer holds decryption rights | The operator ("the operator knows the orders", their README) | Nobody (FHE) |
| How the result is revealed | Zama **threshold** KMS, proof checked on-chain (`FHE.checkSignatures`) | Operator-generated ZK proof | Zama KMS |
| Token launch | Through the real Flap Portal contract. Tested on a fork of BSC testnet; the live run is pending | Flap in fork tests; web demo is a browser simulation | No token launch |
| Settlement asset | Real cUSDCMock (ERC-7984) | Simulated ledger | cUSDCMock |

## Status
- ✅ Phase 1: assumptions verified on BSC testnet (`docs/PHASE1_VERIFICATION.md`)
- ✅ Gate 2A: 21/21 tests, including the full flow against the **live** Flap Portal and **live** cUSDCMock on a fork (`docs/TEST_RESULTS.md`)
- ✅ Batch 1, live on BSC testnet: encrypted bids, close, KMS reveal and encrypted refunds (`docs/LIVE_PROOF_BATCH1.md`)
- ✅ Limit per wallet, applied to encrypted bids: 27/27 tests pass, not on the live chain yet
- ⏳ Batch 2, live on BSC testnet: Flap launch and token claims (`docs/TESTNET_PROOF.md`)

- ✅ Web app (`web/`): works without a wallet; the proof banner stays "pending" until `docs/LIVE_PROOF.md` holds real transaction hashes

## Docs
- How it works and what stays private: `docs/DESIGN.md`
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
