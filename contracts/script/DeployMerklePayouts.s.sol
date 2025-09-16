// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {MerklePayouts} from "../src/MerklePayouts.sol";

contract DeployMerklePayouts is Script {
    function run() external {
        address token = vm.envAddress("GPY_TOKEN_ADDR");
        address admin = vm.envAddress("ADMIN_ADDR");
        address rootSubmitter = vm.envOr("ROOT_SUBMITTER_ADDR", address(0));

        uint256 pk = vm.envUint("PRIVATE_KEY");
        vm.startBroadcast(pk);

        MerklePayouts payouts = new MerklePayouts(token, admin);
        console2.log("MerklePayouts deployed at:", address(payouts));

        if (rootSubmitter != address(0)) {
            // grant ROOT_SUBMITTER_ROLE
            payouts.grantRootSubmitter(rootSubmitter);
            console2.log("Granted ROOT_SUBMITTER_ROLE to:", rootSubmitter);
        }

        vm.stopBroadcast();

        // Serialize and write addresses artifact under contracts/addresses/
        string memory obj = "addresses";
        string memory json = vm.serializeAddress(obj, "MerklePayouts", address(payouts));
        json = vm.serializeAddress(obj, "GPY", token);
        json = vm.serializeUint(obj, "chainId", block.chainid);
        string memory path = string.concat("addresses/", _fileName());
        vm.writeJson(json, path);
    }

    function _fileName() internal view returns (string memory) {
        // Use per-contract file names to avoid overwrite when deploying multiple contracts
        if (block.chainid == 421_614) {
            return "merkle-payouts.arbitrum-sepolia.json";
        }
        return string.concat("merkle-payouts.", _toString(block.chainid), ".json");
    }

    function _toString(uint256 value) internal pure returns (string memory) {
        if (value == 0) {
            return "0";
        }
        uint256 temp = value;
        uint256 digits;
        while (temp != 0) {
            digits++;
            temp /= 10;
        }
        bytes memory buffer = new bytes(digits);
        while (value != 0) {
            digits -= 1;
            buffer[digits] = bytes1(uint8(48 + uint256(value % 10)));
            value /= 10;
        }
        return string(buffer);
    }
}
