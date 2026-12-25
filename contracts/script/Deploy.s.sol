// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Script, console} from "forge-std/Script.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {ConfidentialLaunchTokenFactory} from "../src/ConfidentialLaunchToken.sol";
import {SealedSale} from "../src/SealedSale.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IPortal} from "../src/flap/IPortal.sol";
import {FlapSalt} from "./FlapSalt.sol";

interface ITestUsd is IERC20 {
    function mint(address to, uint256 amount) external;
}

/// @notice Deploys one SealedSale, and the shared token factory unless TOKEN_FACTORY names an existing one.
///         ops/local.mjs runs this same script on a local copy of BSC testnet.
/// @dev Dry run (no key, no broadcast):  forge script script/Deploy.s.sol --fork-url $RPC --sender <deployer>
///      Broadcast: DEPLOYER_KEY=$(jq -r '.[0].private_key' ~/.sealedsale/deployer.json) forge script ... --broadcast
///      The key is read from a process-scoped variable and is never written to disk or printed.
contract Deploy is Script {
    IPortal constant PORTAL = IPortal(0x000042108465206185A077Edc3F3fd2b49060000);
    IERC7984 constant CUSDC = IERC7984(0xbD875FBC6048461f703691793049Da082CeF9e78);
    /// Flap's test dollar (18 decimals, open mint), accepted by the Portal as a pool currency at $1.
    ITestUsd constant FLAP_USD = ITestUsd(0x190C989D5665a0e404B444b53CAE9AbCfb600157);

    function run() external returns (SealedSale sale) {
        require(block.chainid == 97, "BSC testnet only");
        ConfidentialLaunchTokenFactory factory = ConfidentialLaunchTokenFactory(vm.envOr("TOKEN_FACTORY", address(0)));
        bool newFactory = address(factory) == address(0);
        uint256 reserve = vm.envOr("RESERVE_USD_WEI", uint256(1_000 ether)); // floor at this split: 937.50
        uint64 duration = uint64(vm.envOr("DURATION_SECONDS", uint256(15 minutes)));

        uint64 maxBid = uint64(vm.envOr("MAX_BID_PER_WALLET", uint256(100e6))); // 100 cUSDC; 0 = no limit

        bytes32 salt = FlapSalt.mine(address(PORTAL), block.timestamp);
        SealedSale.Params memory p = SealedSale.Params({
            paymentToken: CUSDC,
            portal: PORTAL,
            tokenFactory: factory,
            cap: 200e6, // 200 cUSDC hard cap
            minRaise: 100e6, // 100 cUSDC soft cap
            minBidders: 2,
            maxBidPerWallet: maxBid,
            duration: duration,
            saleSupply: 200_000 ether,
            poolSupply: 800_000 ether,
            quoteToken: FLAP_USD,
            quoteReserve: reserve,
            salt: salt,
            name: "SealedSale Demo",
            symbol: "SEALD",
            meta: ""
        });

        uint256 fee = PORTAL.SALT_LOCK_FEE();
        uint256 key = vm.envOr("DEPLOYER_KEY", uint256(0));
        address deployer = key == 0 ? msg.sender : vm.addr(key);
        address predicted = vm.computeCreateAddress(deployer, vm.getNonce(deployer) + (newFactory ? 3 : 2));
        if (key == 0) vm.startBroadcast();
        else vm.startBroadcast(key);
        if (newFactory) p.tokenFactory = new ConfidentialLaunchTokenFactory();
        FLAP_USD.mint(deployer, reserve);
        FLAP_USD.approve(predicted, reserve);
        sale = new SealedSale{value: fee}(p);
        vm.stopBroadcast();
        require(address(sale) == predicted, "unexpected sale address");

        console.log("SealedSale     :", address(sale));
        console.log("token factory  :", address(p.tokenFactory));
        console.log("token (pred.)  :", FlapSalt.predict(address(PORTAL), salt));
        console.log("pool deposit   :", reserve);
        console.log("endTime        :", sale.endTime());
    }
}
