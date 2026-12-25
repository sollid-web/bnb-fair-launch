// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IPortalTypes} from "src/flap/IPortal.sol";
import {Distribution} from "src/flap/Distribution.sol";
import {IStrategy} from "src/flap/IStrategy.sol";

contract MockLaunchToken is ERC20 {
    constructor(string memory n, string memory s, uint256 supply) ERC20(n, s) {
        _mint(msg.sender, supply);
    }
}

/// @dev Calls back into the sale on transfer, to prove `claim` is not re-enterable.
contract ReentrantLaunchToken is ERC20 {
    address public target;
    bytes public payload;

    constructor(uint256 supply) ERC20("Re", "RE") {
        _mint(msg.sender, supply);
    }

    function arm(address t, bytes calldata p) external {
        target = t;
        payload = p;
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (target != address(0) && from == target) {
            (bool ok, bytes memory ret) = target.call(payload);
            if (!ok) assembly { revert(add(ret, 32), mload(ret)) }
        }
    }
}

/// @dev Unit-test stand-in for the Flap Portal: enforces the same rules the sale relies on (salt locker,
///      exact native value, EXPLICIT distribution pulled in full during the call).
contract MockPortal {
    uint256 public constant SALT_LOCK_FEE = 0.005 ether;
    mapping(bytes32 => address) public lockerOf;
    bytes public reentry; // when set, the launched token calls the sale back with this during its transfers
    address public lastToken;

    function setReentry(bytes calldata payload) external {
        reentry = payload;
    }

    function lockSalt(bytes32 salt, uint8) external payable {
        require(msg.value == SALT_LOCK_FEE, "fee");
        require(lockerOf[salt] == address(0), "locked");
        lockerOf[salt] = msg.sender;
    }

    function launchTaxTokenV2(
        IPortalTypes.CreateTaxTokenParams calldata p,
        Distribution calldata d,
        IPortalTypes.CreatorBuyParams calldata
    ) external payable returns (address token, address pool) {
        require(lockerOf[p.salt] == msg.sender, "not locker");
        require(p.poolQuote > 0 && msg.value == (p.quoteToken == address(0) ? p.poolQuote : 0), "value");
        if (p.quoteToken != address(0)) {
            require(ERC20(p.quoteToken).transferFrom(msg.sender, address(this), p.poolQuote), "quote");
        }
        require(p.poolToken + d.amount == p.totalSupply, "supply");
        token = reentry.length != 0
            ? address(new ReentrantLaunchToken(p.totalSupply))
            : address(new MockLaunchToken(p.name, p.symbol, p.totalSupply));
        ERC20(token).approve(d.strategy, d.amount);
        IStrategy(d.strategy).initializeDistribution(token, d.amount, d.configData, p.salt);
        if (reentry.length != 0) ReentrantLaunchToken(token).arm(d.strategy, reentry);
        require(ERC20(token).allowance(address(this), d.strategy) == 0, "allowance unused");
        lastToken = token;
        pool = address(0xB0B0);
    }
}
