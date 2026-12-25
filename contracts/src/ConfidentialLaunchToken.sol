// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";
import {ERC7984ERC20Wrapper} from "@openzeppelin/confidential-contracts/token/ERC7984/extensions/ERC7984ERC20Wrapper.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title ConfidentialLaunchToken
/// @notice Private form of a launched token, backed 1:1 by the public one. OpenZeppelin's wrapper with
///         no added logic: holders can turn any part of their hidden balance into public tokens with `unwrap`.
contract ConfidentialLaunchToken is ZamaMultiChainConfig, ERC7984ERC20Wrapper {
    constructor(IERC20 underlying_, string memory name_, string memory symbol_)
        ERC7984(name_, symbol_, "")
        ERC7984ERC20Wrapper(underlying_)
    {}
}

/// @notice Deploys the private form during a launch. A separate contract only because both together would exceed the
///         24,576-byte contract size limit. Holds no funds and has no owner, so every sale can share one.
contract ConfidentialLaunchTokenFactory {
    function create(IERC20 underlying, string calldata name, string calldata symbol)
        external
        returns (ConfidentialLaunchToken)
    {
        return new ConfidentialLaunchToken(underlying, name, symbol);
    }
}
