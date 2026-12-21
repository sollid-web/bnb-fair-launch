# Live proof on BSC testnet (chain 97)

**Status: pending.** No sale is deployed yet. The live run starts when the deployer wallet is funded.

The web app reads the block below at build time. After the run, `node ops/sealedsale.mjs proof` rewrites this file from the recorded transactions.

```json
{
  "chainId": 97,
  "sale": null,
  "token": null,
  "pool": null,
  "steps": {
    "deploy": null,
    "bidA": null,
    "bidB": null,
    "close": null,
    "reveal": null,
    "launch": null,
    "requestClaim": null,
    "claim": null
  }
}
```
