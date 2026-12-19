import type { Target } from '../config/types.js';
import { promptForDevice } from '../prompts/device.js';
import { CliError } from '../utils/errors.js';
import { captureCommand, runInteractive } from '../utils/process.js';
import { resolveAdb } from '../utils/tools.js';

export interface AdbDevice {
  serial: string;
  /** "device" when ready. Otherwise "unauthorized", "offline"... */
  state: string;
}

/** Installs an .apk with `adb install` on an emulator or a physical device. */
export async function installOnAndroid(artifactPath: string, target: Target): Promise<void> {
  const adb = resolveAdb(process.env, process.platform);
  const { exitCode, stdout, stderr } = await captureCommand({ file: adb, args: ['devices'] });
  if (exitCode !== 0) {
    throw new CliError(
      `The build is in ${artifactPath}, but adb could not list the devices.\n${stderr.trim()}`,
    );
  }

  // -r replaces the installed version and keeps its data.
  const installArgs = ['install', '-r', artifactPath];
  const serials = findReadyDevices(parseDevices(stdout), target, formatCommand(adb, installArgs));
  const [first] = serials;
  const serial = serials.length === 1 && first ? first : await promptForDevice(serials);

  const args = ['-s', serial, ...installArgs];
  const installExitCode = await runInteractive({ file: adb, args });
  if (installExitCode !== 0) {
    // The reason is already on the screen, because adb writes to the terminal. Only
    // this one is explained, since its text blames the user for canceling.
    throw new CliError(
      'The build is done, but it could not be installed.\n' +
        'If adb says INSTALL_FAILED_USER_RESTRICTED, the device rejected it: unlock it and accept the request on its screen. ' +
        'Xiaomi devices also need "Install via USB" in the developer options.\n' +
        `To try again without building, run: ${formatCommand(adb, args)}`,
    );
  }
}

/**
 * Writes a command for the user to copy.
 *
 * Quotes are added only when needed, because PowerShell requires "&" before a
 * quoted program and cmd.exe rejects it.
 */
export function formatCommand(
  file: string,
  args: readonly string[],
  hostOs: NodeJS.Platform = process.platform,
): string {
  const quote = (text: string): string => (/^[\w:\\/.-]+$/.test(text) ? text : `"${text}"`);
  const program = quote(file);
  const prefix = hostOs === 'win32' && program !== file ? '& ' : '';
  return `${prefix}${[program, ...args.map(quote)].join(' ')}`;
}

/** Reads the output of `adb devices`: one "serial<TAB>state" line per device. */
export function parseDevices(output: string): AdbDevice[] {
  return [...output.matchAll(/^(\S+)\t(\S+)/gm)].map(([, serial = '', state = '']) => ({
    serial,
    state,
  }));
}

/** Serials of the devices ready for a target. Explains what to do when there are none. */
export function findReadyDevices(
  devices: readonly AdbDevice[],
  target: Target,
  retryCommand: string,
): string[] {
  // Only the emulators of the Android SDK have this kind of serial. Others, such
  // as Genymotion, connect by network and cannot be told from a real device.
  const candidates = devices.filter(
    ({ serial }) => serial.startsWith('emulator-') === (target === 'emulator'),
  );
  const ready = candidates.filter(({ state }) => state === 'device');
  if (ready.length > 0) return ready.map(({ serial }) => serial);

  const kind = target === 'emulator' ? 'emulator' : 'physical device';
  const states = candidates.map(({ serial, state }) => `${serial} is ${state}`).join(', ');
  // The build took minutes: never fail here without saying how to make use of it.
  throw new CliError(
    `The build is done, but no ${kind} is ready${states ? ` (${states})` : ''}.\n` +
      (target === 'emulator'
        ? 'Start an emulator'
        : 'Connect a device with USB debugging on and accept the request on its screen') +
      `, and then run: ${retryCommand}`,
  );
}
