// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";
import {euint64} from "encrypted-types/EncryptedTypes.sol";

interface ICUSDC {
    function confidentialTotalSupply() external view returns (euint64);
    function inferredTotalSupply() external view returns (uint256);
}

/// @notice Used by ops/local.mjs, never on a real chain. Zama's official test library adds readable values and test
///         signers to Zama's own BSC testnet contracts inside a fork of the local chain. The result is written to a
///         file, which ops/local.mjs copies onto that local chain.
contract LocalChain is TestFhevm {
    ICUSDC constant CUSDC = ICUSDC(0xbD875FBC6048461f703691793049Da082CeF9e78);

    function run() external {
        fhevm.createSelectFork(getFhevmChain("testnet", "bnb_smart_chain_testnet"));
        // The live total of cUSDCMock is a real ciphertext that nobody can read here, and wrapping adds to it.
        // cUSDCMock is backed 1:1, so its public holdings give the value. See the fork test for the reasoning.
        euint64 supply = CUSDC.confidentialTotalSupply();
        if (!hasPlaintext(supply)) forkUnknown(supply, uint64(CUSDC.inferredTotalSupply()));
        vm.dumpState("cache/local-chain.json");
    }
}
