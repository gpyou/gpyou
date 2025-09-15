// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

// GPYou Network — Provider Registry
// Maps an off-chain providerId (bytes32) to an on-chain payout address and metadata URI.
// - Admin (owner) can register and override fields; emits granular events for indexers.
// - Provider self-service: the current payoutAddress can update payout and metadata.
// - Pausable: mutations are disabled when paused; reads remain available.
// - Design: No on-chain enumeration; events are the canonical index for off-chain services.
// - Future: consider EIP-712 signed ops and AccessControl for multiple admins.

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

contract ProviderRegistry is Ownable, Pausable {
    constructor() Ownable(msg.sender) {}
    // Status lifecycle: None is reserved for "not registered" sentinel
    enum Status {
        None,
        Active,
        Suspended,
        Retired
    }

    struct Provider {
        address payoutAddress;
        string metadataUri;
        Status status;
    }

    // providerId => Provider struct
    mapping(bytes32 => Provider) private providers;

    // Custom errors for gas efficiency and clear testing
    error ProviderExists();
    error ProviderNotFound();
    error NotProvider();
    error InvalidAddress();
    error InvalidStatus();

    // Events (indexed where useful for off-chain indexing)
    event ProviderRegistered(bytes32 indexed providerId, address indexed payoutAddress, string metadataUri);
    event PayoutUpdated(bytes32 indexed providerId, address indexed oldPayout, address indexed newPayout);
    event MetadataUpdated(bytes32 indexed providerId, string oldUri, string newUri);
    event StatusChanged(bytes32 indexed providerId, Status oldStatus, Status newStatus);

    // --- Admin: register and manage providers ---

    /// Register a new provider. Fails if providerId already used. Sets status to Active.
    function register(bytes32 providerId, address payoutAddress, string calldata metadataUri)
        external
        onlyOwner
        whenNotPaused
    {
        if (payoutAddress == address(0)) revert InvalidAddress();
        Provider storage p = providers[providerId];
        if (p.status != Status.None) revert ProviderExists();

        p.payoutAddress = payoutAddress;
        p.metadataUri = metadataUri;
        p.status = Status.Active;

        emit ProviderRegistered(providerId, payoutAddress, metadataUri);
        emit StatusChanged(providerId, Status.None, Status.Active);
    }

    /// Admin update. Zero/empty parameters mean "leave as-is".
    /// Emits granular events only for changed fields.
    function adminUpdate(bytes32 providerId, address newPayout, string calldata newUri, Status newStatus)
        external
        onlyOwner
        whenNotPaused
    {
        Provider storage p = providers[providerId];
        if (p.status == Status.None) revert ProviderNotFound();

        // payout update
        if (newPayout != address(0)) {
            if (newPayout != p.payoutAddress) {
                address old = p.payoutAddress;
                p.payoutAddress = newPayout;
                emit PayoutUpdated(providerId, old, newPayout);
            }
        }

        // metadata update
        if (bytes(newUri).length != 0) {
            if (keccak256(bytes(newUri)) != keccak256(bytes(p.metadataUri))) {
                string memory oldUri = p.metadataUri;
                p.metadataUri = newUri;
                emit MetadataUpdated(providerId, oldUri, newUri);
            }
        }

        // status update (Status.None means "leave as-is")
        if (newStatus != Status.None) {
            if (newStatus != p.status) {
                Status oldStatus = p.status;
                p.status = newStatus;
                emit StatusChanged(providerId, oldStatus, newStatus);
            }
        }
    }

    /// Update status only. Disallows setting Status.None to preserve sentinel semantics.
    function setStatus(bytes32 providerId, Status newStatus) external onlyOwner whenNotPaused {
        if (newStatus == Status.None) revert InvalidStatus();
        Provider storage p = providers[providerId];
        if (p.status == Status.None) revert ProviderNotFound();
        if (newStatus == p.status) {
            return; // no-op
        }
        Status old = p.status;
        p.status = newStatus;
        emit StatusChanged(providerId, old, newStatus);
    }

    // --- Provider self-service updates (gated by current payoutAddress) ---

    /// Self-service payout address update. Must be called by current payoutAddress.
    /// Prevents accidental loss of control; admin override exists for recovery.
    function updatePayoutSelf(bytes32 providerId, address newPayout) external whenNotPaused {
        if (newPayout == address(0)) revert InvalidAddress();
        Provider storage p = providers[providerId];
        if (p.status == Status.None || msg.sender != p.payoutAddress) revert NotProvider();
        if (newPayout == p.payoutAddress) {
            return; // no-op
        }
        address old = p.payoutAddress;
        p.payoutAddress = newPayout;
        emit PayoutUpdated(providerId, old, newPayout);
    }

    /// Self-service metadata URI update. Must be called by current payoutAddress.
    function updateMetadataSelf(bytes32 providerId, string calldata newUri) external whenNotPaused {
        Provider storage p = providers[providerId];
        if (p.status == Status.None || msg.sender != p.payoutAddress) revert NotProvider();

        if (keccak256(bytes(newUri)) == keccak256(bytes(p.metadataUri))) {
            return; // no-op
        }
        string memory oldUri = p.metadataUri;
        p.metadataUri = newUri;
        emit MetadataUpdated(providerId, oldUri, newUri);
    }

    // --- Views ---

    function getProvider(bytes32 providerId)
        external
        view
        returns (address payout, string memory uri, Status status)
    {
        Provider storage p = providers[providerId];
        return (p.payoutAddress, p.metadataUri, p.status);
    }

    // --- Pause control (owner only) ---

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }
}
