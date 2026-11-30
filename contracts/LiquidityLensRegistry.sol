// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title LiquidityLens Report Registry
/// @notice Stores a cryptographic fingerprint (hash) of each LiquidityLens risk report
///         so anyone can later re-hash a report and check it matches the registered version.
/// @dev    Only minimal data goes on-chain: report ID, hash, timestamp, submitter and short
///         metadata (e.g. "AVAXUSDT|v1|HIGH"). Full financial data and user holdings stay off-chain.
///         A matching hash proves integrity (report unchanged since registration) — it does NOT
///         prove that the underlying market data or AI analysis was correct.
contract LiquidityLensRegistry {
    struct Record {
        bytes32 reportHash;
        uint64 timestamp;
        address submitter;
        string metadata;
    }

    uint256 public constant MAX_METADATA_LENGTH = 128;

    mapping(bytes32 => Record) private records;
    bytes32[] private reportIds;

    event ReportRegistered(
        bytes32 indexed reportId,
        bytes32 indexed reportHash,
        address indexed submitter,
        uint64 timestamp,
        string metadata
    );

    error AlreadyRegistered(bytes32 reportId);
    error NotRegistered(bytes32 reportId);
    error EmptyValue();
    error MetadataTooLong(uint256 length);

    /// @notice Register a report fingerprint. Records are immutable: a report ID can only be registered once.
    function registerReport(bytes32 reportId, bytes32 reportHash, string calldata metadata) external {
        if (reportId == bytes32(0) || reportHash == bytes32(0)) revert EmptyValue();
        if (bytes(metadata).length > MAX_METADATA_LENGTH) revert MetadataTooLong(bytes(metadata).length);
        if (records[reportId].timestamp != 0) revert AlreadyRegistered(reportId);

        uint64 ts = uint64(block.timestamp);
        records[reportId] = Record(reportHash, ts, msg.sender, metadata);
        reportIds.push(reportId);

        emit ReportRegistered(reportId, reportHash, msg.sender, ts, metadata);
    }

    /// @notice Read a registered record.
    function getReport(bytes32 reportId)
        external
        view
        returns (bytes32 reportHash, uint64 timestamp, address submitter, string memory metadata)
    {
        Record storage r = records[reportId];
        if (r.timestamp == 0) revert NotRegistered(reportId);
        return (r.reportHash, r.timestamp, r.submitter, r.metadata);
    }

    /// @notice True if a report ID has been registered.
    function isRegistered(bytes32 reportId) external view returns (bool) {
        return records[reportId].timestamp != 0;
    }

    /// @notice True if the candidate hash equals the registered hash for this report ID.
    function verifyReport(bytes32 reportId, bytes32 candidateHash) external view returns (bool) {
        Record storage r = records[reportId];
        return r.timestamp != 0 && r.reportHash == candidateHash;
    }

    /// @notice Number of registered reports.
    function totalReports() external view returns (uint256) {
        return reportIds.length;
    }

    /// @notice Report ID at a given index (for listing / explorers).
    function reportIdAt(uint256 index) external view returns (bytes32) {
        return reportIds[index];
    }
}
