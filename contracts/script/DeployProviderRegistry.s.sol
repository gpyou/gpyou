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

        // Serialize and write addresses JSON artifact (per-contract file to avoid overwrites)
        string memory root = "registry";
        string memory json = vm.serializeAddress(root, "ProviderRegistry", address(registry));
        json = vm.serializeUint(root, "chainId", block.chainid);

        string memory path = string.concat(vm.projectRoot(), "/addresses/", _fileName());
        vm.writeJson(json, path);

        console2.log("Wrote", path);
    }

    function _fileName() internal view returns (string memory) {
        if (block.chainid == 421_614) {
            return "provider-registry.arbitrum-sepolia.json";
        }
        return string.concat("provider-registry.", _toString(block.chainid), ".json");
    }

    function _toString(uint256 value) internal pure returns (string memory) {
        if (value == 0) return "0";
        uint256 temp = value;
        uint256 digits;
        while (temp != 0) {
            digits++;
            temp /= 10;
        }
        bytes memory buffer = new bytes(digits);
        while (value != 0) {
            digits -= 1;
            buffer[digits] = bytes1(uint8(48 + value % 10));
            value /= 10;
        }
        return string(buffer);
    }
}
