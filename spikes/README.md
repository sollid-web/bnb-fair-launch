# Phase 1 spikes (evidence, not product code)

```bash
forge soldeer install
export BNB_SMART_CHAIN_TESTNET_RPC_URL=https://bsc-testnet-rpc.publicnode.com
export BSC_TESTNET_RPC_URL=$BNB_SMART_CHAIN_TESTNET_RPC_URL
forge test -vv
```

- `ForkSpike.t.sol`: Zama FHE on a fork of BSC testnet. It covers encrypted inputs, refused decryption before reveal, a public reveal checked on-chain with `FHE.checkSignatures`, and rejection of a forged value. It also reads the live Flap Portal and cUSDCMock.
- `DirectLaunchFork.t.sol`: a plain contract (no Flap factory enablement, no privileged calls) launches on the live Flap Portal fork. Below the liquidity floor (~1.25 tBNB with 100% of the supply in the pool; the floor is $750 × totalSupply / poolToken) it reverts.

Foundry 1.5.1, solc 0.8.27. Results as of BSC testnet block ~149.57M.
