import { createPublicClient, decodeEventLog, http, parseAbiItem } from 'viem';
import { polygon, polygonAmoy } from 'viem/chains';

const DEPOSITED = parseAbiItem('event Deposited(address indexed user, uint256 amount)');

const chain = process.env.VAULT_CHAIN === 'polygon' ? polygon : polygonAmoy;
const rpc = process.env.POLYGON_AMOY_RPC ?? process.env.POLYGON_RPC ?? 'https://rpc-amoy.polygon.technology';

const publicClient = createPublicClient({ chain, transport: http(rpc) });

export function isOnChainVaultEnabled(): boolean {
  return Boolean(process.env.VAULT_CONTRACT_ADDRESS);
}

export async function verifyVaultDeposit(
  txHash: `0x${string}`,
  vaultAddress: `0x${string}`,
  expectedUser: `0x${string}`,
): Promise<{ amount: number }> {
  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash, confirmations: 1 });
  if (receipt.status !== 'success') throw new Error('Transaction failed');

  let deposited: bigint | null = null;
  let depositor: `0x${string}` | null = null;

  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== vaultAddress.toLowerCase()) continue;
    try {
      const decoded = decodeEventLog({ abi: [DEPOSITED], data: log.data, topics: log.topics });
      if (decoded.eventName !== 'Deposited') continue;
      depositor = decoded.args.user as `0x${string}`;
      deposited = decoded.args.amount as bigint;
      break;
    } catch {
      /* not our event */
    }
  }

  if (depositor === null || deposited === null) throw new Error('No Deposited event found in transaction');
  if (depositor.toLowerCase() !== expectedUser.toLowerCase()) throw new Error('Deposit wallet mismatch');

  return { amount: Number(deposited) / 1e6 };
}
