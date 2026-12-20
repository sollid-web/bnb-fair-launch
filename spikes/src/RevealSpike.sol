// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;
import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaBscConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

contract RevealSpike is ZamaBscConfig {
    euint64 public total;
    bool public marked;
    uint64 public revealed;
    function add(externalEuint64 v, bytes calldata proof) external {
        euint64 x = FHE.fromExternal(v, proof);
        total = FHE.isInitialized(total) ? FHE.add(total, x) : x;
        FHE.allowThis(total);
    }
    function close() external { total = FHE.makePubliclyDecryptable(total); marked = true; }
    function settle(bytes calldata cleartexts, bytes calldata proof) external {
        bytes32[] memory h = new bytes32[](1);
        h[0] = FHE.toBytes32(total);
        FHE.checkSignatures(h, cleartexts, proof);
        revealed = abi.decode(cleartexts, (uint64));
    }
}
