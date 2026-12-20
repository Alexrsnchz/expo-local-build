import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { runChecks } from '../src/checks/index.js';
import type { CheckContext, CheckResult } from '../src/checks/types.js';
import type { CommandOutput } from '../src/utils/process.js';

type Responses = Record<string, Partial<CommandOutput>>;

const KEYSTORE_ENV = {
  ANDROID_KEYSTORE_PATH: 'upload.jks',
  ANDROID_KEYSTORE_PASSWORD: 'secret',
  ANDROID_KEY_ALIAS: 'upload',
};
/** Output of each program on a Windows machine with everything installed. */
const HEALTHY: Responses = {
  javac: { stdout: 'javac 17.0.12\n' },
  adb: {},
  keytool: {},
  git: {},
};
const NOT_FOUND = { exitCode: 127 };
const PRODUCTION = { profile: 'production', platform: 'android' } as const;

interface Machine extends Partial<CheckContext> {
  programs?: Responses;
}

/** Runs the checks on a simulated machine: the healthy one plus some changes. */
async function check({ programs, ...overrides }: Machine = {}) {
  const responses = { ...HEALTHY, ...programs };
  const reports = await runChecks({
    projectRoot: 'C:\\dev\\app',
    selection: { profile: 'preview', platform: 'android', target: 'device' },
    maxProjectPathLength: 80,
    hostOs: 'win32',
    nodeVersion: '24.1.0',
    env: { ANDROID_HOME: 'sdk' },
    signingEnv: KEYSTORE_ENV,
    packageManager: 'pnpm',
    expoCli: 'cli',
    hasDevClient: true,
    run: ({ file }) => {
      const response = responses[path.basename(file, '.exe')] ?? NOT_FOUND;
      return Promise.resolve({ exitCode: 0, stdout: '', stderr: '', ...response });
    },
    exists: () => Promise.resolve(true),
    ...overrides,
  });
  return Object.fromEntries(reports.map(({ name, result }) => [name, result])) as Record<
    string,
    CheckResult
  >;
}

const WINDOWS_CHECKS = ['Project path length', 'pnpm layout'];

describe('runChecks', () => {
  it('passes on a healthy Windows machine', async () => {
    const results = await check();
    expect(Object.keys(results)).toEqual([
      ...['Node.js', 'Project dependencies', 'Java (JDK)'],
      ...['Android SDK', 'Android SDK licenses', 'adb'],
      ...WINDOWS_CHECKS,
    ]);
    expect(Object.values(results).every(({ status }) => status === 'ok')).toBe(true);
  });

  it('checks the keystore instead of adb for production', async () => {
    const results = await check({ selection: PRODUCTION, hostOs: 'linux' });
    expect(Object.keys(results)).toEqual([
      ...['Node.js', 'Project dependencies', 'Java (JDK)'],
      ...['Android SDK', 'Android SDK licenses', 'Keystore', 'Keystore file ignored by Git'],
    ]);
    expect(results.Keystore?.status).toBe('ok');
  });

  it('rejects iOS outside macOS', async () => {
    const results = await check({
      selection: { profile: 'preview', platform: 'ios', target: 'emulator' },
    });
    expect(results.macOS?.status).toBe('error');
    expect(results).not.toHaveProperty('Android SDK');
    // They cannot be installed here, so asking for them would only confuse.
    expect(results).not.toHaveProperty('Xcode');
  });

  it('checks the tools of Apple on a Mac', async () => {
    const mac = {
      selection: { profile: 'preview', platform: 'ios', target: 'emulator' },
      hostOs: 'darwin',
      programs: { xcodebuild: {}, pod: {} },
    } as const;
    const results = await check(mac);
    expect(Object.keys(results)).toEqual([
      ...['macOS', 'Node.js', 'Project dependencies', 'Xcode', 'CocoaPods'],
    ]);
    expect(Object.values(results).every(({ status }) => status === 'ok')).toBe(true);

    const bare = await check({ ...mac, programs: {} });
    expect(bare.Xcode?.status).toBe('error');
    expect(bare.CocoaPods?.status).toBe('error');
  });

  const missing = () => Promise.resolve(false);
  it.each<[string, string, Machine, string]>([
    ['old Node.js', 'Node.js', { nodeVersion: '18.20.0' }, 'too old'],
    ['no dependencies', 'Project dependencies', { expoCli: undefined }, 'not installed'],
    ['no JDK', 'Java (JDK)', { programs: { javac: NOT_FOUND } }, 'not found'],
    ['old JDK', 'Java (JDK)', { programs: { javac: { stderr: 'javac 1.8.0_402' } } }, 'too old'],
    ['no ANDROID_HOME', 'Android SDK', { env: {} }, 'not set'],
    ['a missing SDK folder', 'Android SDK', { exists: missing }, 'does not exist'],
    ['no adb', 'adb', { programs: { adb: NOT_FOUND } }, 'does not work'],
    [
      'no keystore data',
      'Keystore',
      { selection: PRODUCTION, signingEnv: {} },
      'ANDROID_KEY_ALIAS',
    ],
    ['no keystore file', 'Keystore', { selection: PRODUCTION, exists: missing }, 'does not exist'],
    [
      'a wrong keystore password',
      'Keystore',
      { selection: PRODUCTION, programs: { keytool: { exitCode: 1 } } },
      'cannot be opened',
    ],
    [
      'a keystore file that could be committed',
      'Keystore file ignored by Git',
      { selection: PRODUCTION, programs: { git: { exitCode: 1 } } },
      'does not ignore',
    ],
  ])('stops the build with %s', async (_case, name, machine, problem) => {
    expect((await check(machine))[name]).toMatchObject({
      status: 'error',
      problem: expect.stringContaining(problem) as string,
    });
  });

  it('does not blame the keystore when the JDK is missing', async () => {
    const programs = { javac: NOT_FOUND, keytool: NOT_FOUND };
    expect((await check({ selection: PRODUCTION, programs })).Keystore?.status).toBe('skipped');
  });

  it.each([
    ['there is no repository', { programs: { git: { exitCode: 128 } } }],
    ['there is no keystore file', { programs: { git: { exitCode: 1 } }, exists: missing }],
  ])('accepts the keystore file when %s', async (_case, machine) => {
    const results = await check({ selection: PRODUCTION, ...machine });
    expect(results['Keystore file ignored by Git']?.status).toBe('ok');
  });

  it('only warns when the licenses of the SDK are not accepted', async () => {
    const exists = (file: string) => Promise.resolve(!file.includes('licenses'));
    expect((await check({ exists }))['Android SDK licenses']?.status).toBe('warning');
    expect((await check({ env: {} }))['Android SDK licenses']?.status).toBe('skipped');
  });

  it('needs adb only to install the build', async () => {
    const onAndroid = (target: 'device' | 'file') =>
      check({ selection: { profile: 'preview', platform: 'android', target } });
    expect(await onAndroid('device')).toHaveProperty('adb');
    expect(await onAndroid('file')).not.toHaveProperty('adb');
  });

  it('warns when a development build has no development client', async () => {
    const development = {
      selection: { profile: 'development', platform: 'android', target: 'emulator' },
      hasDevClient: false,
    } as const;
    expect((await check(development))['Development client']).toEqual({
      status: 'warning',
      problem: expect.stringContaining('expo-dev-client') as string,
      fix: 'run: pnpm exec expo install expo-dev-client',
    });
    expect(
      (await check({ ...development, hasDevClient: true }))['Development client']?.status,
    ).toBe('ok');
    // The other profiles carry their JavaScript, so they never need it.
    expect(await check({ hasDevClient: false })).not.toHaveProperty('Development client');
  });

  it('checks the layout of pnpm only where it matters', async () => {
    expect(await check({ packageManager: 'npm' })).not.toHaveProperty('pnpm layout');
    expect(await check({ hostOs: 'linux' })).not.toHaveProperty('pnpm layout');
  });

  it('never shows the keystore password', async () => {
    const programs = { keytool: { exitCode: 1, stdout: 'secret' } };
    expect(JSON.stringify(await check({ selection: PRODUCTION, programs }))).not.toContain(
      'secret',
    );
  });

  it('suggests the package manager of the project', async () => {
    const results = await check({ expoCli: undefined });
    expect(results['Project dependencies']).toMatchObject({ fix: 'run: pnpm install' });
  });

  it('only warns about long paths', async () => {
    const results = await check({
      maxProjectPathLength: 5,
      expoCli: 'C:\\a\\node_modules\\.pnpm\\expo@58.0.0_hash\\node_modules\\expo\\bin\\cli',
    });
    for (const name of WINDOWS_CHECKS) expect(results[name]?.status).toBe('warning');
  });
});
