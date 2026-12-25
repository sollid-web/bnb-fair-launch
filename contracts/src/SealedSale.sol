// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IPortal, IPortalTypes} from "./flap/IPortal.sol";
import {Distribution, DistributionTarget} from "./flap/Distribution.sol";
import {IStrategy} from "./flap/IStrategy.sol";

/// @title SealedSale
/// @notice Fixed-price sealed token sale paid in a confidential ERC-7984 token (cUSDCMock on BSC testnet),
///         that launches the token on Flap Pool Launch.
///
///         What stays secret: every buyer's spend. Bids are encrypted in the browser, moved as an encrypted
///         ERC-7984 transfer, and summed under FHE. No one, the creator and this contract's deployer included,
///         can decrypt another buyer's bid: the only party granted access to a bid is the buyer.
///
///         What becomes public: the TOTAL demand, once, after the deadline. It is decrypted by Zama's threshold
///         KMS (public decryption) and accepted only with a valid KMS proof checked by `FHE.checkSignatures`
///         against the handle this contract stored. A buyer's token allocation becomes public when that buyer
///         claims, because the launched token is a public ERC-20.
///
///         Pricing: one public price = `cap / saleSupply`. If total demand > cap, every buyer is filled pro-rata
///         and the unfilled part is refunded as an encrypted transfer that is never decrypted on-chain.
///
///         Liquidity funding is DECOUPLED from the sale: Flap's pool is seeded with money that the creator
///         deposits at deployment (`liquidityReserve`): native BNB, or an ERC-20 the Portal accepts (`quoteToken`). cUSDCMock proceeds are paid to the creator as a confidential
///         transfer; they are never converted into pool liquidity. The cUSDCMock price and the pool's opening
///         price are therefore independent numbers, both public.
///
///         Every step that needs a decrypted value is two transactions, because Zama decryption is asynchronous:
///         mark a handle publicly decryptable (tx 1), fetch value + KMS proof off-chain, submit it (tx 2).
contract SealedSale is ZamaMultiChainConfig, ReentrancyGuard, IStrategy {
    using SafeERC20 for IERC20;

    enum Stage {
        Open, // accepting encrypted bids until `endTime`
        Closed, // total demand marked publicly decryptable, waiting for the KMS proof
        Revealed, // total demand verified on-chain and >= minRaise; ready to launch
        Launched, // token live on Flap; buyers request and finish claims
        Failed // below minBidders / minRaise / reveal timed out: full encrypted refunds
    }

    /// @notice Launched tokens have 18 decimals; allocations are computed in units of 1e12 so they fit euint64.
    uint256 public constant ALLOC_SCALE = 1e12;
    /// @notice If the sale is still `Closed` (no verified reveal) or `Revealed` (launch keeps reverting, e.g. Flap's
    ///         USD-priced liquidity floor rose above the reserve) this long after `close()`, anyone can fail it.
    ///         Buyers then get full encrypted refunds and the creator gets the reserve back: funds are never stuck.
    uint256 public constant SETTLEMENT_TIMEOUT = 7 days;
    address internal constant DEAD = 0x000000000000000000000000000000000000dEaD;

    IERC7984 public immutable paymentToken;
    IPortal public immutable portal;
    address public immutable creator;
    /// @notice Hard cap in payment-token base units. Price = cap / saleSupply.
    uint64 public immutable cap;
    /// @notice Soft cap: below it, the sale fails and everyone is refunded.
    uint64 public immutable minRaise;
    /// @notice Minimum number of distinct buyers before the total may be revealed (small crowds would leak).
    uint32 public immutable minBidders;
    /// @notice Most one wallet can bid in total, in payment-token base units. 0 = no limit. Public before bidding.
    uint64 public immutable maxBidPerWallet;
    uint64 public immutable endTime;
    /// @notice Tokens (18 decimals) reserved for buyers. Unsold tokens are burned at launch.
    uint256 public immutable saleSupply;
    /// @notice Tokens (18 decimals) seeded into the Flap pool next to `liquidityReserve`.
    uint256 public immutable poolSupply;
    /// @notice Currency of the pool deposit. address(0) = native BNB.
    IERC20 public immutable quoteToken;
    /// @notice What the creator deposited for the pool's quote side (must clear Flap's liquidity floor).
    uint256 public immutable liquidityReserve;
    bytes32 public immutable launchSalt;

    string public name;
    string public symbol;
    string public meta;

    Stage public stage;
    uint32 public bidderCount;
    uint64 public closedAt;
    /// @notice Verified total demand (payment-token base units). Zero until `revealTotal`.
    uint64 public totalDemand;

    address public token;
    address public pool;
    bool internal launching;
    bool public reserveWithdrawn;

    euint64 internal _totalDemand;
    mapping(address buyer => euint64) internal _bids;
    mapping(address buyer => euint64) internal _allocUnits;
    mapping(address buyer => bool) public claimRequested;
    mapping(address buyer => bool) public claimed;
    mapping(address buyer => bool) public refunded;

    event BidPlaced(address indexed buyer, bytes32 bidHandle);
    event TotalMarkedForReveal(bytes32 totalHandle);
    event TotalRevealed(uint64 totalDemand, Stage stage);
    event SaleFailed(Stage fromStage);
    event LaunchedOnFlap(address indexed token, address indexed pool, uint256 poolQuote, uint256 soldTokens, uint256 burned);
    event ClaimRequested(address indexed buyer, bytes32 allocHandle, bool refundSent);
    event Claimed(address indexed buyer, uint256 tokens);
    event Refunded(address indexed buyer);
    event ReserveWithdrawn(uint256 amount);

    error InvalidConfig();
    error WrongStage(Stage expected, Stage actual);
    error SaleEnded();
    error SaleNotEnded();
    error NoBid();
    error AlreadyRequested();
    error ClaimNotRequested();
    error AlreadyClaimed();
    error AlreadyRefunded();
    error NotCreator();
    error NotPortal();
    error UnauthorizedDistribution();
    error SettlementNotTimedOut();
    error NativeTransferFailed();

    struct Params {
        IERC7984 paymentToken;
        IPortal portal;
        uint64 cap;
        uint64 minRaise;
        uint32 minBidders;
        uint64 maxBidPerWallet; // payment-token base units; 0 = no limit
        uint64 duration;
        uint256 saleSupply;
        uint256 poolSupply;
        IERC20 quoteToken; // pool currency; address(0) = native BNB
        uint256 quoteReserve; // pool deposit when `quoteToken` is an ERC-20; 0 for native BNB
        bytes32 salt; // mined off-chain so the token address ends in 0x7777 (Flap requirement)
        string name;
        string symbol;
        string meta;
    }

    /// @param p Sale parameters.
    /// @dev Native pool: `msg.value` = Flap `SALT_LOCK_FEE` + `liquidityReserve`. ERC-20 pool: `msg.value` = the fee,
    ///      and `quoteReserve` is pulled from the creator, who approves this contract's future address first. Either
    ///      way the deposit is locked before the first bid. The salt is locked from this contract,
    ///      because the Portal only lets the locker launch with it.
    constructor(Params memory p) payable {
        if (
            address(p.paymentToken) == address(0) || address(p.portal) == address(0) || p.cap == 0
                || p.minRaise == 0 || p.minRaise > p.cap || p.minBidders == 0 || p.duration == 0 || p.saleSupply == 0
                || p.poolSupply == 0 || p.saleSupply % ALLOC_SCALE != 0 || p.saleSupply / ALLOC_SCALE > type(uint64).max
                || p.salt == bytes32(0)
        ) revert InvalidConfig();

        uint256 fee = p.portal.SALT_LOCK_FEE();
        bool native = address(p.quoteToken) == address(0);
        if (native ? msg.value <= fee || p.quoteReserve != 0 : msg.value != fee || p.quoteReserve == 0) {
            revert InvalidConfig();
        }

        paymentToken = p.paymentToken;
        portal = p.portal;
        creator = msg.sender;
        cap = p.cap;
        minRaise = p.minRaise;
        minBidders = p.minBidders;
        maxBidPerWallet = p.maxBidPerWallet;
        endTime = uint64(block.timestamp) + p.duration;
        saleSupply = p.saleSupply;
        poolSupply = p.poolSupply;
        quoteToken = p.quoteToken;
        liquidityReserve = native ? msg.value - fee : p.quoteReserve;
        launchSalt = p.salt;
        name = p.name;
        symbol = p.symbol;
        meta = p.meta;

        if (!native) {
            p.quoteToken.safeTransferFrom(msg.sender, address(this), p.quoteReserve);
            // A token that takes a fee on transfer would leave the pool short.
            if (p.quoteToken.balanceOf(address(this)) < p.quoteReserve) revert InvalidConfig();
        }
        p.portal.lockSalt{value: fee}(p.salt, uint8(IPortalTypes.LaunchKind.DIRECT_V2_POOL_TAX));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 1. Encrypted bid
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice Commit an encrypted amount of the payment token. The buyer must first call
    ///         `paymentToken.setOperator(address(this), until)`. Bids can be topped up; they cannot be withdrawn
    ///         before the sale settles.
    /// @dev ERC-7984 moves an encrypted zero instead of reverting when the balance is short, so the bid is
    ///      credited with the amount ACTUALLY transferred, never the amount requested.
    ///      With a per-wallet limit, only the part that fits is pulled and the rest never leaves the wallet. The
    ///      check runs on encrypted values and never reverts, so it does not reveal who reached the limit.
    ///      One person can still use several wallets: this limits wallets, not people.
    function bid(externalEuint64 encryptedAmount, bytes calldata inputProof) external nonReentrant {
        if (stage != Stage.Open) revert WrongStage(Stage.Open, stage);
        if (block.timestamp >= endTime) revert SaleEnded();

        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        euint64 previous = _bids[msg.sender];
        if (maxBidPerWallet != 0) {
            // `previous` never exceeds the limit, so the subtraction cannot wrap.
            amount = FHE.isInitialized(previous)
                ? FHE.min(amount, FHE.sub(maxBidPerWallet, previous))
                : FHE.min(amount, maxBidPerWallet);
        }
        FHE.allowTransient(amount, address(paymentToken));
        euint64 received = paymentToken.confidentialTransferFrom(msg.sender, address(this), amount);

        euint64 updated;
        if (FHE.isInitialized(previous)) {
            updated = FHE.add(previous, received);
        } else {
            updated = received;
            bidderCount += 1;
        }
        _bids[msg.sender] = updated;
        FHE.allowThis(updated);
        FHE.allow(updated, msg.sender); // the buyer, and only the buyer, may decrypt their own bid

        _totalDemand = FHE.isInitialized(_totalDemand) ? FHE.add(_totalDemand, received) : received;
        FHE.allowThis(_totalDemand); // nobody is allowed to read the running total

        emit BidPlaced(msg.sender, FHE.toBytes32(updated));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 2. Close and reveal ONLY the total demand
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice After the deadline, mark the total demand publicly decryptable. Below `minBidders` the sale fails
    ///         without revealing anything, so a tiny crowd's total never exposes an individual bid.
    function close() external {
        if (stage != Stage.Open) revert WrongStage(Stage.Open, stage);
        if (block.timestamp < endTime) revert SaleNotEnded();

        if (bidderCount < minBidders) {
            stage = Stage.Failed;
            emit SaleFailed(Stage.Open);
            return;
        }
        _totalDemand = FHE.makePubliclyDecryptable(_totalDemand);
        stage = Stage.Closed;
        closedAt = uint64(block.timestamp);
        emit TotalMarkedForReveal(FHE.toBytes32(_totalDemand));
    }

    /// @notice Submit the KMS-decrypted total and its proof. Permissionless: the proof, not the caller, is trusted.
    /// @dev The proof is checked against the handle stored here, never one supplied by the caller. A forged value or
    ///      a proof for another handle reverts in `FHE.checkSignatures`. Runs once (stage advances).
    function revealTotal(bytes calldata abiEncodedTotal, bytes calldata decryptionProof) external {
        if (stage != Stage.Closed) revert WrongStage(Stage.Closed, stage);

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(_totalDemand);
        FHE.checkSignatures(handles, abiEncodedTotal, decryptionProof);

        uint64 total = abi.decode(abiEncodedTotal, (uint64));
        totalDemand = total;
        stage = total >= minRaise ? Stage.Revealed : Stage.Failed;
        emit TotalRevealed(total, stage);
    }

    /// @notice Escape hatch, see `SETTLEMENT_TIMEOUT`. Permissionless.
    function failAfterTimeout() external {
        Stage s = stage;
        if (s != Stage.Closed && s != Stage.Revealed) revert WrongStage(Stage.Closed, s);
        if (block.timestamp < closedAt + SETTLEMENT_TIMEOUT) revert SettlementNotTimedOut();
        stage = Stage.Failed;
        emit SaleFailed(s);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 3. Launch on Flap
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice Launch the token through the live Flap Portal (`launchTaxTokenV2`), seeding the pool with the
    ///         creator's `liquidityReserve` and `poolSupply` tokens. `saleSupply` comes back to this contract
    ///         through Flap's distribution callback. Unsold sale tokens are burned. The creator is paid
    ///         `min(totalDemand, cap)` as a confidential transfer (that number is already public via the reveal).
    /// @dev This contract launches as an ordinary Portal caller: no Flap factory enablement is needed. Permissionless.
    function launchOnFlap() external nonReentrant {
        if (stage != Stage.Revealed) revert WrongStage(Stage.Revealed, stage);
        stage = Stage.Launched;

        uint64 filled = totalDemand < cap ? totalDemand : cap;
        uint256 sold = (uint256(filled) * saleSupply) / cap;

        IPortalTypes.CreateTaxTokenParams memory p = _launchParams();
        Distribution memory dist = Distribution({
            target: DistributionTarget.EXPLICIT,
            strategy: address(this),
            amount: uint128(saleSupply),
            configData: ""
        });
        IPortalTypes.CreatorBuyParams memory noBuy;

        bool native = address(quoteToken) == address(0);
        if (!native) quoteToken.forceApprove(address(portal), liquidityReserve);
        launching = true;
        (address token_, address pool_) =
            portal.launchTaxTokenV2{value: native ? liquidityReserve : 0}(p, dist, noBuy);
        launching = false;
        token = token_;
        pool = pool_;

        uint256 burned = saleSupply - sold;
        if (burned != 0) IERC20(token_).safeTransfer(DEAD, burned);

        euint64 proceeds = FHE.asEuint64(filled);
        FHE.allowTransient(proceeds, address(paymentToken));
        paymentToken.confidentialTransfer(creator, proceeds);

        emit LaunchedOnFlap(token_, pool_, liquidityReserve, sold, burned);
    }

    /// @inheritdoc IStrategy
    /// @dev Flap callback inside `launchOnFlap`: pull exactly the approved sale allocation.
    function initializeDistribution(address token_, uint256 amount, bytes calldata, bytes32) external override {
        if (msg.sender != address(portal)) revert NotPortal();
        if (!launching || amount != saleSupply || token_ == address(0)) revert UnauthorizedDistribution();
        IERC20(token_).safeTransferFrom(msg.sender, address(this), amount);
        emit FlapDistributionInitialized(token_, amount);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 4. Claim tokens and receive the confidential refund
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice Step 1 of 2. Sends the buyer's unfilled cUSDCMock back as an ENCRYPTED transfer (amount never
    ///         decrypted on-chain) and marks the buyer's token allocation publicly decryptable.
    /// @dev allocation = bid * saleSupply / max(totalDemand, cap); refund = bid * (totalDemand - cap) / totalDemand
    ///      when oversubscribed, else zero. Both use FHE.mulDiv with public divisors. Refunds round DOWN, so the
    ///      contract always holds enough for the creator payout plus every refund.
    function requestClaim() external nonReentrant {
        if (stage != Stage.Launched) revert WrongStage(Stage.Launched, stage);
        euint64 bidAmount = _bids[msg.sender];
        if (!FHE.isInitialized(bidAmount)) revert NoBid();
        if (claimRequested[msg.sender]) revert AlreadyRequested();
        claimRequested[msg.sender] = true;

        uint64 denominator = totalDemand > cap ? totalDemand : cap;
        euint64 allocUnits = FHE.mulDiv(bidAmount, uint64(saleSupply / ALLOC_SCALE), denominator);
        FHE.allowThis(allocUnits);
        allocUnits = FHE.makePubliclyDecryptable(allocUnits);
        _allocUnits[msg.sender] = allocUnits;

        bool refundSent;
        if (totalDemand > cap) {
            euint64 refundAmount = FHE.mulDiv(bidAmount, totalDemand - cap, totalDemand);
            FHE.allowTransient(refundAmount, address(paymentToken));
            paymentToken.confidentialTransfer(msg.sender, refundAmount);
            refundSent = true;
        }
        emit ClaimRequested(msg.sender, FHE.toBytes32(allocUnits), refundSent);
    }

    /// @notice Step 2 of 2. Submit the KMS-decrypted allocation and proof; tokens go to `buyer`. Permissionless.
    function claim(address buyer, bytes calldata abiEncodedAllocUnits, bytes calldata decryptionProof)
        external
        nonReentrant
    {
        if (stage != Stage.Launched) revert WrongStage(Stage.Launched, stage);
        if (!claimRequested[buyer]) revert ClaimNotRequested();
        if (claimed[buyer]) revert AlreadyClaimed();

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(_allocUnits[buyer]);
        FHE.checkSignatures(handles, abiEncodedAllocUnits, decryptionProof);
        claimed[buyer] = true;

        uint256 amount = uint256(abi.decode(abiEncodedAllocUnits, (uint64))) * ALLOC_SCALE;
        if (amount != 0) IERC20(token).safeTransfer(buyer, amount);
        emit Claimed(buyer, amount);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Failure path
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice Failed sale: return the buyer's whole bid as an encrypted transfer (never decrypted).
    function refund() external nonReentrant {
        if (stage != Stage.Failed) revert WrongStage(Stage.Failed, stage);
        euint64 bidAmount = _bids[msg.sender];
        if (!FHE.isInitialized(bidAmount)) revert NoBid();
        if (refunded[msg.sender]) revert AlreadyRefunded();
        refunded[msg.sender] = true;

        FHE.allowTransient(bidAmount, address(paymentToken));
        paymentToken.confidentialTransfer(msg.sender, bidAmount);
        emit Refunded(msg.sender);
    }

    /// @notice Failed sale: the creator takes back the liquidity reserve.
    function withdrawReserve() external nonReentrant {
        if (stage != Stage.Failed) revert WrongStage(Stage.Failed, stage);
        if (msg.sender != creator) revert NotCreator();
        if (reserveWithdrawn) revert AlreadyRefunded();
        reserveWithdrawn = true;
        if (address(quoteToken) == address(0)) {
            (bool ok,) = creator.call{value: liquidityReserve}("");
            if (!ok) revert NativeTransferFailed();
        } else {
            quoteToken.safeTransfer(creator, liquidityReserve);
        }
        emit ReserveWithdrawn(liquidityReserve);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Views (handles only: holding a handle does not grant decryption)
    // ─────────────────────────────────────────────────────────────────────────

    function bidHandle(address buyer) external view returns (euint64) {
        return _bids[buyer];
    }

    function totalDemandHandle() external view returns (euint64) {
        return _totalDemand;
    }

    function allocHandle(address buyer) external view returns (euint64) {
        return _allocUnits[buyer];
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Flap launch parameters (same shape proven in spikes/test/DirectLaunchFork.t.sol)
    // ─────────────────────────────────────────────────────────────────────────

    function _launchParams() internal view returns (IPortalTypes.CreateTaxTokenParams memory p) {
        p.name = name;
        p.symbol = symbol;
        p.meta = meta;
        p.totalSupply = saleSupply + poolSupply;
        p.salt = launchSalt;
        p.quoteToken = address(quoteToken);
        p.dexId = 0;
        p.poolQuote = liquidityReserve;
        p.poolToken = poolSupply;
        p.buyTaxRate = 300;
        p.sellTaxRate = 500;
        p.taxDuration = 30 days;
        p.antiFarmerDuration = 1 days;
        IPortalTypes.FeeConfig[] memory fees = new IPortalTypes.FeeConfig[](2);
        fees[0] = IPortalTypes.FeeConfig({feeType: IPortalTypes.FeeSlotType.DEFLATION, bps: 5000, configData: ""});
        fees[1] = IPortalTypes.FeeConfig({feeType: IPortalTypes.FeeSlotType.LP_BPS, bps: 5000, configData: ""});
        p.feeConfigs = fees;
        p.exemptAddrs = new address[](0);
    }
}
