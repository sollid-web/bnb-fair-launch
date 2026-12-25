// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";
import {euint64, externalEuint64} from "encrypted-types/EncryptedTypes.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {SealedSale} from "src/SealedSale.sol";
import {ConfidentialLaunchToken, ConfidentialLaunchTokenFactory} from "src/ConfidentialLaunchToken.sol";
import {IPortal} from "src/flap/IPortal.sol";
import {FlapSalt} from "script/FlapSalt.sol";

interface IUSDCMock {
    function mint(address to, uint256 amount) external;
    function approve(address spender, uint256 amount) external returns (bool);
}

interface IWrapper {
    function wrap(address to, uint256 amount) external returns (bytes32);
    function confidentialTotalSupply() external view returns (euint64);
}

interface IERC20Balance {
    function balanceOf(address) external view returns (uint256);
}

/// Gate 2A fork test: the whole flow against the LIVE Flap Portal v1.3.0 and the LIVE cUSDCMock on a fork of
/// BSC testnet (chain 97). No privileged calls, no mocks. FHE runs on the fhevm-forge cleartext stack, which
/// keeps the real Zama contracts' storage but registers test KMS signers (the live KMS is Gate 2B).
contract SealedSaleForkTest is TestFhevm {
    IPortal constant PORTAL = IPortal(0x000042108465206185A077Edc3F3fd2b49060000);
    IERC7984 constant CUSDC = IERC7984(0xbD875FBC6048461f703691793049Da082CeF9e78);
    IUSDCMock constant USDC = IUSDCMock(0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC);
    /// Flap's own test dollar: open mint, accepted by the live Portal as a pool currency at $1.
    IUSDCMock constant FLAP_USD = IUSDCMock(0x190C989D5665a0e404B444b53CAE9AbCfb600157);
    address constant DEAD = 0x000000000000000000000000000000000000dEaD;

    uint64 constant CAP = 200e6;
    /// Liquidity reserve; override with RESERVE_WEI to check the exact Gate 2B deploy value against the live floor.
    uint256 RESERVE;
    uint256 constant SALE_SUPPLY = 200_000 ether;

    SealedSale sale;
    ConfidentialLaunchTokenFactory factory;
    Account creator;
    Account alice;
    Account bob;

    function setUp() public override {
        super.setUp();
        RESERVE = vm.envOr("RESERVE_WEI", uint256(1.6 ether));
        fhevm.createSelectFork(getFhevmChain("testnet", "bnb_smart_chain_testnet"));
        require(block.chainid == 97, "not BSC testnet");
        factory = new ConfidentialLaunchTokenFactory();
        creator = makeAccount("fork-creator");
        alice = makeAccount("fork-alice");
        bob = makeAccount("fork-bob");

        // forkUnknown: cUSDCMock's encrypted total supply was computed by the live coprocessor before the fork, so
        // the test stack has no plaintext for it and `wrap` (which adds to it) cannot run. Ground truth: the
        // ERC-7984 wrapper (rate = 1) backs its supply 1:1 with the USDCMock it holds, minus pending unwraps.
        // `wrap` only uses the supply for an overflow check at 2^64, so this value cannot change any assertion.
        euint64 supply = IWrapper(address(CUSDC)).confidentialTotalSupply();
        if (!hasPlaintext(supply)) {
            forkUnknown(supply, uint64(IERC20Balance(address(USDC)).balanceOf(address(CUSDC))));
        }
    }

    function _deploy(uint64 minRaise) internal {
        _deploy(minRaise, 0, 0);
    }

    /// `usdReserve` 0 = native tBNB pool of `RESERVE`.
    function _deploy(uint64 minRaise, uint64 maxBidPerWallet, uint256 usdReserve) internal {
        SealedSale.Params memory p = SealedSale.Params({
            paymentToken: CUSDC,
            portal: PORTAL,
            tokenFactory: factory,
            cap: CAP,
            minRaise: minRaise,
            minBidders: 2,
            maxBidPerWallet: maxBidPerWallet,
            duration: 10 minutes,
            saleSupply: SALE_SUPPLY,
            poolSupply: 800_000 ether,
            quoteToken: IERC20(usdReserve == 0 ? address(0) : address(FLAP_USD)),
            quoteReserve: usdReserve,
            salt: FlapSalt.mine(address(PORTAL), uint256(minRaise)),
            name: "Sealed Fork",
            symbol: "SFORK",
            meta: ""
        });
        vm.deal(creator.addr, 10 ether);
        vm.startPrank(creator.addr);
        if (usdReserve != 0) {
            FLAP_USD.mint(creator.addr, usdReserve);
            FLAP_USD.approve(vm.computeCreateAddress(creator.addr, vm.getNonce(creator.addr)), usdReserve);
        }
        sale = new SealedSale{value: PORTAL.SALT_LOCK_FEE() + (usdReserve == 0 ? RESERVE : 0)}(p);
        vm.stopPrank();
    }

    /// Real testnet onboarding: mint USDCMock (open mint) → wrap into cUSDCMock → make the sale an operator.
    function _onboardAndBid(Account memory who, uint64 amount) internal {
        vm.startPrank(who.addr);
        USDC.mint(who.addr, amount);
        USDC.approve(address(CUSDC), amount);
        IWrapper(address(CUSDC)).wrap(who.addr, amount);
        CUSDC.setOperator(address(sale), uint48(block.timestamp + 1 days));
        vm.stopPrank();
        (externalEuint64 enc, bytes memory proof) = encryptUint64(amount, address(sale), who.addr);
        vm.startPrank(who.addr);
        sale.bid(enc, proof);
        vm.stopPrank();
    }

    function _bal(Account memory who) internal returns (uint64) {
        return decrypt(CUSDC.confidentialBalanceOf(who.addr), address(CUSDC), who.key);
    }

    function _revealAndLaunch() internal returns (uint64 total) {
        vm.warp(sale.endTime());
        sale.close();
        bytes memory proof;
        (total, proof) = decryptPublicWithSignatures(sale.totalDemandHandle());
        sale.revealTotal(abi.encode(total), proof);
        sale.launchOnFlap();
    }

    /// Claims, and returns the private balance the buyer can read, in 18-decimal token units.
    function _claim(Account memory who) internal returns (uint256) {
        resetHCU(); // on chain each claim is its own transaction with its own FHE budget; a test is one transaction
        vm.prank(who.addr);
        sale.claim();
        ConfidentialLaunchToken c = sale.confidentialToken();
        return uint256(decrypt(c.confidentialBalanceOf(who.addr), address(c), who.key)) * 1e12;
    }

    /// Real Flap tokens can charge a tax on transfers. Converting must not lose any.
    function _convert(Account memory who, uint64 units) internal {
        ConfidentialLaunchToken c = sale.confidentialToken();
        (externalEuint64 enc, bytes memory inputProof) = encryptUint64(units, address(c), who.addr);
        vm.prank(who.addr);
        bytes32 id = c.unwrap(who.addr, who.addr, enc, inputProof);
        (uint64 clear, bytes memory proof) = decryptPublicWithSignatures(euint64.wrap(id));
        c.finalizeUnwrap(id, clear, proof);
    }

    function test_fork_oversubscribed_bidRevealLaunchClaimRefund() public {
        _deploy(100e6);
        _onboardAndBid(alice, 240e6);
        _onboardAndBid(bob, 160e6);
        assertEq(_bal(alice), 0, "bid left alice's confidential balance");

        uint64 total = _revealAndLaunch();
        assertEq(total, 400e6);

        address token = sale.token();
        assertEq(uint16(uint160(token)), 0x7777, "Flap vanity token address");
        assertGt(token.code.length, 0, "token deployed by the live Portal");
        assertTrue(sale.pool() != address(0), "pool created");
        address priv = address(sale.confidentialToken());
        assertEq(IERC20(token).balanceOf(priv), SALE_SUPPLY, "sale allocation is in its private form, untaxed");
        assertEq(_bal(creator), CAP, "creator proceeds, confidential transfer");

        assertEq(_claim(alice), 120_000 ether, "alice pro-rata tokens");
        assertEq(_claim(bob), 80_000 ether, "bob pro-rata tokens");
        assertEq(_bal(alice), 120e6, "alice confidential refund");
        assertEq(_bal(bob), 80e6, "bob confidential refund");
        _convert(alice, 120_000e6);
        _convert(bob, 30_000e6);
        assertEq(IERC20(token).balanceOf(alice.addr), 120_000 ether, "all of it, untaxed");
        assertEq(IERC20(token).balanceOf(bob.addr), 30_000 ether, "part of it");
        assertEq(IERC20(token).balanceOf(priv), 50_000 ether, "the rest still backs bob's private balance");
    }

    /// The Batch 2 shape: 1,000 test USD pool, 100 cUSDC limit, and a whale that tries to bid 1,000.
    function test_fork_walletLimit_whaleGetsOneThird() public {
        _deploy(100e6, 100e6, 1_000 ether);
        Account memory carol = makeAccount("fork-carol");
        _onboardAndBid(alice, 1_000e6);
        _onboardAndBid(bob, 100e6);
        _onboardAndBid(carol, 100e6);
        assertEq(_bal(alice), 900e6, "only the limit left the whale's wallet");

        assertEq(_revealAndLaunch(), 300e6);
        assertEq(IERC20(address(FLAP_USD)).balanceOf(address(sale)), 0, "the whole deposit went to the launch");
        assertEq(IERC20(address(FLAP_USD)).balanceOf(sale.pool()), 1_000 ether, "and into the pool");
        uint256 whale = _claim(alice);
        assertEq(whale, _claim(bob));
        assertEq(whale, _claim(carol));
        assertApproxEqAbs(whale, SALE_SUPPLY / 3, 1e12);
    }

    /// Flap's floor at this split is $937.50. Just below it the launch reverts, and the timeout returns everything.
    function test_fork_usdPoolBelowFloor_everyoneGetsTheirMoneyBack() public {
        _deploy(100e6, 0, 937 ether);
        _onboardAndBid(alice, 60e6);
        _onboardAndBid(bob, 80e6);
        vm.warp(sale.endTime());
        sale.close();
        (uint64 total, bytes memory proof) = decryptPublicWithSignatures(sale.totalDemandHandle());
        sale.revealTotal(abi.encode(total), proof);
        vm.expectRevert(abi.encodeWithSelector(0xa32ef056, 937 ether, 937.5 ether));
        sale.launchOnFlap();

        vm.warp(block.timestamp + 7 days);
        sale.failAfterTimeout();
        vm.prank(alice.addr);
        sale.refund();
        assertEq(_bal(alice), 60e6);
        vm.prank(creator.addr);
        sale.withdrawReserve();
        assertEq(IERC20(address(FLAP_USD)).balanceOf(creator.addr), 937 ether);
    }

    function test_fork_undersubscribed_burnsUnsoldThroughTaxToken() public {
        _deploy(100e6);
        _onboardAndBid(alice, 60e6);
        _onboardAndBid(bob, 80e6);
        _revealAndLaunch();
        assertEq(IERC20(sale.token()).balanceOf(DEAD), 60_000 ether, "unsold burned");
        assertEq(_claim(alice), 60_000 ether);
        assertEq(_claim(bob), 80_000 ether);
        assertEq(_bal(creator), 140e6);
    }
}
