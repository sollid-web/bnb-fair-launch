# Gate 2B: live proof on BSC testnet (chain 97)

Status: **zero-cost checks PASS. Live run waiting for the funded throwaway deployer.**

All tooling is in `ops/sealedsale.mjs` (Node 22, `@zama-fhe/sdk` 3.9.2, viem) and `contracts/script/Deploy.s.sol`.
Keys are stored in `~/.sealedsale/*.json` (chmod 600), outside the repo. They are never printed, logged or committed.

## 1. Zero-cost pre-flight (done 2026-12-20, block ≈149,662,000)

### 1a. Real KMS decryption proof checked by `FHE.checkSignatures` on chain 97

An existing handle that a third party had already made publicly decryptable on BSC testnet. It is SealedRate's job #2 `bestRate`, at `0xbd076E72E02D6f4F7011E0b1FA51202f2443a39B`.

| Item | Value |
|---|---|
| Handle | `0xad3b9ef13c215bf33688a4546e3139ad04eb230ee8ff00000000000000610500` (euint64, chain 0x61 = 97) |
| Relayer | `https://relayer.testnet.zama.org` via `sdk.decryption.decryptPublicValues` |
| Clear value | 750 (`abiEncodedClearValues` = `0x…02ee`) |
| Decryption proof | 489 bytes, about 3.3 s round trip |
| `FHE.checkSignatures(handles, abiEncodedClearValues, proof)` | **PASS** |
| Same proof, cleartext + 1 | **reverts `KMSInvalidSigner` (`0x6475522d`)** |

How it is checked: `contracts/script/KmsProofCheck.sol`. Its constructor only calls `FHE.checkSignatures` against the live Zama BSC-testnet KMS verifier (`0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB`). It is run as a deployless `eth_call`, so it costs nothing and nothing is deployed. This is the same call `SealedSale.revealTotal` and `SealedSale.claim` make, with the same `(handles, abiEncodedCleartexts, proof)` format. The live run's `reveal` and `claim` commands repeat this check on every proof before they spend any gas.

Reproduce:
```
cd ops && npm ci && node sealedsale.mjs preflight
```

### 1b. Real encrypted input from the relayer

`node sealedsale.mjs encrypt-check`: `sdk.encrypt({values:[{type:"euint64",value}], contractAddress, userAddress})` returns a chain-97 euint64 handle (`…0610500`) and a 230-byte input proof in about 7 s. `bid` uses the same call, with the sale as `contractAddress` and the buyer as `userAddress`.

### 1c. Live Flap floor re-measured on a fork of chain 97

`RESERVE_WEI=<wei> forge test --match-path test/fork/SealedSale.fork.t.sol`:

| Liquidity reserve | Result |
|---|---|
| 1.6 tBNB | reverts `0xa32ef056` (960e18 USD < 1500e18 USD floor) |
| 2.49 tBNB | reverts `0xa32ef056` |
| **2.50 tBNB** | **PASS** (both fork tests: bid → reveal → Flap launch → claim/refund) |

Flap's creation floor is $750 × totalSupply / poolToken (Flap docs, 'Basics and mechanism'), so it depends on the pool's share of the supply: 50% in the pool → $1,500. (An earlier note here said Flap's admins had changed it; that was wrong. The $750 reading came from a spike that put 100% of the supply in the pool.) The fork test is re-run at the exact deploy values immediately before deploying.

Deploy configuration since 2026-12-21: 80% pool / 20% sale, cap 200 cUSDC, minimum raise 100 cUSDC, reserve 1.6 tBNB (floor 1.5625). On a fork at this split, 1.55 tBNB reverts and 1.57 launches. The table above is the earlier 50/50 split.

### 1d. Deploy rehearsal on a local anvil fork of chain 97

`forge script script/Deploy.s.sol` deployed SealedSale, locked the Flap salt (token address mined to end in `…7777`) and sent 2.605 tBNB (rehearsed with the earlier 50/50 settings). It used 4.20M gas; at the live 0.11 gwei that is about 0.0005 tBNB.

## 2. Funding needed (minimum)

| Use | tBNB |
|---|---|
| Pool liquidity reserve (floor 1.5625 at the 80/20 split) | 1.600 |
| Flap `SALT_LOCK_FEE` | 0.005 |
| Gas for two buyer wallets (0.01 each, about 10x the expected use) | 0.020 |
| Deployer gas and margin (deploy, close, reveal, launch) | 0.075 |
| **Total for `0x6bd4995B00D16ff56E314e5AF759c95A627bc1F4`** | **1.70** |

## 3. Live run (to be filled in from `ops/.state.json` after the run)

Command order:
```
cd contracts && RESERVE_WEI=1600000000000000000 forge test --match-path test/fork/SealedSale.fork.t.sol   # floor re-check
DEPLOYER_KEY=$(jq -r '.[0].private_key' ~/.sealedsale/deployer.json) \
  forge script script/Deploy.s.sol --rpc-url https://bsc-testnet-rpc.publicnode.com --broadcast
cd ../ops
node sealedsale.mjs buyers && node sealedsale.mjs fund-buyers 0.01
node sealedsale.mjs bid a 1000     # above the 100 limit per wallet on purpose: only 100 counts
node sealedsale.mjs bid b 100
node sealedsale.mjs bid c 80       # 280 in total, above the 200 cap, so everyone gets a partial refund
node sealedsale.mjs close          # after endTime (15 min)
node sealedsale.mjs reveal
node sealedsale.mjs launch
node sealedsale.mjs request-claim a && node sealedsale.mjs claim a
node sealedsale.mjs request-claim b && node sealedsale.mjs claim b
```

| Step | Tx | BscScan |
|---|---|---|
| _pending funding_ | | |
