// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, console2} from "forge-std/Test.sol";
import {MerklePayouts} from "../src/MerklePayouts.sol";
import {ERC20Mock} from "@openzeppelin/contracts/mocks/token/ERC20Mock.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";

contract MerklePayoutsTest is Test {
    // Mirror events for expectation matching
    event RootSubmitted(uint64 indexed epochId, bytes32 indexed merkleRoot, string manifestUri);
    event Claimed(uint64 indexed epochId, address indexed account, uint256 amount, address to);
    event EmergencyWithdrawal(address indexed to, uint256 amount);
    event Paused(address account);
    event Unpaused(address account);
    ERC20Mock internal token;
    MerklePayouts internal payouts;

    address internal admin;
    address internal aggregator;
    address internal alice;
    address internal bob;
    address internal charlie;

    function setUp() public {
        admin = makeAddr("admin");
        aggregator = makeAddr("aggregator");
        alice = makeAddr("alice");
        bob = makeAddr("bob");
        charlie = makeAddr("charlie");

        token = new ERC20Mock();
        payouts = new MerklePayouts(address(token), admin);

        // grant root submitter role to aggregator
        vm.prank(admin);
        payouts.grantRootSubmitter(aggregator);
    }

    // --- Helpers ---

    function _leaf(address account, uint256 amount) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(account, amount));
    }

    function _root1(bytes32 leaf) internal pure returns (bytes32) {
        return leaf; // single-leaf tree
    }

    function _root2(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encodePacked(a, b)) : keccak256(abi.encodePacked(b, a));
    }

    // --- Tests ---

    function testRootSubmissionAccessAndNoOverwrite() public {
        uint64 epochId = 1;
        bytes32 root = _root1(_leaf(alice, 1e18));

        // Non-submitter cannot submit
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, address(this), payouts.ROOT_SUBMITTER_ROLE()));
        payouts.submitRoot(epochId, root, "ipfs://manifest");

        // Submitter can submit
        vm.prank(aggregator);
        vm.expectEmit(true, true, true, true);
        emit RootSubmitted(epochId, root, "ipfs://manifest");
        payouts.submitRoot(epochId, root, "ipfs://manifest");

        // Cannot overwrite
        vm.prank(aggregator);
        vm.expectRevert(MerklePayouts.RootAlreadySet.selector);
        payouts.submitRoot(epochId, root, "ipfs://manifest2");
    }

    function testSubmitRootZeroReverts() public {
        uint64 epochId = 2;

        vm.prank(aggregator);
        vm.expectRevert(MerklePayouts.MerkleRootIsZero.selector);
        payouts.submitRoot(epochId, bytes32(0), "ipfs://manifest");
    }

    function testClaimHappyPathAndDoubleClaimPrevention() public {
        uint64 epochId = 1;
        uint256 amount = 100 ether;
        bytes32 leaf = _leaf(alice, amount);
        bytes32 root = _root1(leaf);

        vm.prank(aggregator);
        payouts.submitRoot(epochId, root, "https://example.com/manifest.json");

        // Fund contract
        token.mint(address(payouts), amount);

        // Alice claims successfully
        vm.prank(alice);
        vm.expectEmit(true, true, true, true);
        emit Claimed(epochId, alice, amount, alice);
        payouts.claim(epochId, amount, new bytes32[](0));

        assertEq(token.balanceOf(alice), amount, "alice received amount");
        assertTrue(payouts.claimed(epochId, alice), "marked claimed");

        // Second claim reverts
        vm.prank(alice);
        vm.expectRevert(MerklePayouts.AlreadyClaimed.selector);
        payouts.claim(epochId, amount, new bytes32[](0));
    }

    function testInvalidProofWrongAccountOrAmount() public {
        uint64 epochId = 1;
        uint256 amount = 5 ether;
        bytes32 root = _root1(_leaf(alice, amount));
        vm.prank(aggregator);
        payouts.submitRoot(epochId, root, "ipfs://m");
        token.mint(address(payouts), amount);

        // Bob tries to claim -> invalid proof
        vm.prank(bob);
        vm.expectRevert(MerklePayouts.InvalidProof.selector);
        payouts.claim(epochId, amount, new bytes32[](0));

        // Alice uses wrong amount -> invalid proof
        vm.prank(alice);
        vm.expectRevert(MerklePayouts.InvalidProof.selector);
        payouts.claim(epochId, amount + 1, new bytes32[](0));
    }

    function testPauseBlocksSubmitAndClaimsAndUnpauseRestores() public {
        // Pause by admin
        vm.prank(admin);
        vm.expectEmit(true, true, true, true);
        emit Paused(admin);
        payouts.pause();

        // Submit blocked while paused
        vm.prank(aggregator);
        vm.expectRevert(); // Pausable revert
        payouts.submitRoot(1, _root1(_leaf(alice, 1)), "ipfs://m");

        // Claim blocked while paused
        // First set root while unpaused
        vm.prank(admin);
        payouts.unpause();

        vm.prank(aggregator);
        payouts.submitRoot(2, _root1(_leaf(alice, 1 ether)), "ipfs://m");
        token.mint(address(payouts), 1 ether);

        // Pause again
        vm.prank(admin);
        vm.expectEmit(true, true, true, true);
        emit Paused(admin);
        payouts.pause();

        vm.prank(alice);
        vm.expectRevert();
        payouts.claim(2, 1 ether, new bytes32[](0));

        // Unpause and claim works
        vm.prank(admin);
        vm.expectEmit(true, true, true, true);
        emit Unpaused(admin);
        payouts.unpause();

        vm.prank(alice);
        payouts.claim(2, 1 ether, new bytes32[](0));
        assertEq(token.balanceOf(alice), 1 ether);
    }

    function testClaimTo() public {
        uint64 epochId = 3;
        uint256 amount = 7 ether;
        bytes32 root = _root1(_leaf(alice, amount));
        vm.prank(aggregator);
        payouts.submitRoot(epochId, root, "ipfs://m");
        token.mint(address(payouts), amount);

        // Zero to reverts
        vm.prank(alice);
        vm.expectRevert(MerklePayouts.ZeroAddress.selector);
        payouts.claimTo(epochId, address(0), amount, new bytes32[](0));

        // Claim to charlie
        vm.prank(alice);
        payouts.claimTo(epochId, charlie, amount, new bytes32[](0));
        assertEq(token.balanceOf(charlie), amount);
        assertTrue(payouts.claimed(epochId, alice));
    }

    function testBatchClaimAndAtomicity() public {
        uint64[] memory epochs = new uint64[](2);
        epochs[0] = 10;
        epochs[1] = 11;
        uint256[] memory amts = new uint256[](2);
        amts[0] = 2 ether;
        amts[1] = 3 ether;

        // Prepare roots for alice for both epochs (single leaf trees)
        vm.startPrank(aggregator);
        payouts.submitRoot(epochs[0], _root1(_leaf(alice, amts[0])), "u0");
        payouts.submitRoot(epochs[1], _root1(_leaf(alice, amts[1])), "u1");
        vm.stopPrank();

        token.mint(address(payouts), amts[0] + amts[1]);

        bytes32[][] memory proofs = new bytes32[][](2);
        proofs[0] = new bytes32[](0);
        proofs[1] = new bytes32[](0);

        vm.prank(alice);
        payouts.batchClaim(epochs, amts, proofs);
        assertEq(token.balanceOf(alice), amts[0] + amts[1]);
        assertTrue(payouts.claimed(epochs[0], alice));
        assertTrue(payouts.claimed(epochs[1], alice));

        // Partial failure should revert entire batch
        uint64[] memory epochs2 = new uint64[](2);
        epochs2[0] = 12;
        epochs2[1] = 13;
        uint256[] memory amts2 = new uint256[](2);
        amts2[0] = 1 ether;
        amts2[1] = 1 ether;
        vm.startPrank(aggregator);
        payouts.submitRoot(epochs2[0], _root1(_leaf(alice, amts2[0])), "u2");
        payouts.submitRoot(epochs2[1], _root1(_leaf(alice, amts2[1])), "u3");
        vm.stopPrank();
        token.mint(address(payouts), 2 ether);

        bytes32[][] memory proofs2 = new bytes32[][](2);
        proofs2[0] = new bytes32[](0);
        proofs2[1] = new bytes32[](0);

        // Introduce wrong amount in second element to force revert
        amts2[1] = 2 ether;
        vm.prank(alice);
        vm.expectRevert(MerklePayouts.InvalidProof.selector);
        payouts.batchClaim(epochs2, amts2, proofs2);

        // Ensure no partial claims happened
        assertFalse(payouts.claimed(epochs2[0], alice));
        assertFalse(payouts.claimed(epochs2[1], alice));
    }

    function testEmergencyWithdrawOnlyAdminAndPaused() public {
        // Fund
        token.mint(address(payouts), 10 ether);

        // Not paused -> reverts
        vm.prank(admin);
        vm.expectRevert(MerklePayouts.NotPaused.selector);
        payouts.emergencyWithdraw(bob, 1 ether);

        // Pause then withdraw
        vm.prank(admin);
        payouts.pause();

        vm.prank(admin);
        vm.expectEmit(true, true, true, true);
        emit EmergencyWithdrawal(bob, 1 ether);
        payouts.emergencyWithdraw(bob, 1 ether);
        assertEq(token.balanceOf(bob), 1 ether);
    }

    function testTwoStepOwnershipTransferUpdatesAdminRole() public {
        address newOwner = makeAddr("newOwner");
        address newSubmitter = makeAddr("newSubmitter");

        vm.prank(admin);
        payouts.transferOwnership(newOwner);

        vm.prank(newOwner);
        payouts.acceptOwnership();

        bytes32 adminRole = payouts.DEFAULT_ADMIN_ROLE();

        assertTrue(payouts.hasRole(adminRole, newOwner), "new owner granted admin role");
        assertFalse(payouts.hasRole(adminRole, admin), "previous owner admin role revoked");

        vm.prank(newOwner);
        payouts.grantRootSubmitter(newSubmitter);
        assertTrue(payouts.hasRole(payouts.ROOT_SUBMITTER_ROLE(), newSubmitter), "new submitter granted");

        vm.prank(newOwner);
        payouts.pause();
        assertTrue(payouts.paused(), "new owner can pause");

        vm.prank(admin);
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector, admin, adminRole
            )
        );
        payouts.unpause();

        vm.prank(newOwner);
        payouts.unpause();
        assertFalse(payouts.paused(), "new owner can unpause");
    }

    function testGasSanitySingleVsBatch() public {
        // Setup two epochs for alice
        uint64 e1 = 20; uint64 e2 = 21;
        uint256 a1 = 1 ether; uint256 a2 = 1 ether;
        vm.startPrank(aggregator);
        payouts.submitRoot(e1, _root1(_leaf(alice, a1)), "u1");
        payouts.submitRoot(e2, _root1(_leaf(alice, a2)), "u2");
        vm.stopPrank();
        token.mint(address(payouts), a1 + a2);

        // Measure two singles
        vm.prank(alice);
        uint256 g0 = gasleft();
        payouts.claim(e1, a1, new bytes32[](0));
        uint256 used1 = g0 - gasleft();

        vm.prank(alice);
        uint256 g1 = gasleft();
        payouts.claim(e2, a2, new bytes32[](0));
        uint256 used2 = g1 - gasleft();

        // Reset for batch test
        // Fresh epochs
        uint64[] memory eps = new uint64[](2);
        eps[0] = 30; eps[1] = 31;
        uint256[] memory amts = new uint256[](2);
        amts[0] = a1; amts[1] = a2;
        vm.startPrank(aggregator);
        payouts.submitRoot(eps[0], _root1(_leaf(alice, amts[0])), "m1");
        payouts.submitRoot(eps[1], _root1(_leaf(alice, amts[1])), "m2");
        vm.stopPrank();
        token.mint(address(payouts), a1 + a2);

        bytes32[][] memory proofs = new bytes32[][](2);
        proofs[0] = new bytes32[](0);
        proofs[1] = new bytes32[](0);

        vm.prank(alice);
        uint256 g2 = gasleft();
        payouts.batchClaim(eps, amts, proofs);
        uint256 usedBatch = g2 - gasleft();

        console2.log("gas single 1:", used1);
        console2.log("gas single 2:", used2);
        console2.log("gas batch:", usedBatch);

        // Batch should be cheaper than doing both separately (loose bound)
        assertLt(usedBatch, used1 + used2, "batch should be cheaper than two singles");
    }
}
