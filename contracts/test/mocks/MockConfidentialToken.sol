// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";

/// @dev Unit-test stand-in for cUSDCMock: OpenZeppelin ERC7984 v0.5.3 (same operator API as the live token).
contract MockConfidentialToken is ERC7984, ZamaMultiChainConfig {
    constructor() ERC7984("Mock cUSDC", "mcUSDC", "") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint64 amount) external {
        _mint(to, FHE.asEuint64(amount));
    }
}
