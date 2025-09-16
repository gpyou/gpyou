// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

// GPYou Network — MerklePayouts
// Weekly epoch-based Merkle distribution of GPY (or any ERC20) to providers.
//
// Design notes (see docs/onchain/merkle-payouts.md for full details):
// - Token-agnostic but immutable token address set at deploy.
// - Off-chain aggregator computes Merkle root for each weekly epoch.
// - Leaves are keccak256(abi.encodePacked(account, amount)).
// - The aggregator resolves providerId -> payout address at epoch close; the on-chain leaf uses
//   that payout address, making eligibility immutable per epoch (snapshot principle).
// - Treasury funds this contract prior to enabling claims for an epoch.

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

contract MerklePayouts is AccessControl, Ownable2Step, ReentrancyGuard, Pausable {
    using SafeERC20 for IERC20;

    // --- Roles ---
    bytes32 public constant ROOT_SUBMITTER_ROLE = keccak256("ROOT_SUBMITTER_ROLE");

    // --- Immutable token ---
    IERC20 public immutable TOKEN;

    // --- Epoch state ---
    struct Epoch {
        bytes32 merkleRoot; // non-zero once submitted
        string manifestUri; // off-chain JSON with proofs/index
        uint64 submittedAt; // block timestamp
    }

    // epochId => Epoch
    mapping(uint64 => Epoch) public epochs;
    // epochId => account => claimed?
    mapping(uint64 => mapping(address => bool)) public claimed;

    // --- Events ---
    event RootSubmitted(uint64 indexed epochId, bytes32 indexed merkleRoot, string manifestUri);
    event Claimed(uint64 indexed epochId, address indexed account, uint256 amount, address to);
    event EmergencyWithdrawal(address indexed to, uint256 amount);
    // Pausable emits OpenZeppelin's Paused/Unpaused events

    // --- Custom errors ---
    error RootAlreadySet();
    error MerkleRootIsZero();
    error RootNotSet();
    error AlreadyClaimed();
    error InvalidProof();
    error ZeroAddress();
    error NotPaused();
    error LengthMismatch();

    constructor(address _token, address admin) Ownable(admin) {
        if (_token == address(0) || admin == address(0)) revert ZeroAddress();
        TOKEN = IERC20(_token);
        // Owner is the admin; AccessControl default admin = admin
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function _transferOwnership(address newOwner) internal override(Ownable2Step) {
        address previousOwner = owner();
        if (newOwner == address(0)) revert ZeroAddress();

        _grantRole(DEFAULT_ADMIN_ROLE, newOwner);
        super._transferOwnership(newOwner);

        if (previousOwner != newOwner) {
            _revokeRole(DEFAULT_ADMIN_ROLE, previousOwner);
        }
    }

    // --- Admin / Ops ---

    function grantRootSubmitter(address subm) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (subm == address(0)) revert ZeroAddress();
        _grantRole(ROOT_SUBMITTER_ROLE, subm);
    }

    function revokeRootSubmitter(address subm) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (subm == address(0)) revert ZeroAddress();
        _revokeRole(ROOT_SUBMITTER_ROLE, subm);
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    // Only callable when paused, by admin, to recover over-funded tokens.
    function emergencyWithdraw(address to, uint256 amount) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (!paused()) revert NotPaused();
        if (to == address(0)) revert ZeroAddress();
        TOKEN.safeTransfer(to, amount);
        emit EmergencyWithdrawal(to, amount);
    }

    // --- Root submission ---

    function submitRoot(uint64 epochId, bytes32 merkleRoot, string calldata manifestUri)
        external
        onlyRole(ROOT_SUBMITTER_ROLE)
        whenNotPaused
    {
        if (merkleRoot == bytes32(0)) revert MerkleRootIsZero();
        Epoch storage e = epochs[epochId];
        if (e.merkleRoot != bytes32(0)) revert RootAlreadySet();
        e.merkleRoot = merkleRoot;
        e.manifestUri = manifestUri;
        e.submittedAt = uint64(block.timestamp);
        emit RootSubmitted(epochId, merkleRoot, manifestUri);
    }

    // --- Claiming ---

    function claim(uint64 epochId, uint256 amount, bytes32[] calldata proof)
        external
        nonReentrant
        whenNotPaused
    {
        _claimTo(epochId, _msgSender(), amount, proof, _msgSender());
    }

    function claimTo(uint64 epochId, address to, uint256 amount, bytes32[] calldata proof)
        external
        nonReentrant
        whenNotPaused
    {
        if (to == address(0)) revert ZeroAddress();
        _claimTo(epochId, _msgSender(), amount, proof, to);
    }

    function batchClaim(
        uint64[] calldata epochIds,
        uint256[] calldata amounts,
        bytes32[][] calldata proofs
    ) external nonReentrant whenNotPaused {
        uint256 n = epochIds.length;
        if (amounts.length != n || proofs.length != n) revert LengthMismatch();
        address account = _msgSender();
        for (uint256 i; i < n; ) {
            _claimTo(epochIds[i], account, amounts[i], proofs[i], account);
            unchecked {
                ++i;
            }
        }
    }

    // --- Internal helpers ---

    function _claimTo(
        uint64 epochId,
        address account,
        uint256 amount,
        bytes32[] calldata proof,
        address to
    ) internal {
        Epoch storage e = epochs[epochId];
        bytes32 root = e.merkleRoot;
        if (root == bytes32(0)) revert RootNotSet();
        if (claimed[epochId][account]) revert AlreadyClaimed();

        // Efficient packed hash of (address, uint256)
        bytes32 leaf = _leafHash(account, amount);
        bool ok = MerkleProof.verifyCalldata(proof, root, leaf);
        if (!ok) revert InvalidProof();

        claimed[epochId][account] = true;
        TOKEN.safeTransfer(to, amount);
        emit Claimed(epochId, account, amount, to);
    }

    // Compute keccak256(abi.encodePacked(account, amount)) efficiently via assembly.
    function _leafHash(address account, uint256 amount) internal pure returns (bytes32 h) {
        assembly {
            let ptr := mload(0x40)
            // Store address right-aligned (lower 20 bytes). This yields 12 leading zero bytes.
            mstore(ptr, account)
            // Store amount in the next 32 bytes
            mstore(add(ptr, 0x20), amount)
            // Hash the 20 bytes of address + 32 bytes of amount = 52 bytes starting after the 12 zero pad
            h := keccak256(add(ptr, 12), 52)
        }
    }
}
