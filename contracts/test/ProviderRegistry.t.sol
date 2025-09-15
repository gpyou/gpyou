// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ProviderRegistry} from "../src/ProviderRegistry.sol";

contract ProviderRegistryTest is Test {
    ProviderRegistry internal registry;

    bytes32 internal constant PID = keccak256("provider:alpha");
    address internal constant P1 = address(0xA11CE);
    address internal constant P2 = address(0xB0B);
    address internal constant P3 = address(0xC0DE);

    function setUp() public {
        registry = new ProviderRegistry(); // owner is address(this)
    }

    // --- Register ---

    function test_Register_HappyPath() public {
        vm.expectEmit(true, true, false, true);
        emit ProviderRegistry.ProviderRegistered(PID, P1, "ipfs://alpha");
        vm.expectEmit(true, false, false, true);
        emit ProviderRegistry.StatusChanged(PID, ProviderRegistry.Status.None, ProviderRegistry.Status.Active);

        registry.register(PID, P1, "ipfs://alpha");

        (address payout, string memory uri, ProviderRegistry.Status status) = registry.getProvider(PID);
        assertEq(payout, P1);
        assertEq(uri, "ipfs://alpha");
        assertEq(uint8(status), uint8(ProviderRegistry.Status.Active));
    }

    function test_Register_Fails_Duplicate() public {
        registry.register(PID, P1, "ipfs://alpha");
        vm.expectRevert(ProviderRegistry.ProviderExists.selector);
        registry.register(PID, P2, "ipfs://beta");
    }

    function test_Register_Fails_ZeroAddress() public {
        vm.expectRevert(ProviderRegistry.InvalidAddress.selector);
        registry.register(PID, address(0), "uri");
    }

    function test_Register_Fails_Paused() public {
        registry.pause();
        vm.expectRevert();
        registry.register(PID, P1, "uri");
    }

    // --- Self payout update ---

    function test_Self_UpdatePayout_HappyPath() public {
        registry.register(PID, P1, "uri");

        vm.prank(P1);
        vm.expectEmit(true, true, true, true);
        emit ProviderRegistry.PayoutUpdated(PID, P1, P2);
        registry.updatePayoutSelf(PID, P2);

        (address payout,,) = registry.getProvider(PID);
        assertEq(payout, P2);
    }

    function test_Self_UpdatePayout_Fails_NotProvider() public {
        registry.register(PID, P1, "uri");
        vm.prank(P3);
        vm.expectRevert(ProviderRegistry.NotProvider.selector);
        registry.updatePayoutSelf(PID, P2);
    }

    function test_Self_UpdatePayout_Fails_ZeroAddress() public {
        registry.register(PID, P1, "uri");
        vm.prank(P1);
        vm.expectRevert(ProviderRegistry.InvalidAddress.selector);
        registry.updatePayoutSelf(PID, address(0));
    }

    function test_Self_UpdatePayout_Fails_Paused() public {
        registry.register(PID, P1, "uri");
        registry.pause();
        vm.prank(P1);
        vm.expectRevert();
        registry.updatePayoutSelf(PID, P2);
    }

    // --- Self metadata update ---

    function test_Self_UpdateMetadata_HappyPath() public {
        registry.register(PID, P1, "ipfs://alpha");
        vm.prank(P1);
        vm.expectEmit(true, false, false, true);
        emit ProviderRegistry.MetadataUpdated(PID, "ipfs://alpha", "ipfs://beta");
        registry.updateMetadataSelf(PID, "ipfs://beta");
        (, string memory uri,) = registry.getProvider(PID);
        assertEq(uri, "ipfs://beta");
    }

    function test_Self_UpdateMetadata_Fails_NotProvider() public {
        registry.register(PID, P1, "ipfs://alpha");
        vm.prank(P3);
        vm.expectRevert(ProviderRegistry.NotProvider.selector);
        registry.updateMetadataSelf(PID, "ipfs://beta");
    }

    function test_Self_UpdateMetadata_Fails_Paused() public {
        registry.register(PID, P1, "ipfs://alpha");
        registry.pause();
        vm.prank(P1);
        vm.expectRevert();
        registry.updateMetadataSelf(PID, "ipfs://beta");
    }

    // --- Admin update ---

    function test_AdminUpdate_AllFields() public {
        registry.register(PID, P1, "ipfs://alpha");

        vm.expectEmit(true, true, true, true);
        emit ProviderRegistry.PayoutUpdated(PID, P1, P2);
        vm.expectEmit(true, false, false, true);
        emit ProviderRegistry.MetadataUpdated(PID, "ipfs://alpha", "ipfs://gamma");
        vm.expectEmit(true, false, false, true);
        emit ProviderRegistry.StatusChanged(PID, ProviderRegistry.Status.Active, ProviderRegistry.Status.Suspended);

        registry.adminUpdate(PID, P2, "ipfs://gamma", ProviderRegistry.Status.Suspended);

        (address payout, string memory uri, ProviderRegistry.Status status) = registry.getProvider(PID);
        assertEq(payout, P2);
        assertEq(uri, "ipfs://gamma");
        assertEq(uint8(status), uint8(ProviderRegistry.Status.Suspended));
    }

    function test_AdminUpdate_PayoutOnly() public {
        registry.register(PID, P1, "ipfs://alpha");
        vm.expectEmit(true, true, true, true);
        emit ProviderRegistry.PayoutUpdated(PID, P1, P2);
        registry.adminUpdate(PID, P2, "", ProviderRegistry.Status.None);
        (address payout,,) = registry.getProvider(PID);
        assertEq(payout, P2);
    }

    function test_AdminUpdate_MetadataOnly() public {
        registry.register(PID, P1, "ipfs://alpha");
        vm.expectEmit(true, false, false, true);
        emit ProviderRegistry.MetadataUpdated(PID, "ipfs://alpha", "ipfs://beta");
        registry.adminUpdate(PID, address(0), "ipfs://beta", ProviderRegistry.Status.None);
        (, string memory uri,) = registry.getProvider(PID);
        assertEq(uri, "ipfs://beta");
    }

    function test_AdminUpdate_StatusOnly() public {
        registry.register(PID, P1, "ipfs://alpha");
        vm.expectEmit(true, false, false, true);
        emit ProviderRegistry.StatusChanged(PID, ProviderRegistry.Status.Active, ProviderRegistry.Status.Retired);
        registry.adminUpdate(PID, address(0), "", ProviderRegistry.Status.Retired);
        (,, ProviderRegistry.Status status) = registry.getProvider(PID);
        assertEq(uint8(status), uint8(ProviderRegistry.Status.Retired));
    }

    function test_AdminUpdate_Fails_NotFound() public {
        vm.expectRevert(ProviderRegistry.ProviderNotFound.selector);
        registry.adminUpdate(PID, P2, "uri", ProviderRegistry.Status.Active);
    }

    // --- Status transitions ---

    function test_Status_Transitions() public {
        registry.register(PID, P1, "uri");

        vm.expectEmit(true, false, false, true);
        emit ProviderRegistry.StatusChanged(PID, ProviderRegistry.Status.Active, ProviderRegistry.Status.Suspended);
        registry.setStatus(PID, ProviderRegistry.Status.Suspended);

        vm.expectEmit(true, false, false, true);
        emit ProviderRegistry.StatusChanged(PID, ProviderRegistry.Status.Suspended, ProviderRegistry.Status.Active);
        registry.setStatus(PID, ProviderRegistry.Status.Active);

        vm.expectEmit(true, false, false, true);
        emit ProviderRegistry.StatusChanged(PID, ProviderRegistry.Status.Active, ProviderRegistry.Status.Retired);
        registry.setStatus(PID, ProviderRegistry.Status.Retired);

        // cannot register over existing
        vm.expectRevert(ProviderRegistry.ProviderExists.selector);
        registry.register(PID, P2, "new");
    }

    function test_Status_Set_Fails_None() public {
        registry.register(PID, P1, "uri");
        vm.expectRevert(ProviderRegistry.InvalidStatus.selector);
        registry.setStatus(PID, ProviderRegistry.Status.None);
    }

    function test_Status_Set_Fails_NotFound() public {
        vm.expectRevert(ProviderRegistry.ProviderNotFound.selector);
        registry.setStatus(PID, ProviderRegistry.Status.Active);
    }

    // --- Views ---

    function test_View_GetProvider_NotExisting() public view {
        (address payout, string memory uri, ProviderRegistry.Status status) = registry.getProvider(PID);
        assertEq(payout, address(0));
        assertEq(bytes(uri).length, 0);
        assertEq(uint8(status), uint8(ProviderRegistry.Status.None));
    }

    // --- Pause/Unpause & ownership ---

    function test_Pause_Unpause() public {
        registry.register(PID, P1, "uri");
        registry.pause();
        // reads OK
        (address payout,,) = registry.getProvider(PID);
        assertEq(payout, P1);
        // writes revert
        vm.expectRevert();
        registry.updateMetadataSelf(PID, "x");
        vm.expectRevert();
        registry.updatePayoutSelf(PID, P2);
        vm.expectRevert();
        registry.adminUpdate(PID, P2, "y", ProviderRegistry.Status.Active);
        vm.expectRevert();
        registry.setStatus(PID, ProviderRegistry.Status.Active);

        registry.unpause();
        // now can write
        vm.prank(P1);
        registry.updateMetadataSelf(PID, "z");
    }

    function test_Ownership_OnlyOwner_Guards() public {
        address attacker = address(0xDEAD);
        vm.prank(attacker);
        vm.expectRevert();
        registry.register(PID, P1, "uri");

        registry.register(PID, P1, "uri");

        vm.prank(attacker);
        vm.expectRevert();
        registry.adminUpdate(PID, P2, "x", ProviderRegistry.Status.Active);

        vm.prank(attacker);
        vm.expectRevert();
        registry.setStatus(PID, ProviderRegistry.Status.Suspended);

        vm.prank(attacker);
        vm.expectRevert();
        registry.pause();

        vm.prank(attacker);
        vm.expectRevert();
        registry.unpause();
    }
}
