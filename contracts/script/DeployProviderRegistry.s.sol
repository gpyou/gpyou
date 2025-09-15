// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {ProviderRegistry} from "../src/ProviderRegistry.sol";

contract DeployProviderRegistry is Script {
    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");

        vm.startBroadcast(pk);
        ProviderRegistry registry = new ProviderRegistry();
        vm.stopBroadcast();

        console2.log("ProviderRegistry deployed at:", address(registry));

        // Serialize and write addresses JSON artifact for indexers and tooling
        // contracts/addresses/arbitrum-sepolia.json with { "ProviderRegistry": "<addr>", "chainId": 421614 }
        string memory root = "registry";
        string memory json = vm.serializeAddress(root, "ProviderRegistry", address(registry));
        json = vm.serializeUint(root, "chainId", 421614);

        string memory path = string.concat(vm.projectRoot(), "/addresses/arbitrum-sepolia.json");
        vm.writeJson(json, path);

        console2.log("Wrote", path);
    }
}

