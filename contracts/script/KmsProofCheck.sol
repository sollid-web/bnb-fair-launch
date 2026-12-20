// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @notice NEVER DEPLOYED. Its creation code is run through a deployless `eth_call` so a real KMS public-decryption
///         proof can be checked against live BSC testnet state at zero cost, through the exact
///         `FHE.checkSignatures` path that `SealedSale.revealTotal` / `claim` use. Reverts if the proof is invalid.
contract KmsProofCheck is ZamaBscConfig {
    constructor(bytes32[] memory handles, bytes memory abiEncodedCleartexts, bytes memory decryptionProof) {
        FHE.checkSignatures(handles, abiEncodedCleartexts, decryptionProof);
    }
}
