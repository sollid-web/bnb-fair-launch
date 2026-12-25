# Sponsor resources: what we reuse instead of writing from scratch

Hackathon: BNB Privacy Hackathon (HackQuest), Dec 15 2026 – **Jan 15 2027 23:59 UTC**. Results Jan 22 2027.
Every submission needs: **codebase link, app website, X post, video pitch**.

## Target tracks
| Track | Prize | Why we fit | Key judging |
|---|---|---|---|
| **Zama – Confidential Onchain Finance** | 10,000 cUSDT, up to 5 winners (3.5k/2.5k/2k/1k/1k) | Brief lists "sealed-bid token sales" explicitly. Must run on **BSC testnet** with a live web demo + 3-min video + X thread | Use case, confidentiality design (what stays encrypted, who can decrypt), end-to-end functionality, UX, mainnet readiness |
| **Flap – Privacy-Powered Token Launches** | $5,000 | Brief: "confidential auctions, private fundraising". Must integrate **Flap Pool Launch** | Flap integration, privacy design, originality, working prototype |
| **Four.meme – Private Moves, Public Memes** | $5,000 (3k / 2k) | Brief: "fair token launches with sealed commitments and auditable allocation rules" | Privacy & threat model 30%, ecosystem fit 25%, innovation 20%, execution/tests 15%, UX 10% |

## Reusable code (all public)
| Resource | What we take from it |
|---|---|
| `github.com/zama-ai/fhevm-foundry-template` | Project skeleton: Foundry 1.5.1, soldeer deps `@fhevm-solidity 0.14.9`, `@fhevm-forge 0.14.1`, solc 0.8.27, cancun |
| `github.com/zama-ai/fhevm-forge` | Tests: `TestFhevm`; **can fork BSC testnet with the real Zama stack** (`getFhevmChain("testnet","bnb_smart_chain_testnet")`), so one fork test covers Zama + the live Flap Portal |
| `github.com/zama-ai/dapps` → `contracts/auctions/BlindAuction.sol`, `ConfidentialDutchAuction.sol` | Sealed-bid pattern: `FHE.fromExternal`, ERC-7984 `confidentialTransferFrom` + credit *actual* transferred amount, `FHE.select`, `makePubliclyDecryptable` + `checkSignatures` reveal |
| `github.com/OpenZeppelin/openzeppelin-confidential-contracts` | ERC-7984 confidential token interfaces, `FHESafeMath`, `BatcherConfidential` (aggregate-reveal pattern) |
| `github.com/zama-ai/sdk` → `examples/react-wagmi` | Frontend: encrypt bids, user-decrypt own bid, public-decrypt for settlement (`@zama-fhe/sdk`, `@zama-fhe/react-sdk`) |
| `github.com/zama-ai/skills` | Zama rules for coding agents (ACL, reveal flow, HCU limits) |
| `github.com/flap-sh/FlapPoolLaunchVaultExample` | `LauncherBase`, `LauncherFactoryBase`, **`MintLauncher`** (raise → launch via Portal → pro-rata claim), fork tests against the live Portal on BSC testnet |
| Zama registry (`zama-ai/protocol-registry/testnet.json`) | BSC testnet: **cUSDCMock `0xbD875FBC6048461f703691793049Da082CeF9e78`** (6 decimals), ACL, KMS verifier, wrappers registry |
| Token registry cross-check | Checked live on 2026-12-23 at block 150,145,673: `getConfidentialTokenAddress(USDCMock)` on Zama's BSC testnet wrappers registry `0x84c5B9669b1BA109D31096c64AFEF1473Ac4Db43` returns `(true, 0xbD875FBC6048461f703691793049Da082CeF9e78)`, the same cUSDCMock address SealedSale uses |
| Official AI skills | `zama-ai/skills`, `flap-sh/flap-skills`, `bnb-chain/bnbchain-skills`, read 2026-12-25. Zama's covers our contract and client rules. Flap's covers ordinary launches, not Pool Launch. BNB Chain's is about AI agents |
| Flap test USD `0x190C989D5665a0e404B444b53CAE9AbCfb600157` | 18 decimals, open `mint(address,uint256)`. The live Portal accepts it as a pool currency at $1 (`launchQuoteConfig(0, token)` = `(true, 1e18)`, checked 2026-12-25). USDCMock is not accepted |

## BSC testnet (chain 97) addresses
- Flap Direct Launch Portal (Hub): `0x000042108465206185A077Edc3F3fd2b49060000`
- Flap Guardian (testnet): `0x00004d58290854c5E9880F4b5B1993c6Ad8b0000`
- Zama ACL: `0x9Adac873Ae2f737AF011f0778305Cff0B220ac36`
- Contracts inherit `ZamaBscConfig` (no hard-coded FHEVM addresses).

## Gating items / open questions for sponsors
1. **Flap:** a Launcher factory must be *enabled* by Flap on the Portal (and audited for mainnet). Ask Flap whether they will enable a hackathon factory on testnet; otherwise demo via fork tests + a clearly-labelled testnet fallback.
2. **Flap quote token:** only enabled `(DIRECT_V2_POOL_TAX, quote)` pairs launch; native BNB is the safe choice.
3. **Four.meme:** the OpenFour Builder Guide is a Notion page (not reachable from this environment); read it in a browser. Track deadline "pending".
4. **Zama office hours:** Tue Dec 22 2026, 10:00 UTC (https://luma.com/zama-bnb-workshop).
5. Can one project enter several tracks? Not stated on the HackQuest page (re-read 2026-12-25; it says "Choose a partner track"). The organizers have not answered.
