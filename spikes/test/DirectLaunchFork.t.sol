// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;
import {Test, console} from "forge-std/Test.sol";
import {IPortal} from "src/flap/IPortal.sol";
import {DirectLaunchSpike} from "../src/DirectLaunchSpike.sol";

contract DirectLaunchForkTest is Test {
    IPortal constant PORTAL = IPortal(0x000042108465206185A077Edc3F3fd2b49060000);
    address constant TOKEN_IMPL = 0x7777c57ff7dc441c1715b2e36fa581c48B782222;

    function setUp() public { vm.createSelectFork(vm.envString("BSC_TESTNET_RPC_URL")); }

    function _mine(uint256 seed) internal pure returns (bytes32 s) {
        // OpenZeppelin Clones.predictDeterministicAddress(impl, salt, deployer=PORTAL), hashed in scratch space.
        bytes32 ch = keccak256(abi.encodePacked(hex"3d602d80600a3d3981f3363d3d373d3d3d363d73", TOKEN_IMPL, hex"5af43d82803e903d91602b57fd5bf3"));
        bytes memory buf = abi.encodePacked(bytes1(0xff), address(PORTAL), bytes32(0), ch); // 85 bytes
        for (uint256 i = seed << 128;; ++i) {
            address a;
            assembly ("memory-safe") {
                mstore(0x00, i)
                s := keccak256(0x00, 0x20)
                mstore(add(buf, 53), s)
                a := keccak256(add(buf, 32), 85)
            }
            if (uint16(uint160(a)) == 0x7777) return s;
        }
    }
    function _try(uint256 q, uint256 seed) internal returns (bool ok, bytes memory err) {
        DirectLaunchSpike c = new DirectLaunchSpike(PORTAL);
        c.lock{value: PORTAL.SALT_LOCK_FEE()}(_mine(seed));
        vm.deal(address(this), 100 ether);
        try c.launch{value: q}() returns (address t, address pool) { console.log("launched token", t, "pool", pool); return (true, ""); }
        catch (bytes memory e) { return (false, e); }
    }
    function test_directLaunchFloor() public {
        vm.deal(address(this), 100 ether);
        uint256[5] memory qs = [uint256(0.1 ether), 1 ether, 2.5 ether, 3 ether, 5 ether];
        for (uint256 i; i < qs.length; ++i) {
            (bool ok, bytes memory e) = _try(qs[i], i + 1);
            console.log("poolQuote wei", qs[i], ok ? "OK" : "REVERT");
            if (!ok) console.logBytes(e);
        }
    }
}
