// Loaded first by index.js so every module sees server/.env, regardless of the working directory.
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

/** Where reports and market-data cache are written. Vercel only allows writing to /tmp. */
export const DATA_ROOT = process.env.VERCEL
  ? path.join(os.tmpdir(), 'liquiditylens')
  : path.resolve(__dirname, '../data');
