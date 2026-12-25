// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Script, console} from "forge-std/Script.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {SealedSale} from "../src/SealedSale.sol";
import {IPortal} from "../src/flap/IPortal.sol";
import {FlapSalt} from "./FlapSalt.sol";

/// @notice Gate 2B deployment of one SealedSale on BSC testnet (chain 97).
/// @dev Dry run (no key, no broadcast):  forge script script/Deploy.s.sol --fork-url $RPC --sender <deployer>
///      Broadcast: DEPLOYER_KEY=$(jq -r '.[0].private_key' ~/.sealedsale/deployer.json) forge script ... --broadcast
///      The key is read from a process-scoped variable and is never written to disk or printed.
contract Deploy is Script {
    IPortal constant PORTAL = IPortal(0x000042108465206185A077Edc3F3fd2b49060000);
    IERC7984 constant CUSDC = IERC7984(0xbD875FBC6048461f703691793049Da082CeF9e78);

    function run() external returns (SealedSale sale) {
        require(block.chainid == 97, "BSC testnet only");
        uint256 reserve = vm.envOr("RESERVE_WEI", uint256(1.6 ether));
        uint64 duration = uint64(vm.envOr("DURATION_SECONDS", uint256(15 minutes)));

        uint64 maxBid = uint64(vm.envOr("MAX_BID_PER_WALLET", uint256(100e6))); // 100 cUSDC; 0 = no limit

        bytes32 salt = FlapSalt.mine(address(PORTAL), block.timestamp);
        SealedSale.Params memory p = SealedSale.Params({
            paymentToken: CUSDC,
            portal: PORTAL,
            cap: 200e6, // 200 cUSDC hard cap
            minRaise: 100e6, // 100 cUSDC soft cap
            minBidders: 2,
            maxBidPerWallet: maxBid,
            duration: duration,
            saleSupply: 200_000 ether,
            poolSupply: 800_000 ether,
            salt: salt,
            name: "SealedSale Demo",
            symbol: "SEALD",
            meta: ""
        });

        uint256 value = PORTAL.SALT_LOCK_FEE() + reserve;
        uint256 key = vm.envOr("DEPLOYER_KEY", uint256(0));
        if (key == 0) vm.startBroadcast();
        else vm.startBroadcast(key);
        sale = new SealedSale{value: value}(p);
        vm.stopBroadcast();

        console.log("SealedSale     :", address(sale));
        console.log("token (pred.)  :", FlapSalt.predict(address(PORTAL), salt));
        console.log("value sent     :", value);
        console.log("endTime        :", sale.endTime());
    }
}
