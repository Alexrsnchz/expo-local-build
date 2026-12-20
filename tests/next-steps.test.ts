import { describe, expect, it } from 'vitest';

import { describeNextSteps } from '../src/install/next-steps.js';

const steps = (
  profile: 'development' | 'preview',
  target: 'emulator' | 'device' | 'file',
): string[] => describeNextSteps({ profile, platform: 'android', target }, 'pnpm');

describe('describeNextSteps', () => {
  it('has nothing to add to an installed preview build', () => {
    expect(steps('preview', 'emulator')).toEqual([]);
    expect(steps('preview', 'device')).toEqual([]);
  });

  it('explains how to install an .apk by hand', () => {
    expect(steps('preview', 'file')).toEqual([expect.stringContaining('Copy that file')]);
    expect(steps('development', 'file')).toHaveLength(2);
  });

  it('explains how to start the server of a development build', () => {
    expect(steps('development', 'emulator')).toEqual([
      expect.stringContaining('"pnpm exec expo start"'),
    ]);
  });

  it('says that a phone needs the same network, and only in development', () => {
    expect(steps('development', 'device').join()).toContain('same network');
    expect(steps('development', 'file').join()).toContain('same network');
    expect(steps('development', 'emulator').join()).not.toContain('network');
    expect(steps('preview', 'file').join()).not.toContain('network');
  });

  it('uses the cable only when there is one', () => {
    expect(steps('development', 'device').join()).toContain('"pnpm exec expo start --localhost"');
    expect(steps('development', 'emulator').join()).not.toContain('--localhost');
    expect(steps('development', 'file').join()).not.toContain('--localhost');
  });

  it('uses the package manager of the project', () => {
    const commandFor = (manager?: 'npm' | 'yarn' | 'bun') =>
      describeNextSteps(
        { profile: 'development', platform: 'ios', target: 'emulator' },
        manager,
      ).join();
    expect(commandFor('yarn')).toContain('"yarn expo start"');
    expect(commandFor('bun')).toContain('"bunx expo start"');
    expect(commandFor('npm')).toContain('"npx expo start"');
    expect(commandFor()).toContain('"npx expo start"');
  });
});
