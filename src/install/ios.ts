/**
 * Simulators and physical devices of Apple.
 *
 * The iOS workflow tests the simulators on a real Mac.
 *
 * TODO(iOS): check the physical devices. The format of their list comes from the
 * code of the Expo CLI, which reads the same one.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { z } from 'zod';

import type { IosDevice } from '../build/ios-commands.js';
import type { Target } from '../config/types.js';
import { promptForDevice } from '../prompts/device.js';
import { CliError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { captureCommand, formatCommand, runInteractive } from '../utils/process.js';

/**
 * Chooses where the build will be installed. Unlike on Android, this goes before
 * building, because Xcode has to know the device to sign the app for it.
 */
export async function chooseIosDevice(target: Target): Promise<IosDevice> {
  const devices =
    target === 'emulator'
      ? findSimulators(await listSimulators())
      : findPhysicalDevices(await listPhysicalDevices());
  const [first] = devices;
  if (devices.length === 1 && first) return first;
  const chosen = await promptForDevice(devices.map(({ udid, name }) => ({ value: udid, name })));
  const device = devices.find(({ udid }) => udid === chosen);
  if (!device) throw new Error(`Unknown device: ${chosen}`);
  return device;
}

/** Installs an .app on a simulator, which is started if needed, or on a device. */
export async function installOnIos(artifactPath: string, device: IosDevice): Promise<void> {
  if (device.kind === 'emulator') {
    // -b starts the simulator when it is off, and the command waits until it is ready.
    await runInteractive({ file: 'xcrun', args: ['simctl', 'bootstatus', device.udid, '-b'] });
    // Only shows the window. A failure does not matter: the app is installed anyway.
    await captureCommand({ file: 'open', args: ['-a', 'Simulator'] });
  }
  const args =
    device.kind === 'emulator'
      ? ['simctl', 'install', device.udid, artifactPath]
      : ['devicectl', 'device', 'install', 'app', '--device', device.udid, artifactPath];
  if ((await runInteractive({ file: 'xcrun', args })) === 0) {
    // simctl prints nothing when it works.
    logger.info(`Installed on ${device.name}`);
    return;
  }
  throw new CliError(
    `The build is done, but it could not be installed on ${device.name}.\n` +
      (device.kind === 'device'
        ? 'Unlock the device, and check that Developer Mode is on in Settings > Privacy & Security.\n'
        : '') +
      `To try again without building, run: ${formatCommand('xcrun', args)}`,
  );
}

async function listSimulators(): Promise<string> {
  const { exitCode, stdout, stderr } = await captureCommand({
    file: 'xcrun',
    args: ['simctl', 'list', 'devices', 'available', '--json'],
  });
  if (exitCode !== 0) throw new CliError(`Xcode could not list the simulators.\n${stderr.trim()}`);
  return stdout;
}

async function listPhysicalDevices(): Promise<string> {
  // devicectl mixes messages with its normal output, so the data goes to a file.
  const folder = await mkdtemp(path.join(tmpdir(), 'expo-local-build-'));
  try {
    const file = path.join(folder, 'devices.json');
    const { exitCode, stderr } = await captureCommand({
      file: 'xcrun',
      args: ['devicectl', 'list', 'devices', '--timeout', '5', '--json-output', file],
    });
    if (exitCode !== 0) throw new CliError(`Xcode could not list the devices.\n${stderr.trim()}`);
    return await readFile(file, 'utf8');
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

const simulatorsSchema = z.object({
  /** Simulators by system, such as "com.apple.CoreSimulator.SimRuntime.iOS-18-2". */
  devices: z.record(
    z.string(),
    z.array(z.object({ udid: z.string(), name: z.string(), state: z.string() })),
  ),
});

/** iOS simulators to offer: the ones already running or, without any, all of them. */
export function findSimulators(json: string): IosDevice[] {
  const { devices } = simulatorsSchema.parse(JSON.parse(json));
  const simulators = Object.entries(devices).flatMap(([runtime, list]) => {
    const version = /\.iOS-([\d-]+)$/.exec(runtime)?.[1];
    // The list also has simulators of watches and televisions.
    if (!version) return [];
    return list.map(({ udid, name, state }) => ({
      isRunning: state === 'Booted',
      device: {
        udid,
        name: `${name} (iOS ${version.replaceAll('-', '.')})`,
        kind: 'emulator' as const,
      },
    }));
  });
  if (simulators.length === 0) {
    throw new CliError(
      'There are no iOS simulators. In Xcode, open Settings > Components and install one.',
    );
  }
  const running = simulators.filter(({ isRunning }) => isRunning);
  return (running.length > 0 ? running : simulators).map(({ device }) => device);
}

const physicalDevicesSchema = z.object({
  result: z.object({
    devices: z.array(
      z.object({
        hardwareProperties: z.object({
          udid: z.string(),
          platform: z.string().optional(),
          reality: z.string().optional(),
        }),
        deviceProperties: z.object({ name: z.string().optional() }),
        connectionProperties: z.object({ tunnelState: z.string().optional() }),
      }),
    ),
  }),
});

/** iPhones and iPads that Xcode can reach now, by cable or through the network. */
export function findPhysicalDevices(json: string): IosDevice[] {
  const { devices } = physicalDevicesSchema.parse(JSON.parse(json)).result;
  const ready = devices.filter(
    ({ hardwareProperties: { platform, reality }, connectionProperties: { tunnelState } }) =>
      (platform === 'iOS' || platform === 'iPadOS') &&
      reality !== 'simulated' &&
      // Xcode remembers every device it has seen, also the ones that are away.
      tunnelState !== 'unavailable',
  );
  if (ready.length === 0) {
    throw new CliError(
      'No iPhone or iPad is ready. Connect it with a cable, unlock it and accept to trust this computer. ' +
        'It also needs Developer Mode, in Settings > Privacy & Security.',
    );
  }
  return ready.map(({ hardwareProperties: { udid }, deviceProperties: { name } }) => ({
    udid,
    name: name ?? udid,
    kind: 'device' as const,
  }));
}
