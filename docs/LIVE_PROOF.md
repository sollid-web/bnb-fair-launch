# Live proof on BSC testnet (chain 97)

**Status: in progress.** Bids, close, reveal and refunds are done on the live chain ([Batch 1, all 18 transactions](LIVE_PROOF_BATCH1.md)). The Flap launch and token claims are pending: they need a pool deposit of at least 1.5625 tBNB, and will run as Batch 2 on a new sale contract.

The web app reads the block below at build time. After Batch 2, `node ops/sealedsale.mjs proof` rewrites this file from the recorded transactions.

```json
{
  "chainId": 97,
  "sale": "0x9E63609629dD08a0206726929Fe8a4a032392e9B",
  "token": null,
  "pool": null,
  "steps": {
    "deploy": "0x09ba235bb6b9b88b7bd8d03233cc89813b330fc61dea8160f30350730103b9dd",
    "bidA": "0x66fa1f2c9ef4b88678a4fc87fe4f01b84d630f43b2089638dc6d4aece50c7bf0",
    "bidB": "0xd8f91663542976866d6afece014fbf52c66eee19b3f239dc57dfb8ce1a3b8e01",
    "close": "0xc5a794e4e999fbb74e90b1be766f221903a85a68b71bef4e4ec46c00838694b4",
    "reveal": "0x015a62a1826be7562dcfc6ac011ecba9566965f1e5969066a2a77bd7f8718448",
    "launch": null,
    "requestClaim": null,
    "claim": null
  }
}
```
