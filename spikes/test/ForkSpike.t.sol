// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;
import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";
import {RevealSpike} from "../src/RevealSpike.sol";
import {externalEuint64} from "encrypted-types/EncryptedTypes.sol";

interface IPortalMin { function SALT_LOCK_FEE() external view returns (uint256); }
interface IERC20Min { function symbol() external view returns (string memory); }

contract ForkSpikeTest is TestFhevm {
    address constant PORTAL = 0x000042108465206185A077Edc3F3fd2b49060000;
    address constant CUSDC = 0xbD875FBC6048461f703691793049Da082CeF9e78;

    function setUp() public override {
        super.setUp();
        fhevm.createSelectFork(getFhevmChain("testnet", "bnb_smart_chain_testnet"));
    }

    function test_fheRevealAndFlapOnSameFork() public {
        assertEq(block.chainid, 97);
        assertEq(IPortalMin(PORTAL).SALT_LOCK_FEE(), 5e15);
        assertEq(IERC20Min(CUSDC).symbol(), "cUSDCMock");

        RevealSpike s = new RevealSpike();
        Account memory a = makeAccount("a");
        Account memory b = makeAccount("b");
        (externalEuint64 e1, bytes memory p1) = encryptUint64(700, address(s), a.addr);
        vm.prank(a.addr); s.add(e1, p1);
        (externalEuint64 e2, bytes memory p2) = encryptUint64(300, address(s), b.addr);
        vm.prank(b.addr); s.add(e2, p2);

        // Before close: public decryption must be refused.
        vm.expectRevert();
        this.tryDecrypt(s);

        s.close();
        (uint64 clear, bytes memory proof) = decryptPublicWithSignatures(s.total());
        assertEq(clear, 1000);
        s.settle(abi.encode(clear), proof);
        assertEq(s.revealed(), 1000);

        // Forged value with the same proof must fail.
        vm.expectRevert();
        s.settle(abi.encode(uint64(999)), proof);
    }

    function tryDecrypt(RevealSpike s) external returns (uint64 v) { v = decryptPublic(s.total()); }
}
