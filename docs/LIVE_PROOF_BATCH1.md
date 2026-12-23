# Batch 1: refund test on live BSC testnet (chain 97)

Run on 2026-12-23. **This run was meant to end in refunds.** Two bids of 60 and 30 cUSDC add up to 90, below the 100 cUSDC minimum, so the sale fails and every bidder gets their money back. It used a 0.01 tBNB pool deposit, which is far below Flap's minimum, so it does not include a Flap launch or token claims. Those are Batch 2.

All 18 transactions below succeeded. Their receipts were re-checked on chain 97 after the run. The contract source is not verified on BscScan yet.

| Contract | Address |
|---|---|
| SealedSale | [0x9E63609629dD08a0206726929Fe8a4a032392e9B](https://testnet.bscscan.com/address/0x9E63609629dD08a0206726929Fe8a4a032392e9B) |
| cUSDCMock (Zama) | [0xbD875FBC6048461f703691793049Da082CeF9e78](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78) |

## Transactions

| Step | Sent from | Block | Transaction |
|---|---|---|---|
| fund buyer-a | command line | 150145435 | [0xdeab3bf7a9ed6c3cacc721a8fe3af123289e60e5fc6afebb04c7ac12a9122204](https://testnet.bscscan.com/tx/0xdeab3bf7a9ed6c3cacc721a8fe3af123289e60e5fc6afebb04c7ac12a9122204) |
| fund buyer-b | command line | 150145445 | [0x05f731286385394cd3b0d97a974271aa4531313c054212d37d15410758a6fbb8](https://testnet.bscscan.com/tx/0x05f731286385394cd3b0d97a974271aa4531313c054212d37d15410758a6fbb8) |
| deploy SealedSale | command line | 150145463 | [0x09ba235bb6b9b88b7bd8d03233cc89813b330fc61dea8160f30350730103b9dd](https://testnet.bscscan.com/tx/0x09ba235bb6b9b88b7bd8d03233cc89813b330fc61dea8160f30350730103b9dd) |
| buyer-b mint USDCMock | command line | 150145503 | [0x64be0c1ddb92b6338f23658a057a744258333483bf1fabdedb371c226fed55e8](https://testnet.bscscan.com/tx/0x64be0c1ddb92b6338f23658a057a744258333483bf1fabdedb371c226fed55e8) |
| buyer-a mint USDCMock | website | 150145507 | [0x5b5e69600e2cd7e0f34d98543ed5f8e0c12b751c5ebf55e5920e3f62ef5fd058](https://testnet.bscscan.com/tx/0x5b5e69600e2cd7e0f34d98543ed5f8e0c12b751c5ebf55e5920e3f62ef5fd058) |
| buyer-b approve cUSDCMock | command line | 150145513 | [0x4d022f349775da54e7982dcfeba5ffcabb1471668fb8a8194a79bb2940e80773](https://testnet.bscscan.com/tx/0x4d022f349775da54e7982dcfeba5ffcabb1471668fb8a8194a79bb2940e80773) |
| buyer-a approve cUSDCMock | website | 150145519 | [0x336692630e7dab799db38f0bf2621c9e5d45abeb08743d671432c9a23fe050eb](https://testnet.bscscan.com/tx/0x336692630e7dab799db38f0bf2621c9e5d45abeb08743d671432c9a23fe050eb) |
| buyer-a wrap to cUSDCMock | website | 150145521 | [0x7320fa9dea92c06f26d6923e7a822ed088056d4773d0dfca8dd48d16d33201b0](https://testnet.bscscan.com/tx/0x7320fa9dea92c06f26d6923e7a822ed088056d4773d0dfca8dd48d16d33201b0) |
| buyer-b wrap to cUSDCMock | command line | 150145523 | [0xa4859f7bcee5378e5ac2a2ba195bdce07e6527ef6ce67adbf0804f574a62e21f](https://testnet.bscscan.com/tx/0xa4859f7bcee5378e5ac2a2ba195bdce07e6527ef6ce67adbf0804f574a62e21f) |
| buyer-a setOperator(sale) | website | 150145532 | [0xa9b8049e055023a6da454b0fe90a5b03aa00e12829b14f417a2bbe3243dffd10](https://testnet.bscscan.com/tx/0xa9b8049e055023a6da454b0fe90a5b03aa00e12829b14f417a2bbe3243dffd10) |
| buyer-b setOperator(sale) | command line | 150145532 | [0x2e40e6ca494208755e37f6f6cff4960c291391174164fbe69f916ddaf910c4fe](https://testnet.bscscan.com/tx/0x2e40e6ca494208755e37f6f6cff4960c291391174164fbe69f916ddaf910c4fe) |
| buyer-b bid (encrypted) | command line | 150145560 | [0xd8f91663542976866d6afece014fbf52c66eee19b3f239dc57dfb8ce1a3b8e01](https://testnet.bscscan.com/tx/0xd8f91663542976866d6afece014fbf52c66eee19b3f239dc57dfb8ce1a3b8e01) |
| buyer-a bid (encrypted) | website | 150145581 | [0x66fa1f2c9ef4b88678a4fc87fe4f01b84d630f43b2089638dc6d4aece50c7bf0](https://testnet.bscscan.com/tx/0x66fa1f2c9ef4b88678a4fc87fe4f01b84d630f43b2089638dc6d4aece50c7bf0) |
| close | website | 150147483 | [0xc5a794e4e999fbb74e90b1be766f221903a85a68b71bef4e4ec46c00838694b4](https://testnet.bscscan.com/tx/0xc5a794e4e999fbb74e90b1be766f221903a85a68b71bef4e4ec46c00838694b4) |
| revealTotal | website | 150147504 | [0x015a62a1826be7562dcfc6ac011ecba9566965f1e5969066a2a77bd7f8718448](https://testnet.bscscan.com/tx/0x015a62a1826be7562dcfc6ac011ecba9566965f1e5969066a2a77bd7f8718448) |
| buyer-b refund (encrypted) | command line | 150147515 | [0x4392033e3209973abbc083e5cb5ed7c4d9c4170e842a290af996454c0fd6589c](https://testnet.bscscan.com/tx/0x4392033e3209973abbc083e5cb5ed7c4d9c4170e842a290af996454c0fd6589c) |
| withdrawReserve | command line | 150147526 | [0xace2613a3c8473bd1a8e9c2d67ceb5c6436fc801c8edefa8acdf341ac724cb85](https://testnet.bscscan.com/tx/0xace2613a3c8473bd1a8e9c2d67ceb5c6436fc801c8edefa8acdf341ac724cb85) |
| buyer-a refund (encrypted) | website | 150147541 | [0xd7bca90b63960e2ae5b65104426c4c7d2923e666aa995d7c180d9ff682bd3801](https://testnet.bscscan.com/tx/0xd7bca90b63960e2ae5b65104426c4c7d2923e666aa995d7c180d9ff682bd3801) |

## What was checked

| Check | Result |
|---|---|
| Buyer A uses "Decrypt my bid" on the website | Showed 60 cUSDC |
| Buyer B decrypts their own bid | 30 cUSDC |
| Buyer B tries to read buyer A's bid | Refused by the Zama SDK: not entitled |
| Buyer B tries to read the running total | Refused by the Zama SDK: not entitled |
| Anyone tries to read the total before close | Refused by the Zama SDK: not allowed for public decryption |
| Anyone tries to read buyer A's bid | Refused by the Zama SDK: not allowed for public decryption |
| Closing before the end time (simulated call) | Reverts with `SaleNotEnded` |
| Two-transaction reveal on the website | Total 90 cUSDC, accepted with a real KMS proof |
| Encrypted refunds | Balances decrypted by their owners afterwards: A 60 cUSDC, B 30 cUSDC |
| Pool deposit | Returned to the deployer |

The refund amounts and the individual bids were never published on-chain. The two bid amounts appear here because these are our own test wallets. Each test wallet also minted and wrapped exactly its bid amount, and those two amounts are public, so for these wallets the bids could be guessed.
