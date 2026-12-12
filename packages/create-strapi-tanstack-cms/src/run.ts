/**
 * Running tools: the package manager (the template needs pnpm 12), git,
 * bash for the workflow example's removal script, Docker for `make up`.
 */
import { spawn, spawnSync } from 'node:child_process';

/** The package manager that ran this CLI, from npm_config_user_agent (`pnpm/12.28.0 npm/? node/v22...`). */
export function invokedBy(userAgent = process.env.npm_config_user_agent ?? ''): { name: string; version?: string } | undefined {
  const match = /^([\w-]+)\/(\S+)/.exec(userAgent);
  return match ? { name: match[1]!, version: match[2] } : undefined;
}

export const REQUIRED_PNPM_MAJOR = 12;

/** The major of the pnpm on the PATH, or undefined when there is none. */
export function pnpmMajor(cwd?: string): number | undefined {
  const result = spawnSync('pnpm', ['--version'], { cwd, encoding: 'utf8', shell: process.platform === 'win32' });
  if (result.status !== 0) return undefined;
  const major = Number.parseInt(result.stdout.trim(), 10);
  return Number.isNaN(major) ? undefined : major;
}

export const hasCommand = (command: string, args = ['--version']) =>
  spawnSync(command, args, { stdio: 'ignore', shell: process.platform === 'win32' }).status === 0;

/**
 * How to run pnpm in the project: `pnpm` when the one on the PATH is 12 or
 * later, else `corepack pnpm` (Node's corepack reads the exact version from
 * package.json's packageManager and fetches it), else nothing.
 */
export function pnpmCommand(cwd: string): string[] | undefined {
  const major = pnpmMajor(cwd);
  if (major !== undefined && major >= REQUIRED_PNPM_MAJOR) return ['pnpm'];
  if (hasCommand('corepack')) return ['corepack', 'pnpm'];
  return undefined;
}

export interface RunOptions {
  cwd: string;
  env?: NodeJS.ProcessEnv;
  /** Show the command's output (installs); else it is kept and shown only on failure. */
  inherit?: boolean;
}

/** Runs a command; rejects with its output when it fails. */
export function run(command: string, args: string[], { cwd, env, inherit = false }: RunOptions): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
    });
    let output = '';
    child.stdout?.on('data', (chunk) => (output += chunk));
    child.stderr?.on('data', (chunk) => (output += chunk));
    child.on('error', (error) => reject(new Error(`${command}: ${error.message}`)));
    child.on('close', (code) => {
      if (code === 0) resolve(output);
      else reject(new Error(`\`${[command, ...args].join(' ')}\` failed (exit ${code})${output ? `:\n${output.trim().split('\n').slice(-30).join('\n')}` : ''}`));
    });
  });
}

/** A git config value (the user's name and email for the first commit), or undefined. */
export function gitConfig(key: string, cwd: string): string | undefined {
  const result = spawnSync('git', ['config', '--get', key], { cwd, encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() || undefined : undefined;
}

/** Docker with a running daemon, and make. */
export const dockerReady = () => hasCommand('docker', ['info']) && hasCommand('make');
