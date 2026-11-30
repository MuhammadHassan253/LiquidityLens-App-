import { BrowserProvider, Contract, JsonRpcProvider } from 'ethers';
import abi from '../../../shared/registryAbi.json';
import { hashReport, reportIdToBytes32 } from './hash.js';

const env = import.meta.env;
export const CHAIN = {
  id: Number(env.VITE_CHAIN_ID || 43113),
  rpc: env.VITE_RPC_URL || 'https://api.avax-test.network/ext/bc/C/rpc',
  explorer: (env.VITE_EXPLORER_URL || 'https://testnet.snowtrace.io').replace(/\/$/, ''),
  registry: env.VITE_REGISTRY_ADDRESS || '',
};
CHAIN.name = CHAIN.id === 43114 ? 'Avalanche C-Chain' : 'Avalanche Fuji C-Chain (testnet)';
CHAIN.hexId = '0x' + CHAIN.id.toString(16);

export const txUrl = (tx) => `${CHAIN.explorer}/tx/${tx}`;
export const addressUrl = (a) => `${CHAIN.explorer}/address/${a}`;

function requireRegistry() {
  if (!/^0x[0-9a-fA-F]{40}$/.test(CHAIN.registry)) {
    throw new Error('No registry contract configured. Deploy LiquidityLensRegistry.sol in Remix and set VITE_REGISTRY_ADDRESS in web/.env, then restart the frontend.');
  }
}

const readProvider = () => new JsonRpcProvider(CHAIN.rpc, CHAIN.id, { staticNetwork: true });
const readContract = () => new Contract(CHAIN.registry, abi, readProvider());

// ---------- Core wallet ----------
// Core announces itself via EIP-6963 (rdns "app.core.extension") and also injects window.avalanche.
// We always prefer Core, even if another wallet extension is installed too.
const announced = [];
if (typeof window !== 'undefined') {
  window.addEventListener('eip6963:announceProvider', (e) => announced.push(e.detail));
  window.dispatchEvent(new Event('eip6963:requestProvider'));
}

export function getWallet() {
  if (typeof window === 'undefined') return null;
  const core6963 = announced.find((d) => d?.info?.rdns === 'app.core.extension' || /core/i.test(d?.info?.name || ''));
  if (core6963) return { provider: core6963.provider, name: 'Core' };
  if (window.avalanche?.request) return { provider: window.avalanche, name: 'Core' };
  if (window.ethereum?.isAvalanche) return { provider: window.ethereum, name: 'Core' };
  if (window.ethereum?.request) return { provider: window.ethereum, name: 'Browser wallet' };
  return null;
}

export function hasWallet() {
  return Boolean(getWallet());
}

/** Connect Core wallet and make sure it is on the configured Avalanche network. */
export async function connectWallet() {
  const wallet = getWallet();
  if (!wallet) throw new Error('Core wallet not found. Install the Core browser extension (core.app), unlock it, then reload this page.');
  const eth = wallet.provider;
  const [account] = await eth.request({ method: 'eth_requestAccounts' });
  const current = await eth.request({ method: 'eth_chainId' });
  if (parseInt(current, 16) !== CHAIN.id) {
    try {
      await eth.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: CHAIN.hexId }] });
    } catch (err) {
      if (err.code === 4902 || err?.data?.originalError?.code === 4902) {
        await eth.request({
          method: 'wallet_addEthereumChain',
          params: [{
            chainId: CHAIN.hexId,
            chainName: CHAIN.name,
            nativeCurrency: { name: 'Avalanche', symbol: 'AVAX', decimals: 18 },
            rpcUrls: [CHAIN.rpc],
            blockExplorerUrls: [CHAIN.explorer],
          }],
        });
      } else {
        throw new Error(
          CHAIN.id === 43113
            ? 'Switch Core to the Fuji testnet: in Core open Settings → Advanced → turn on Testnet Mode, then try again.'
            : `Please switch ${wallet.name} to ${CHAIN.name}.`,
        );
      }
    }
  }
  return { account, wallet };
}

function friendly(err) {
  if (err?.code === 'ACTION_REJECTED' || err?.code === 4001) return 'You rejected the request in Core wallet.';
  const name = err?.revert?.name;
  if (name === 'AlreadyRegistered') return 'This report ID is already registered on-chain.';
  if (name === 'MetadataTooLong') return 'Metadata is longer than 128 bytes.';
  if (/insufficient funds/i.test(err?.message || '')) return 'Not enough AVAX for gas. Get free test AVAX from the Fuji faucet (build.avax.network → Faucet).';
  return err?.shortMessage || err?.message || String(err);
}

/** Step 7: register fingerprint. Returns receipt info. */
export async function registerOnChain({ reportId, reportHash, metadata }) {
  requireRegistry();
  try {
    const { wallet } = await connectWallet();
    const provider = new BrowserProvider(wallet.provider);
    const signer = await provider.getSigner();
    const c = new Contract(CHAIN.registry, abi, signer);
    const idBytes = reportIdToBytes32(reportId);
    if (await c.isRegistered(idBytes)) throw new Error('This report ID is already registered on-chain.');
    const tx = await c.registerReport(idBytes, reportHash, metadata);
    const receipt = await tx.wait();
    return {
      txHash: receipt.hash,
      blockNumber: receipt.blockNumber,
      submitter: await signer.getAddress(),
      chainId: CHAIN.id,
      contractAddress: CHAIN.registry,
      reportHash,
    };
  } catch (err) {
    throw new Error(friendly(err));
  }
}

/** Re-hash a report locally and compare with the on-chain record. No wallet needed. */
export async function verifyReport(report) {
  requireRegistry();
  const localHash = hashReport(report);
  const idBytes = reportIdToBytes32(report.id);
  const c = readContract();
  const registered = await c.isRegistered(idBytes);
  if (!registered) return { status: 'NOT_REGISTERED', localHash, idBytes };
  const [onChainHash, timestamp, submitter, metadata] = await c.getReport(idBytes);
  return {
    status: onChainHash.toLowerCase() === localHash.toLowerCase() ? 'MATCH' : 'MISMATCH',
    localHash,
    onChainHash,
    idBytes,
    timestamp: Number(timestamp),
    submitter,
    metadata,
  };
}

export async function registryStats() {
  requireRegistry();
  return { total: Number(await readContract().totalReports()) };
}
