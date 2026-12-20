import { readdir } from 'node:fs/promises';
import path from 'node:path';

export type PackageManager = 'pnpm' | 'npm' | 'yarn' | 'bun';

/**
 * Lockfile that identifies each package manager. Bun has two: the binary
 * bun.lockb and the text-based bun.lock that newer versions create by default.
 */
const LOCKFILES: readonly (readonly [file: string, manager: PackageManager])[] = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['package-lock.json', 'npm'],
  ['yarn.lock', 'yarn'],
  ['bun.lockb', 'bun'],
  ['bun.lock', 'bun'],
];

const EXEC_COMMANDS: Record<PackageManager, string> = {
  pnpm: 'pnpm exec',
  npm: 'npx',
  yarn: 'yarn',
  bun: 'bunx',
};

/** How to run a program installed in the project, to show it to the user. */
export function createExecCommand(manager: PackageManager | undefined, command: string): string {
  // npx comes with Node, and also runs what another package manager has installed.
  return `${manager ? EXEC_COMMANDS[manager] : 'npx'} ${command}`;
}

/**
 * Finds out which package manager the user's project uses.
 *
 * In a monorepo the lockfile is in the repository root and not next to the app,
 * so it also looks in the parent folders, up to the one that contains `.git`.
 *
 * Returns undefined when there is no lockfile, so that the caller has to decide
 * what to do instead of silently assuming npm.
 */
export async function detectPackageManager(
  projectRoot: string,
): Promise<PackageManager | undefined> {
  const files = new Set(await readdir(projectRoot));
  const match = LOCKFILES.find(([file]) => files.has(file));
  if (match) return match[1];

  const parent = path.dirname(projectRoot);
  // dirname of a filesystem root is the root itself.
  if (files.has('.git') || parent === projectRoot) return undefined;
  return detectPackageManager(parent);
}
