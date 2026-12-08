import { execFileSync, spawnSync } from 'node:child_process';

const checkOnly = process.argv.includes('--check-only');
const skipDomain = process.argv.includes('--skip-domain');
const VERCEL_CLI = 'vercel@68.9.0';

function run(command, args, options = {}) {
  return execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options });
}

function runVercel(args, options = {}) {
  return run('npm', ['exec', '--yes', '--package', VERCEL_CLI, '--', 'vercel', ...args], options);
}

function refuse(message) {
  console.error(`Production deploy blocked: ${message}`);
  process.exit(1);
}

const status = run('git', ['status', '--porcelain', '--untracked-files=all']).trim();
if (status) {
  const changedPaths = status.split('\n').length;
  refuse(`working tree contains ${changedPaths} changed or untracked paths. Preserve the work, integrate the intended release, and commit it before deploying.`);
}

const branch = run('git', ['branch', '--show-current']).trim();
if (!branch) refuse('release must run from a named Git branch, not detached HEAD.');

try {
  run('git', ['fetch', 'origin', 'master']);
} catch {
  refuse('could not refresh origin/master. Check network access and GitHub authentication.');
}

const head = run('git', ['rev-parse', 'HEAD']).trim();
if (!/^[a-f0-9]{40}$/i.test(head)) refuse('could not resolve the current Git commit.');
const remoteMaster = run('git', ['rev-parse', 'refs/remotes/origin/master']).trim();
let upstream;
try {
  upstream = run('git', ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}']).trim();
  run('git', ['fetch', 'origin', upstream.replace(/^origin\//, '')]);
} catch {
  refuse(`release branch ${branch} has no refreshed origin upstream. Push it before deploying.`);
}
const remoteBranch = run('git', ['rev-parse', upstream]).trim();
if (head !== remoteBranch) refuse(`local release HEAD (${head.slice(0, 12)}) is not the latest pushed ${upstream} (${remoteBranch.slice(0, 12)}). Push the release commit before deploying.`);
try {
  run('git', ['merge-base', '--is-ancestor', remoteMaster, head]);
} catch {
  refuse(`release ${branch} does not contain the latest origin/master (${remoteMaster.slice(0, 12)}). Merge current master into the release first.`);
}

let latestProduction;
try {
  const output = runVercel(['ls', 'perpsx', '--environment', 'production', '--limit', '1', '--json']);
  const jsonStart = output.indexOf('{');
  if (jsonStart < 0) throw new Error('Vercel returned no JSON payload.');
  const response = JSON.parse(output.slice(jsonStart));
  latestProduction = response.deployments?.find((deployment) => deployment.target === 'production' && deployment.state === 'READY');
} catch {
  refuse('could not read the latest READY Production deployment from Vercel. Check the Vercel CLI login and project link.');
}

if (!latestProduction) refuse('Vercel did not return a READY Production deployment.');
const deployedSha = latestProduction.meta?.gitCommitSha ?? latestProduction.meta?.githubCommitSha;
if (!deployedSha || !/^[a-f0-9]{40}$/i.test(deployedSha)) {
  refuse('latest Production deployment has no verifiable Git commit. Deploy from a linked, clean Git checkout.');
}
try {
  run('git', ['merge-base', '--is-ancestor', deployedSha, head]);
} catch {
  refuse(`current HEAD (${head.slice(0, 12)}) does not contain the latest Production source (${deployedSha.slice(0, 12)}). Integrate the Production history first.`);
}

console.log(`Production source check passed: clean, pushed ${upstream} ${head.slice(0, 12)} contains current master ${remoteMaster.slice(0, 12)} and READY Production ${deployedSha.slice(0, 12)}.`);
if (checkOnly) process.exit(0);

// A clean release worktree may not have .vercel/project.json. Pin the existing
// project so Vercel cannot create an unintended project during deployment.
const deploy = spawnSync('npm', [
  'exec', '--yes', '--package', VERCEL_CLI, '--', 'vercel',
  'deploy', '--project', 'perpsx', '--prod', '--yes', ...(skipDomain ? ['--skip-domain'] : []),
], { stdio: 'inherit' });
if (deploy.error) refuse(`could not start Vercel deploy: ${deploy.error.message}`);
process.exit(deploy.status ?? 1);
