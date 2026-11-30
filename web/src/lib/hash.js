import { keccak256, toUtf8Bytes, id } from 'ethers';
import { hashableReportString } from '../../../shared/canonical.js';

export const hashReport = (report) => keccak256(toUtf8Bytes(hashableReportString(report)));
export const reportIdToBytes32 = (reportId) => id(reportId);
