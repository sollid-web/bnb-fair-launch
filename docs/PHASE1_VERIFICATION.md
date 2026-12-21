# Phase 1: verification report (2026-12-20)

Every claim below is marked **VERIFIED** (we ran it or read it on-chain), **SOURCE** (read in official/public code, not run by us), or **OPEN** (needs a human answer). No contract code beyond spikes exists yet.

## A. Zama (BSC testnet, chain 97)
| Claim | Status | Evidence |
|---|---|---|
| Zama FHEVM runs on BSC testnet | VERIFIED | Registry `zama-ai/protocol-registry/testnet.json` lists ACL `0x9Adac873…ac36`, KMS verifier, input verifier on `bsc_testnet` |
| cUSDCMock is live | VERIFIED | `0xbD875FBC6048461f703691793049Da082CeF9e78`: `name()` = "Confidential USDC (Mock)", 6 decimals; `underlying()` = USDCMock `0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC` |
| Judges can self-fund test money | VERIFIED (selector) / SOURCE (flow) | USDCMock bytecode contains `mint(address,uint256)`; SealedRate's public app mints USDCMock and wraps to cUSDCMock via `@zama-fhe/sdk` |
| Encrypted input → aggregate → public reveal → on-chain proof check works on a fork of chain 97 | VERIFIED | `spikes/test/ForkSpike.t.sol` PASS: two encrypted bids summed; decryption refused before `makePubliclyDecryptable`; `FHE.checkSignatures` accepts the true total (1000) and rejects a forged value (999) |
| Fork test ≠ real KMS | Caveat | `@fhevm/forge` swaps in cleartext code + its own signers on the fork. Real KMS proofs are only proven by a live testnet run (Phase 2 exit criterion) |
| Relayer host for live decryption | SOURCE | `@zama-fhe/sdk` uses `https://relayer.testnet.zama.org` (now allowed in the environment) |

## B. Flap (BSC testnet)
| Claim | Status | Evidence |
|---|---|---|
| Portal is live on chain 97 | VERIFIED | `0x000042108465206185A077Edc3F3fd2b49060000`, `version()` = v1.3.0, `SALT_LOCK_FEE` = 0.005 tBNB |
| Creation is open on testnet | VERIFIED | `featureFlags()` = 0 (bit 0 = paused). Flap's own fork base notes "BNB Testnet is open" |
| A plain contract (not a Portal-recorded Launcher, no factory enablement) can lock a salt and launch | VERIFIED (fork) | `spikes/test/DirectLaunchFork.t.sol` PASS, no privileged calls: 2.5 / 3 / 5 tBNB launched token + pool; 0.1 and 1 tBNB reverted `0xa32ef056` (USD value below floor 750e18). **Floor ≈ $750 ≈ 1.25 tBNB** at the Portal's $600/tBNB price . This spike put 100% of the supply in the pool. Flap's creation floor is $750 × totalSupply / poolToken (Flap docs, 'Basics and mechanism'), so it depends on the pool's share of the supply; SealedSale's 50/50 split gives $1,500 = 2.5 tBNB, confirmed on a fork (2.49 reverts, 2.50 passes) |
| A real Launcher (via `newLauncher`) needs Flap to enable our factory | SOURCE | `IPortal.setLauncherFactoryMultiplier` is admin-only; ZeroBook README: "No factory has been enabled externally" |
| **Decision**: ship the sale contract as a `LauncherBase` contract deployed directly (launches as a plain caller, works today), plus a `LauncherFactory` wrapper Flap can enable later | Proposed | Isolates the external dependency; live demo never waits on Flap |

## C. Track rules
| Question | Status |
|---|---|
| Can one project enter Zama + Flap + Four.meme? | **OPEN.** Not stated on the HackQuest page. Ask in the BNB Hack Telegram/Discord |
| Four.meme OpenFour Builder Guide | **OPEN.** Notion page, not reachable from this environment; user must read it. Until then, Four.meme is *not* a target |
| Four.meme deadline | **OPEN** ("pending" on the page) |
| Zama deliverables | VERIFIED from page: BSC testnet deployment, live web demo, contract + frontend code, docs, 3-min video, X thread/article |
| Flap deliverables | VERIFIED from page: integrate Flap Pool Launch with privacy tech, working prototype (requirements "preliminary") |
| Global deliverables | VERIFIED: codebase, app website, X post, video pitch |

## D. Competition already in the gallery
| Project | Tracks | What they have | Gap we can beat |
|---|---|---|---|
| ZeroBook Launch (`github.com/mumuAP/zerobook-flap`) | Flap | Noir/UltraHonk sealed uniform-price auction; Flap launch in **fork tests only**; web demo is a **browser simulation** ("no wallet connection, chain deployment or real transaction") | Their README admits "the operator knows the orders" and suggests "threshold decryption" as future work, which is exactly what Zama's KMS gives. We can show **real testnet txs** |
| SealedRate (`github.com/ishol16/sealed-rate`) | Zama | FHE sealed contractor-rate auction, cUSDCMock settlement on BSC testnet, live demo + video | Not a token launch; no Flap integration |

## E. Blockers that need the user
1. Ask organizers: multi-track eligibility; Four.meme deadline.
2. Read the OpenFour Builder Guide (Notion) and paste the requirements.
3. Fund a **fresh testnet-only** wallet with **≈ 2.65 tBNB** (2.6 for the pool, 0.005 salt fee, gas; superseded figure after the floor re-measurement) for the live Flap launch.
4. The "SealedLaunch — Live Demo" reference: I could not find it on HackQuest or in your artifacts. Send the link to compare judge flows.
