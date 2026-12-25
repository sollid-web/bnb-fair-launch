// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";
import {FhevmHCUMeter} from "@fhevm/forge/IFhevm.sol";
import {console} from "forge-std/console.sol";
import {euint64, externalEuint64} from "encrypted-types/EncryptedTypes.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {SealedSale} from "src/SealedSale.sol";
import {IPortal} from "src/flap/IPortal.sol";
import {MockConfidentialToken} from "./mocks/MockConfidentialToken.sol";
import {MockLaunchToken, MockPortal, ReentrantLaunchToken} from "./mocks/MockPortal.sol";

/// Gate 2A unit tests: in-memory FHEVM stack, Flap Portal stand-in. The live-Portal path is in test/fork/.
contract SealedSaleTest is TestFhevm {
    MockConfidentialToken usdc;
    MockPortal portal;
    SealedSale sale;

    Account creator;
    Account alice;
    Account bob;
    Account carol;

    uint64 constant CAP = 1_000e6; // 1,000 cUSDC
    uint64 constant MIN_RAISE = 500e6;
    uint256 constant SALE_SUPPLY = 500_000 ether;
    uint256 constant POOL_SUPPLY = 500_000 ether;
    uint256 constant RESERVE = 3 ether;
    address constant DEAD = 0x000000000000000000000000000000000000dEaD;

    function setUp() public override {
        super.setUp();
        creator = makeAccount("creator");
        alice = makeAccount("alice");
        bob = makeAccount("bob");
        carol = makeAccount("carol");
        usdc = new MockConfidentialToken();
        portal = new MockPortal();
        sale = _deploySale(2);
    }

    // ── helpers ──────────────────────────────────────────────────────────────

    function _deploySale(uint32 minBidders) internal returns (SealedSale) {
        return _deploySale(minBidders, 0); // 0 = no per-wallet limit
    }

    function _deploySale(uint32 minBidders, uint64 maxBidPerWallet) internal returns (SealedSale s) {
        SealedSale.Params memory p = SealedSale.Params({
            paymentToken: IERC7984(address(usdc)),
            portal: IPortal(address(portal)),
            cap: CAP,
            minRaise: MIN_RAISE,
            minBidders: minBidders,
            maxBidPerWallet: maxBidPerWallet,
            duration: 1 days,
            saleSupply: SALE_SUPPLY,
            poolSupply: POOL_SUPPLY,
            quoteToken: IERC20(address(0)),
            quoteReserve: 0,
            salt: keccak256(abi.encode("salt", minBidders, maxBidPerWallet, block.timestamp)),
            name: "Sealed Meme",
            symbol: "SEAL",
            meta: ""
        });
        vm.deal(creator.addr, 10 ether);
        vm.startPrank(creator.addr);
        s = new SealedSale{value: portal.SALT_LOCK_FEE() + RESERVE}(p);
        vm.stopPrank();
    }

    function _fundAndApprove(Account memory who, uint64 amount) internal {
        usdc.mint(who.addr, amount);
        vm.startPrank(who.addr);
        usdc.setOperator(address(sale), uint48(block.timestamp + 30 days));
        vm.stopPrank();
    }

    function _bid(Account memory who, uint64 amount) internal {
        (externalEuint64 enc, bytes memory proof) = encryptUint64(amount, address(sale), who.addr);
        vm.startPrank(who.addr);
        sale.bid(enc, proof);
        vm.stopPrank();
    }

    function _closeAndReveal() internal returns (uint64 total) {
        vm.warp(sale.endTime());
        sale.close();
        bytes memory proof;
        (total, proof) = decryptPublicWithSignatures(sale.totalDemandHandle());
        sale.revealTotal(abi.encode(total), proof);
    }

    function _claim(Account memory who) internal returns (uint256 tokens) {
        vm.startPrank(who.addr);
        sale.requestClaim();
        vm.stopPrank();
        (uint64 units, bytes memory proof) = decryptPublicWithSignatures(sale.allocHandle(who.addr));
        uint256 before = IERC20(sale.token()).balanceOf(who.addr);
        sale.claim(who.addr, abi.encode(units), proof);
        tokens = IERC20(sale.token()).balanceOf(who.addr) - before;
    }

    function _balance(Account memory who) internal returns (uint64) {
        return decrypt(usdc.confidentialBalanceOf(who.addr), address(usdc), who.key);
    }

    // ── 1. oversubscribed: pro-rata fill + confidential refund ───────────────

    function test_oversubscribed_proRataFillAndConfidentialRefund() public {
        _fundAndApprove(alice, 1_200e6);
        _fundAndApprove(bob, 800e6);
        _bid(alice, 1_200e6);
        _bid(bob, 800e6);

        assertEq(_closeAndReveal(), 2_000e6, "only the total is revealed");
        assertEq(uint8(sale.stage()), uint8(SealedSale.Stage.Revealed));

        sale.launchOnFlap();
        IERC20 token = IERC20(sale.token());
        assertEq(_balance(creator), CAP, "creator paid exactly the cap");
        assertEq(token.balanceOf(DEAD), 0, "fully sold: nothing burned");

        // alice: 1200/2000 of 500k = 300k tokens, refund 1200 * 1000/2000 = 600
        assertEq(_claim(alice), 300_000 ether);
        assertEq(_claim(bob), 200_000 ether);
        assertEq(_balance(alice), 600e6, "alice refund");
        assertEq(_balance(bob), 400e6, "bob refund");
        assertEq(plaintextOf(usdc.confidentialBalanceOf(address(sale))), 0, "sale holds no cUSDC after settlement");
    }

    function test_oversubscribed_roundingNeverShortsTheContract() public {
        sale = _deploySale(3);
        _fundAndApprove(alice, 333_333_333);
        _fundAndApprove(bob, 333_333_334);
        _fundAndApprove(carol, 1_000_000_001);
        _bid(alice, 333_333_333);
        _bid(bob, 333_333_334);
        _bid(carol, 1_000_000_001);
        uint64 total = _closeAndReveal();
        assertEq(total, 1_666_666_668);

        sale.launchOnFlap();
        uint256 sum = _claim(alice) + _claim(bob) + _claim(carol);
        assertLe(sum, SALE_SUPPLY, "allocations never exceed supply");
        assertGt(sum, SALE_SUPPLY - 3 * sale.ALLOC_SCALE(), "rounding dust only");

        // every refund arrived (transfer moved the full amount, not an encrypted zero)
        assertEq(_balance(alice), uint64((uint256(333_333_333) * (total - CAP)) / total));
        assertEq(_balance(bob), uint64((uint256(333_333_334) * (total - CAP)) / total));
        assertEq(_balance(carol), uint64((uint256(1_000_000_001) * (total - CAP)) / total));
        assertEq(_balance(creator), CAP);
    }

    // ── 2. undersubscribed: 100% fill, unsold burned, no refund ──────────────

    function test_undersubscribed_fullFillAndBurnUnsold() public {
        _fundAndApprove(alice, 300e6);
        _fundAndApprove(bob, 400e6);
        _bid(alice, 300e6);
        _bid(bob, 400e6);
        assertEq(_closeAndReveal(), 700e6);

        sale.launchOnFlap();
        IERC20 token = IERC20(sale.token());
        assertEq(token.balanceOf(DEAD), 150_000 ether, "30% of the sale supply unsold and burned");
        assertEq(_claim(alice), 150_000 ether);
        assertEq(_claim(bob), 200_000 ether);
        assertEq(_balance(alice), 0, "no refund when undersubscribed");
        assertEq(_balance(creator), 700e6, "creator paid what was raised");
    }

    function test_topUpBidAccumulates() public {
        _fundAndApprove(alice, 900e6);
        _fundAndApprove(bob, 100e6);
        _bid(alice, 300e6);
        _bid(alice, 600e6);
        _bid(bob, 100e6);
        assertEq(sale.bidderCount(), 2);
        assertEq(decrypt(sale.bidHandle(alice.addr), address(sale), alice.key), 900e6);
        assertEq(_closeAndReveal(), 1_000e6);
    }

    // ── 3. zero-bid and failure edges ────────────────────────────────────────

    function test_zeroBids_failsWithoutRevealAndReturnsReserve() public {
        vm.warp(sale.endTime());
        sale.close();
        assertEq(uint8(sale.stage()), uint8(SealedSale.Stage.Failed));
        assertEq(euint64.unwrap(sale.totalDemandHandle()), bytes32(0), "nothing to reveal");

        vm.expectRevert(SealedSale.NoBid.selector);
        vm.prank(alice.addr);
        sale.refund();

        uint256 before = creator.addr.balance;
        vm.prank(creator.addr);
        sale.withdrawReserve();
        assertEq(creator.addr.balance - before, RESERVE);
        vm.expectRevert(SealedSale.AlreadyRefunded.selector);
        vm.prank(creator.addr);
        sale.withdrawReserve();
    }

    function test_belowMinBidders_failsWithoutRevealingTheLoneBid() public {
        _fundAndApprove(alice, 700e6);
        _bid(alice, 700e6);
        vm.warp(sale.endTime());
        sale.close();
        assertEq(uint8(sale.stage()), uint8(SealedSale.Stage.Failed));
        vm.expectRevert(); // never made publicly decryptable
        this.publicDecryptTotal();

        vm.prank(alice.addr);
        sale.refund();
        assertEq(_balance(alice), 700e6, "full encrypted refund");
    }

    function test_belowMinRaise_failsAndRefundsInFull() public {
        _fundAndApprove(alice, 200e6);
        _fundAndApprove(bob, 100e6);
        _bid(alice, 200e6);
        _bid(bob, 100e6);
        _closeAndReveal();
        assertEq(uint8(sale.stage()), uint8(SealedSale.Stage.Failed));
        vm.expectRevert(abi.encodeWithSelector(SealedSale.WrongStage.selector, SealedSale.Stage.Revealed, SealedSale.Stage.Failed));
        sale.launchOnFlap();

        vm.prank(alice.addr);
        sale.refund();
        vm.prank(bob.addr);
        sale.refund();
        assertEq(_balance(alice), 200e6);
        assertEq(_balance(bob), 100e6);
    }

    function test_bidWithoutFunds_isCreditedZero() public {
        _fundAndApprove(alice, 0);
        _bid(alice, 500e6); // ERC-7984 moves an encrypted zero instead of reverting
        assertEq(decrypt(sale.bidHandle(alice.addr), address(sale), alice.key), 0);
    }

    function test_revealTimeout_failsSale() public {
        _fundAndApprove(alice, 600e6);
        _fundAndApprove(bob, 600e6);
        _bid(alice, 600e6);
        _bid(bob, 600e6);
        vm.warp(sale.endTime());
        sale.close();
        vm.expectRevert(SealedSale.SettlementNotTimedOut.selector);
        sale.failAfterTimeout();
        vm.warp(block.timestamp + sale.SETTLEMENT_TIMEOUT());
        sale.failAfterTimeout();
        vm.prank(alice.addr);
        sale.refund();
        assertEq(_balance(alice), 600e6);
    }

    /// Launch can keep reverting (e.g. Flap's USD floor rose above the tBNB reserve): buyers must not be stuck.
    function test_launchStuck_timeoutRefundsEveryoneAndReturnsReserve() public {
        _fundAndApprove(alice, 600e6);
        _fundAndApprove(bob, 600e6);
        _bid(alice, 600e6);
        _bid(bob, 600e6);
        _closeAndReveal();
        assertEq(uint8(sale.stage()), uint8(SealedSale.Stage.Revealed));
        vm.expectRevert(SealedSale.SettlementNotTimedOut.selector);
        sale.failAfterTimeout();
        vm.warp(block.timestamp + sale.SETTLEMENT_TIMEOUT());
        sale.failAfterTimeout();

        vm.prank(alice.addr);
        sale.refund();
        vm.prank(bob.addr);
        sale.refund();
        assertEq(_balance(alice), 600e6, "full refund, no creator payout happened");
        assertEq(_balance(bob), 600e6);
        uint256 before = creator.addr.balance;
        vm.prank(creator.addr);
        sale.withdrawReserve();
        assertEq(creator.addr.balance - before, RESERVE);
        vm.expectRevert(abi.encodeWithSelector(SealedSale.WrongStage.selector, SealedSale.Stage.Revealed, SealedSale.Stage.Failed));
        sale.launchOnFlap();
    }

    function test_timeoutCannotFailALaunchedSale() public {
        _fundAndApprove(alice, 600e6);
        _fundAndApprove(bob, 600e6);
        _bid(alice, 600e6);
        _bid(bob, 600e6);
        _closeAndReveal();
        sale.launchOnFlap();
        vm.warp(block.timestamp + sale.SETTLEMENT_TIMEOUT());
        vm.expectRevert(abi.encodeWithSelector(SealedSale.WrongStage.selector, SealedSale.Stage.Closed, SealedSale.Stage.Launched));
        sale.failAfterTimeout();
    }

    // ── 4. double claim / double refund / re-entrancy ────────────────────────

    function test_doubleClaimAndDoubleRequestRevert() public {
        _fundAndApprove(alice, 600e6);
        _fundAndApprove(bob, 600e6);
        _bid(alice, 600e6);
        _bid(bob, 600e6);
        _closeAndReveal();
        sale.launchOnFlap();

        vm.prank(alice.addr);
        sale.requestClaim();
        vm.expectRevert(SealedSale.AlreadyRequested.selector);
        vm.prank(alice.addr);
        sale.requestClaim();

        (uint64 units, bytes memory proof) = decryptPublicWithSignatures(sale.allocHandle(alice.addr));
        sale.claim(alice.addr, abi.encode(units), proof);
        vm.expectRevert(SealedSale.AlreadyClaimed.selector);
        sale.claim(alice.addr, abi.encode(units), proof);

        vm.expectRevert(SealedSale.ClaimNotRequested.selector);
        sale.claim(bob.addr, abi.encode(units), proof);
        vm.expectRevert(SealedSale.NoBid.selector);
        vm.prank(carol.addr);
        sale.requestClaim();
    }

    function test_doubleRefundReverts() public {
        _fundAndApprove(alice, 100e6);
        _bid(alice, 100e6);
        vm.warp(sale.endTime());
        sale.close(); // 1 bidder < minBidders → Failed
        vm.prank(alice.addr);
        sale.refund();
        vm.expectRevert(SealedSale.AlreadyRefunded.selector);
        vm.prank(alice.addr);
        sale.refund();
    }

    function test_claimIsNotReentrant() public {
        portal.setUseReentrantToken(true);
        _fundAndApprove(alice, 600e6);
        _fundAndApprove(bob, 600e6);
        _bid(alice, 600e6);
        _bid(bob, 600e6);
        _closeAndReveal();
        sale.launchOnFlap();

        vm.prank(alice.addr);
        sale.requestClaim();
        (uint64 units, bytes memory proof) = decryptPublicWithSignatures(sale.allocHandle(alice.addr));
        // Token calls back into claim() for bob while the sale is transferring to alice.
        ReentrantLaunchToken(sale.token()).arm(
            address(sale), abi.encodeCall(SealedSale.claim, (bob.addr, abi.encode(units), proof))
        );
        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        sale.claim(alice.addr, abi.encode(units), proof);
    }

    function test_distributionCallbackOnlyFromPortalDuringLaunch() public {
        vm.expectRevert(SealedSale.NotPortal.selector);
        sale.initializeDistribution(address(1), SALE_SUPPLY, "", bytes32(0));
        vm.expectRevert(SealedSale.UnauthorizedDistribution.selector);
        vm.prank(address(portal));
        sale.initializeDistribution(address(1), SALE_SUPPLY, "", bytes32(0));
    }

    // ── 5. stage guards: nothing is revealed before close ────────────────────

    function test_preCloseRevealAndDecryptRevert() public {
        _fundAndApprove(alice, 600e6);
        _bid(alice, 600e6);

        vm.expectRevert(SealedSale.SaleNotEnded.selector);
        sale.close();
        vm.expectRevert(abi.encodeWithSelector(SealedSale.WrongStage.selector, SealedSale.Stage.Closed, SealedSale.Stage.Open));
        sale.revealTotal(abi.encode(uint64(600e6)), hex"");
        vm.expectRevert(); // total is not publicly decryptable while open
        this.publicDecryptTotal();
        vm.expectRevert(abi.encodeWithSelector(SealedSale.WrongStage.selector, SealedSale.Stage.Revealed, SealedSale.Stage.Open));
        sale.launchOnFlap();

        vm.warp(sale.endTime());
        vm.expectRevert(SealedSale.SaleEnded.selector);
        this.bidAs(alice, 1);
    }

    // ── 6. forged decryption proofs ──────────────────────────────────────────

    function test_forgedTotalOrSwappedProofReverts() public {
        _fundAndApprove(alice, 700e6);
        _fundAndApprove(bob, 500e6);
        _bid(alice, 700e6);
        _bid(bob, 500e6);
        vm.warp(sale.endTime());
        sale.close();
        (uint64 total, bytes memory proof) = decryptPublicWithSignatures(sale.totalDemandHandle());

        vm.expectRevert(); // forged value, genuine proof
        sale.revealTotal(abi.encode(total - 1), proof);
        vm.expectRevert(); // inflated value, genuine proof
        sale.revealTotal(abi.encode(total + 1_000e6), proof);
        vm.expectRevert(); // empty proof
        sale.revealTotal(abi.encode(total), hex"");

        sale.revealTotal(abi.encode(total), proof);
        assertEq(sale.totalDemand(), 1_200e6);
        sale.launchOnFlap();

        vm.prank(alice.addr);
        sale.requestClaim();
        vm.prank(bob.addr);
        sale.requestClaim();
        (uint64 aliceUnits, bytes memory aliceProof) = decryptPublicWithSignatures(sale.allocHandle(alice.addr));
        (uint64 bobUnits,) = decryptPublicWithSignatures(sale.allocHandle(bob.addr));
        vm.expectRevert(); // bob reuses alice's proof with his own (smaller) value
        sale.claim(bob.addr, abi.encode(bobUnits), aliceProof);
        vm.expectRevert(); // bob claims alice's larger allocation with alice's proof
        sale.claim(bob.addr, abi.encode(aliceUnits), aliceProof);
    }

    // ── 7. zero operator visibility ──────────────────────────────────────────

    function test_onlyTheBuyerCanDecryptTheirBid() public {
        _fundAndApprove(alice, 600e6);
        _bid(alice, 600e6);
        euint64 h = sale.bidHandle(alice.addr);
        assertEq(decrypt(h, address(sale), alice.key), 600e6, "buyer reads own bid");

        vm.expectRevert(); // creator (deployer) has no ACL access
        this.decryptAs(h, creator.key);
        vm.expectRevert(); // another buyer has no ACL access
        this.decryptAs(h, bob.key);
        // After a second bid the running total is a fresh handle only the sale contract may use.
        _fundAndApprove(bob, 400e6);
        _bid(bob, 400e6);
        euint64 total = sale.totalDemandHandle();
        vm.expectRevert(); // creator cannot read the running total
        this.decryptAs(total, creator.key);
        vm.expectRevert(); // nor can either bidder: the total is sealed until close()
        this.decryptAs(total, alice.key);
        vm.expectRevert();
        this.decryptAs(total, bob.key);
        vm.expectRevert(); // and it is not publicly decryptable before close()
        this.publicDecryptTotal();
    }


    // ── per-wallet limit, applied while the bid stays encrypted ─────────────

    uint64 constant LIMIT = 400e6;

    function test_limit_whaleGetsTheSameShareAsEveryoneAtTheLimit() public {
        sale = _deploySale(2, LIMIT);
        _fundAndApprove(alice, 5_000e6);
        _fundAndApprove(bob, LIMIT);
        _fundAndApprove(carol, LIMIT);
        _bid(alice, 5_000e6); // the whale
        _bid(bob, LIMIT);
        _bid(carol, LIMIT);

        assertEq(decrypt(sale.bidHandle(alice.addr), address(sale), alice.key), LIMIT, "bid cut to the limit");
        assertEq(_balance(alice), 5_000e6 - LIMIT, "the rest never left the wallet");
        assertEq(_closeAndReveal(), 3 * LIMIT);
        sale.launchOnFlap();
        uint256 whale = _claim(alice);
        assertEq(whale, _claim(bob));
        assertEq(whale, _claim(carol));
        assertApproxEqAbs(whale, SALE_SUPPLY / 3, 1e12);
    }

    function test_limit_topUpsCannotPassIt() public {
        sale = _deploySale(2, LIMIT);
        _fundAndApprove(alice, 1_000e6);
        _bid(alice, 300e6);
        _bid(alice, 300e6); // only 100 fits
        assertEq(decrypt(sale.bidHandle(alice.addr), address(sale), alice.key), LIMIT);
        assertEq(_balance(alice), 600e6);
        _bid(alice, type(uint64).max); // nothing fits, nothing wraps around
        assertEq(decrypt(sale.bidHandle(alice.addr), address(sale), alice.key), LIMIT);
        assertEq(_balance(alice), 600e6);
        assertEq(sale.bidderCount(), 1);
    }

    function test_limit_bidsAtOrBelowItAreUntouched() public {
        sale = _deploySale(2, LIMIT);
        _fundAndApprove(alice, LIMIT);
        _fundAndApprove(bob, 1);
        _bid(alice, LIMIT);
        _bid(bob, 1);
        assertEq(decrypt(sale.bidHandle(alice.addr), address(sale), alice.key), LIMIT);
        assertEq(decrypt(sale.bidHandle(bob.addr), address(sale), bob.key), 1);
    }

    function test_limit_failedSaleRefundsExactlyWhatWasTaken() public {
        sale = _deploySale(2, LIMIT);
        _fundAndApprove(alice, 5_000e6);
        _fundAndApprove(bob, 50e6);
        _bid(alice, 5_000e6);
        _bid(bob, 50e6);
        assertEq(_closeAndReveal(), 450e6); // below MIN_RAISE
        vm.prank(alice.addr);
        sale.refund();
        assertEq(_balance(alice), 5_000e6);
    }

    function test_limit_nobodyElseCanTellWhoReachedIt() public {
        sale = _deploySale(2, LIMIT);
        _fundAndApprove(alice, 5_000e6);
        _bid(alice, 5_000e6);
        euint64 h = sale.bidHandle(alice.addr);
        vm.expectRevert();
        this.decryptAs(h, creator.key);
        vm.expectRevert();
        this.decryptAs(h, bob.key);
    }

    // ── ERC-20 pool deposit ──────────────────────────────────────────────────

    /// Deploys with `token` as the pool currency. The creator approves the sale's future address first.
    function _deployErc20(address token, uint256 reserve, uint256 value) internal returns (SealedSale s) {
        SealedSale.Params memory p = SealedSale.Params({
            paymentToken: IERC7984(address(usdc)),
            portal: IPortal(address(portal)),
            cap: CAP,
            minRaise: MIN_RAISE,
            minBidders: 2,
            maxBidPerWallet: 0,
            duration: 1 days,
            saleSupply: SALE_SUPPLY,
            poolSupply: POOL_SUPPLY,
            quoteToken: IERC20(token),
            quoteReserve: reserve,
            salt: keccak256(abi.encode("erc20", token, reserve, value)),
            name: "Sealed Meme",
            symbol: "SEAL",
            meta: ""
        });
        vm.startPrank(creator.addr);
        if (token != address(0)) {
            IERC20(token).approve(vm.computeCreateAddress(creator.addr, vm.getNonce(creator.addr)), reserve);
        }
        s = new SealedSale{value: value}(p);
        vm.stopPrank();
    }

    function _usd() internal returns (MockLaunchToken t) {
        vm.prank(creator.addr);
        t = new MockLaunchToken("USD", "USD", 10_000 ether);
    }

    function test_erc20Pool_launchSpendsExactlyTheReserve() public {
        MockLaunchToken usd = _usd();
        sale = _deployErc20(address(usd), 1_000 ether, 0.005 ether);
        assertEq(usd.balanceOf(address(sale)), 1_000 ether, "deposit locked before bidding");
        assertEq(sale.liquidityReserve(), 1_000 ether);
        _fundAndApprove(alice, 600e6);
        _fundAndApprove(bob, 400e6);
        _bid(alice, 600e6);
        _bid(bob, 400e6);
        _closeAndReveal();
        sale.launchOnFlap();
        assertEq(usd.balanceOf(address(portal)), 1_000 ether);
        assertEq(usd.balanceOf(address(sale)), 0);
        assertEq(usd.allowance(address(sale), address(portal)), 0);
        assertGt(_claim(alice), 0);
    }

    function test_erc20Pool_failedSaleReturnsTheReserveOnce() public {
        MockLaunchToken usd = _usd();
        sale = _deployErc20(address(usd), 1_000 ether, 0.005 ether);
        vm.warp(sale.endTime());
        sale.close(); // no bids
        vm.prank(alice.addr);
        vm.expectRevert(SealedSale.NotCreator.selector);
        sale.withdrawReserve();
        vm.startPrank(creator.addr);
        sale.withdrawReserve();
        assertEq(usd.balanceOf(creator.addr), 10_000 ether);
        vm.expectRevert(SealedSale.AlreadyRefunded.selector);
        sale.withdrawReserve();
        vm.stopPrank();
    }

    function test_erc20Pool_rejectsWrongFunding() public {
        address usd = address(_usd());
        vm.expectRevert(SealedSale.InvalidConfig.selector); // extra BNB would be stuck
        this.deployErc20(usd, 1_000 ether, 0.006 ether);
        vm.expectRevert(SealedSale.InvalidConfig.selector); // no deposit
        this.deployErc20(usd, 0, 0.005 ether);
        vm.expectRevert(SealedSale.InvalidConfig.selector); // a token amount with a native pool
        this.deployErc20(address(0), 1_000 ether, 1 ether);
        vm.expectRevert(); // more than the creator holds
        this.deployErc20(usd, 10_001 ether, 0.005 ether);
    }

    // ── 8. live-chain HCU budget (BSC testnet HCULimit: 20,000,000 per tx, 5,000,000 depth) ─────────

    uint256 constant LIVE_MAX_HCU_PER_TX = 20_000_000;
    uint256 constant LIVE_MAX_HCU_DEPTH = 5_000_000;

    function _assertHCU(string memory label) internal {
        FhevmHCUMeter memory m = lastHCU();
        console.log(label, m.transaction, m.maxHandle);
        assertLt(m.transaction, LIVE_MAX_HCU_PER_TX, label);
        assertLt(m.maxHandle, LIVE_MAX_HCU_DEPTH, label);
    }

    function test_hcuEveryFheCallFitsLiveCaps() public {
        sale = _deploySale(2, 1_200e6); // the limit adds work to every bid, so measure with it on
        _fundAndApprove(alice, 1_200e6);
        _fundAndApprove(bob, 800e6);

        (externalEuint64 e1, bytes memory p1) = encryptUint64(600e6, address(sale), alice.addr);
        resetHCU();
        vm.prank(alice.addr);
        sale.bid(e1, p1);
        _assertHCU("bid (first)");

        (externalEuint64 e2, bytes memory p2) = encryptUint64(600e6, address(sale), alice.addr);
        resetHCU();
        vm.prank(alice.addr);
        sale.bid(e2, p2);
        _assertHCU("bid (top-up)");
        _bid(bob, 800e6);

        vm.warp(sale.endTime());
        resetHCU();
        sale.close();
        _assertHCU("close");
        (uint64 total, bytes memory proof) = decryptPublicWithSignatures(sale.totalDemandHandle());
        sale.revealTotal(abi.encode(total), proof);

        resetHCU();
        sale.launchOnFlap();
        _assertHCU("launchOnFlap");

        resetHCU();
        vm.prank(alice.addr);
        sale.requestClaim();
        _assertHCU("requestClaim (oversubscribed: alloc + refund)");
    }

    // external wrappers so vm.expectRevert can catch library reverts
    function publicDecryptTotal() external returns (uint64) {
        return decryptPublic(sale.totalDemandHandle());
    }

    function decryptAs(euint64 h, uint256 key) external returns (uint64) {
        return decrypt(h, address(sale), key);
    }

    function deployErc20(address token, uint256 reserve, uint256 value) external {
        _deployErc20(token, reserve, value);
    }

    function bidAs(Account memory who, uint64 amount) external {
        _bid(who, amount);
    }
}
