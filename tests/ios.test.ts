import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { select } from '@inquirer/prompts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { assertArchiveVersion, buildIos, buildIosForStore, findScheme } from '../src/build/ios.js';
import type { IosDevice } from '../src/build/ios-commands.js';
import {
  chooseIosDevice,
  findPhysicalDevices,
  findSimulators,
  installOnIos,
} from '../src/install/ios.js';
import { captureCommand, type Command, runInteractive } from '../src/utils/process.js';

// No test can run Xcode, so these replace it and check what it would be asked to do.
vi.mock('@inquirer/prompts', () => ({ select: vi.fn() }));
vi.mock('../src/utils/process.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  captureCommand: vi.fn(),
  runInteractive: vi.fn(),
}));

const SIMULATOR: IosDevice = { udid: 'SIM-1', name: 'iPhone 17 (iOS 26.1)', kind: 'emulator' };
const IPHONE: IosDevice = { udid: '0000-1', name: 'My iPhone', kind: 'device' };
const ok = (stdout = '') => ({ exitCode: 0, stdout, stderr: '' });

const simulators = (...states: string[]) =>
  JSON.stringify({
    devices: {
      'com.apple.CoreSimulator.SimRuntime.watchOS-26-0': [
        { udid: 'W', name: 'Apple Watch', state: 'Booted' },
      ],
      'com.apple.CoreSimulator.SimRuntime.iOS-26-1': states.map((state, index) => ({
        udid: `SIM-${String(index + 1)}`,
        name: 'iPhone 17',
        state,
        isAvailable: true,
      })),
    },
  });

const physicalDevice = (udid: string, platform: string, tunnelState: string) => ({
  hardwareProperties: { udid, platform, reality: 'physical' },
  deviceProperties: { name: `Name of ${udid}` },
  connectionProperties: { tunnelState },
});

let commands: Command[];
/** Every command so far, in one line each. */
const lines = () => commands.map(({ file, args }) => [file, ...args].join(' '));

beforeEach(() => {
  commands = [];
  vi.spyOn(console, 'log').mockReturnValue();
  vi.mocked(runInteractive).mockImplementation((command) => {
    commands.push(command);
    return Promise.resolve(0);
  });
  vi.mocked(captureCommand).mockImplementation((command) => {
    commands.push(command);
    return Promise.resolve(ok());
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('building for iOS', () => {
  let root: string;
  const inIos = (...parts: string[]) =>
    path.join(root, 'ios', 'build', 'expo-local-build', ...parts);

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'elb-'));
    await mkdir(path.join(root, 'ios', 'MyApp.xcworkspace'), { recursive: true });
    vi.mocked(captureCommand).mockImplementation((command) => {
      commands.push(command);
      // Git says that ios/ is not ignored: it belongs to the user and is kept.
      if (command.file === 'git') return Promise.resolve({ ...ok(), exitCode: 1 });
      if (command.file.endsWith('PlistBuddy')) return Promise.resolve(ok('1.2.0\n8\n'));
      return Promise.resolve(ok());
    });
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it.each([
    ['development', SIMULATOR, 'Debug', 'Debug-iphonesimulator'],
    ['preview', IPHONE, 'Release', 'Release-iphoneos'],
  ] as const)('builds %s and copies the app', async (profile, device, configuration, products) => {
    const app = inIos('Build', 'Products', products, 'MyApp.app');
    await mkdir(app, { recursive: true });
    const artifact = path.join(root, 'builds', 'a.app');
    await buildIos(root, profile, { API: 'x' }, artifact, device);

    expect(lines()).toEqual([
      'git check-ignore --quiet ios',
      'pod install',
      expect.stringContaining(
        `-workspace MyApp.xcworkspace -scheme MyApp -configuration ${configuration}`,
      ),
      `ditto ${app} ${artifact}`,
    ]);
    const xcodebuild = commands[2];
    expect(xcodebuild?.args).toContain(`id=${device.udid}`);
    // Only a physical device needs a signature.
    expect(xcodebuild?.args.includes('-allowProvisioningUpdates')).toBe(device.kind === 'device');
    expect(xcodebuild?.env).toEqual({
      API: 'x',
      NODE_ENV: profile === 'development' ? 'development' : 'production',
      RCT_NO_LAUNCH_PACKAGER: 'true',
    });
  });

  it('archives and exports a store build, without taking an old .ipa', async () => {
    const oldFile = inIos('export', 'Old.ipa');
    await mkdir(path.dirname(oldFile), { recursive: true });
    await writeFile(oldFile, '');
    vi.mocked(runInteractive).mockImplementation(async (command) => {
      commands.push(command);
      if (command.args.includes('-exportArchive')) {
        await mkdir(inIos('export'), { recursive: true });
        await writeFile(inIos('export', 'MyApp.ipa'), '');
      }
      return 0;
    });
    const artifact = path.join(root, 'builds', 'a.ipa');
    await buildIosForStore(root, {}, artifact, { name: '1.2.0', buildNumber: 8 });

    expect(lines().map((line) => line.split(' ')[0])).toEqual([
      ...['git', 'pod', 'xcodebuild', '/usr/libexec/PlistBuddy', 'xcodebuild', 'ditto'],
    ]);
    expect(commands[2]?.args).toEqual(
      expect.arrayContaining(['archive', 'MARKETING_VERSION=1.2.0', 'CURRENT_PROJECT_VERSION=8']),
    );
    expect(lines()[5]).toBe(`ditto ${inIos('export', 'MyApp.ipa')} ${artifact}`);
    expect(await readFile(inIos('ExportOptions.plist'), 'utf8')).toContain('app-store-connect');
  });

  it('stops at the first step that fails', async () => {
    vi.mocked(runInteractive).mockResolvedValue(1);
    await expect(buildIos(root, 'preview', {}, 'a.app', SIMULATOR)).rejects.toThrow(
      'pod install failed (exit code 1)',
    );
    expect(lines()).toEqual(['git check-ignore --quiet ios']);
  });
});

describe('assertArchiveVersion', () => {
  const version = { name: '1.2.0', buildNumber: 8 };

  it('accepts the version of app.json', () => {
    expect(() => {
      assertArchiveVersion('1.2.0\n8\n', version);
    }).not.toThrow();
  });

  it.each([
    ['1.0\n1\n', '1.0 (1) instead of 1.2.0 (8)'],
    ['', '(?) instead of 1.2.0 (8)'],
  ])('explains a different one: %j', (output, message) => {
    expect(() => {
      assertArchiveVersion(output, version);
    }).toThrow(message);
  });
});

describe('findScheme', () => {
  it('uses the name of the workspace and does not guess', () => {
    expect(findScheme(['Podfile', 'MyApp.xcodeproj', 'MyApp.xcworkspace'])).toBe('MyApp');
    expect(() => findScheme(['MyApp.xcodeproj'])).toThrow('no .xcworkspace');
    expect(() => findScheme(['A.xcworkspace', 'B.xcworkspace'])).toThrow('several workspaces');
  });
});

describe('findSimulators', () => {
  it('prefers the ones already running, and leaves out other systems', () => {
    expect(findSimulators(simulators('Shutdown', 'Booted'))).toEqual([
      { udid: 'SIM-2', name: 'iPhone 17 (iOS 26.1)', kind: 'emulator' },
    ]);
  });

  it('offers all of them when none is running', () => {
    expect(findSimulators(simulators('Shutdown', 'Shutdown'))).toHaveLength(2);
  });

  it('says how to get one', () => {
    expect(() => findSimulators(simulators())).toThrow('There are no iOS simulators');
  });
});

describe('findPhysicalDevices', () => {
  const list = (...devices: object[]) => JSON.stringify({ result: { devices } });

  it('offers only the iPhones and iPads within reach', () => {
    const json = list(
      physicalDevice('A', 'iOS', 'disconnected'),
      physicalDevice('B', 'iOS', 'unavailable'),
      physicalDevice('C', 'watchOS', 'connected'),
    );
    expect(findPhysicalDevices(json)).toEqual([{ udid: 'A', name: 'Name of A', kind: 'device' }]);
  });

  it('says what to do when there is none', () => {
    expect(() => findPhysicalDevices(list())).toThrow('Developer Mode');
  });
});

describe('chooseIosDevice', () => {
  it('asks only when there are several', async () => {
    vi.mocked(captureCommand).mockResolvedValue(ok(simulators('Booted')));
    expect((await chooseIosDevice('emulator')).udid).toBe('SIM-1');
    expect(select).not.toHaveBeenCalled();

    vi.mocked(captureCommand).mockResolvedValue(ok(simulators('Booted', 'Booted')));
    vi.mocked(select).mockResolvedValue('SIM-2');
    expect((await chooseIosDevice('emulator')).udid).toBe('SIM-2');
  });

  it('reads the physical devices from the file that devicectl writes', async () => {
    vi.mocked(captureCommand).mockImplementation(async ({ args }) => {
      const devices = [physicalDevice('A', 'iOS', 'connected')];
      await writeFile(args.at(-1) ?? '', JSON.stringify({ result: { devices } }));
      return ok();
    });
    expect((await chooseIosDevice('device')).udid).toBe('A');
  });
});

describe('installOnIos', () => {
  it('starts the simulator before installing', async () => {
    await installOnIos('/a.app', SIMULATOR);
    expect(lines()).toEqual([
      'xcrun simctl bootstatus SIM-1 -b',
      'open -a Simulator',
      'xcrun simctl install SIM-1 /a.app',
    ]);
  });

  it('explains how to try again on a device', async () => {
    vi.mocked(runInteractive).mockResolvedValue(1);
    const install = () => installOnIos('/a.app', IPHONE);
    await expect(install).rejects.toThrow('Developer Mode');
    await expect(install).rejects.toThrow(
      'run: xcrun devicectl device install app --device 0000-1 /a.app',
    );
  });
});
