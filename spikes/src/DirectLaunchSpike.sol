// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;
import {IPortalTypes, IPortal} from "src/flap/IPortal.sol";
import {Distribution, DistributionTarget} from "src/flap/Distribution.sol";

/// Plain contract (NOT a Portal-recorded Launcher) that locks a salt and launches.
contract DirectLaunchSpike {
    IPortal public immutable portal;
    bytes32 public salt;
    constructor(IPortal p) { portal = p; }
    function lock(bytes32 s) external payable { salt = s; portal.lockSalt{value: msg.value}(s, 0); }
    function launch() external payable returns (address token, address pool) {
        IPortalTypes.CreateTaxTokenParams memory p;
        p.name = "Spike"; p.symbol = "SPK"; p.meta = ""; p.totalSupply = 1_000_000 ether; p.salt = salt;
        p.quoteToken = address(0); p.dexId = 0; p.poolQuote = msg.value; p.poolToken = 1_000_000 ether;
        p.buyTaxRate = 300; p.sellTaxRate = 500; p.taxDuration = 30 days; p.antiFarmerDuration = 1 days;
        IPortalTypes.FeeConfig[] memory f = new IPortalTypes.FeeConfig[](2);
        f[0] = IPortalTypes.FeeConfig({feeType: IPortalTypes.FeeSlotType.DEFLATION, bps: 5000, configData: ""});
        f[1] = IPortalTypes.FeeConfig({feeType: IPortalTypes.FeeSlotType.LP_BPS, bps: 5000, configData: ""});
        p.feeConfigs = f; p.exemptAddrs = new address[](0);
        Distribution memory d = Distribution({target: DistributionTarget.NONE, strategy: address(0), amount: 0, configData: ""});
        IPortalTypes.CreatorBuyParams memory cb;
        return portal.launchTaxTokenV2{value: msg.value}(p, d, cb);
    }
}
