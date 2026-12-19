import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { detectPackageManager } from '../src/utils/package-manager.js';
import { captureCommand, COMMAND_NOT_FOUND } from '../src/utils/process.js';

describe('detectPackageManager', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'elb-'));
    // Marks the end of the repository, so the search never leaves this folder.
    await mkdir(path.join(root, '.git'));
  });
  afterEach(() => rm(root, { recursive: true }));

  it.each([
    ['pnpm-lock.yaml', 'pnpm'],
    ['package-lock.json', 'npm'],
    ['yarn.lock', 'yarn'],
    ['bun.lockb', 'bun'],
    ['bun.lock', 'bun'],
  ])('%s -> %s', async (file, manager) => {
    await writeFile(path.join(root, file), '');
    expect(await detectPackageManager(root)).toBe(manager);
  });

  it('finds the lockfile in the root of a monorepo', async () => {
    const app = path.join(root, 'apps', 'mobile');
    await mkdir(app, { recursive: true });
    await writeFile(path.join(root, 'yarn.lock'), '');
    expect(await detectPackageManager(app)).toBe('yarn');
  });

  it('does not assume one without a lockfile', async () => {
    expect(await detectPackageManager(root)).toBeUndefined();
  });
});

describe('captureCommand', () => {
  it('returns the output and the exit code', async () => {
    const script = 'console.log(process.env.X); console.error("bad"); process.exitCode = 3';
    expect(
      await captureCommand({ file: process.execPath, args: ['-e', script], env: { X: 'ñ' } }),
    ).toEqual({ exitCode: 3, stdout: 'ñ\n', stderr: 'bad\n' });
  });

  it('reports a missing program with the exit code of a shell', async () => {
    const { exitCode } = await captureCommand({ file: 'elb-does-not-exist', args: [] });
    expect(exitCode).toBe(COMMAND_NOT_FOUND);
  });
});
