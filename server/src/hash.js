import { keccak256, toUtf8Bytes, id as utf8Keccak } from 'ethers';
import { hashableReportString } from '../../shared/canonical.js';

/** keccak256 fingerprint of the canonical report (0x-prefixed bytes32). */
export function hashReport(report) {
  return keccak256(toUtf8Bytes(hashableReportString(report)));
}

/** On-chain bytes32 key for a human-readable report ID like "LL-20261128-AB12CD". */
export function reportIdToBytes32(reportId) {
  return utf8Keccak(reportId);
}
