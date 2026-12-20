// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

/// @notice Mines a CREATE2 salt whose Flap token address ends in 0x7777 (required by the Portal).
/// @dev Token = OpenZeppelin minimal clone of the Portal's tax-token implementation, deployed by the Portal.
///      Hashing happens in preallocated memory so the loop does not grow memory per candidate.
library FlapSalt {
    address internal constant TOKEN_IMPL = 0x7777c57ff7dc441c1715b2e36fa581c48B782222;

    function predict(address portal, bytes32 salt) internal pure returns (address) {
        bytes32 codeHash = keccak256(
            abi.encodePacked(hex"3d602d80600a3d3981f3363d3d373d3d3d363d73", TOKEN_IMPL, hex"5af43d82803e903d91602b57fd5bf3")
        );
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), portal, salt, codeHash)))));
    }

    function mine(address portal, uint256 seed) internal pure returns (bytes32 salt) {
        bytes32 codeHash = keccak256(
            abi.encodePacked(hex"3d602d80600a3d3981f3363d3d373d3d3d363d73", TOKEN_IMPL, hex"5af43d82803e903d91602b57fd5bf3")
        );
        bytes memory buf = abi.encodePacked(bytes1(0xff), portal, bytes32(0), codeHash); // 85 bytes
        for (uint256 i = (seed + 1) << 128;; ++i) {
            address a;
            assembly ("memory-safe") {
                mstore(0x00, i)
                salt := keccak256(0x00, 0x20)
                mstore(add(buf, 53), salt)
                a := keccak256(add(buf, 32), 85)
            }
            if (uint16(uint160(a)) == 0x7777) return salt;
        }
    }
}
