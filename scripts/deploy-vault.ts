#!/usr/bin/env node
/**
 * Deploy MockPUSD + CollateralVault to Polygon Amoy via Foundry.
 *
 * Usage:
 *   cd contracts && forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts
 *   PRIVATE_KEY=0x... npm run deploy:vault
 */
import { execSync } from 'child_process';
import { writeFileSync } from 'fs';
import { join } from 'path';

const RPC = process.env.POLYGON_AMOY_RPC ?? 'https://rpc-amoy.polygon.technology';
const pk = process.env.PRIVATE_KEY;

if (!pk) {
  console.error('Set PRIVATE_KEY to deploy');
  process.exit(1);
}

const contractsDir = join(process.cwd(), 'contracts');

function run(cmd: string) {
  console.log(`> ${cmd}`);
  execSync(cmd, { cwd: contractsDir, stdio: 'inherit', env: process.env });
}

try {
  run('forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts 2>/dev/null || true');

  const tokenOut = execSync(
    `forge create src/MockPUSD.sol:MockPUSD --rpc-url ${RPC} --private-key ${pk} --json`,
    { cwd: contractsDir, encoding: 'utf-8' },
  );
  const tokenAddr = JSON.parse(tokenOut.trim()).deployedTo as string;
  console.log('MockPUSD:', tokenAddr);

  const vaultOut = execSync(
    `forge create src/CollateralVault.sol:CollateralVault --constructor-args ${tokenAddr} --rpc-url ${RPC} --private-key ${pk} --json`,
    { cwd: contractsDir, encoding: 'utf-8' },
  );
  const vaultAddr = JSON.parse(vaultOut.trim()).deployedTo as string;
  console.log('CollateralVault:', vaultAddr);

  const envBlock = `
# On-chain vault (Polygon Amoy)
NEXT_PUBLIC_PUSD_ADDRESS=${tokenAddr}
NEXT_PUBLIC_VAULT_ADDRESS=${vaultAddr}
VAULT_CONTRACT_ADDRESS=${vaultAddr}
POLYGON_AMOY_RPC=${RPC}
ALLOW_OFFCHAIN_DEPOSIT=false
`;

  console.log('\nAdd to apps/web/.env.local and apps/api/.env:');
  console.log(envBlock);

  writeFileSync(join(process.cwd(), 'deployed-vault.env'), envBlock.trim() + '\n');
  console.log('\nSaved → deployed-vault.env');
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
