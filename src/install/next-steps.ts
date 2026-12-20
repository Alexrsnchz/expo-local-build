import type { BuildSelection } from '../config/types.js';
import { createExecCommand, type PackageManager } from '../utils/package-manager.js';

/**
 * What the user still has to do after a build, or an empty list.
 *
 * Without this, a development build looks broken: it opens on a screen that asks for
 * a server, and nothing says which one.
 */
export function describeNextSteps(
  selection: Exclude<BuildSelection, { profile: 'production' }>,
  packageManager: PackageManager | undefined,
): string[] {
  const steps: string[] = [];
  if (selection.target === 'file') {
    steps.push(
      'Copy that file to the phone and open it there. Android asks you to allow installing apps from that source.',
    );
  }
  if (selection.profile === 'development') {
    const start = createExecCommand(packageManager, 'expo start');
    const intro = 'The app gets its code from the development server.';
    // From another network, the address of this computer leads to nothing or to another
    // machine, and the error of the app does not say so.
    const sameNetwork =
      'The phone and this computer must be on the same network. Otherwise the app fails with "Failed to connect".';
    if (selection.target === 'emulator') {
      steps.push(`${intro} Start it with "${start}", and then choose it in the app.`);
    } else if (selection.platform === 'android' && selection.target === 'device') {
      // --localhost leaves only the address of the cable, so the app cannot end up
      // using the network. The "a" key connects the port and opens the app.
      steps.push(
        `${intro} There are two ways to connect them:\n` +
          `- By cable: run "${start} --localhost" and press "a" in that terminal, or "Shift+A" to choose between several devices.\n` +
          `- By Wi-Fi: run "${start}", and choose the server in the app or scan the QR code. ${sameNetwork}`,
      );
    } else {
      steps.push(
        `${intro} Start it with "${start}", and then choose it in the app or scan the QR code.\n${sameNetwork}`,
      );
    }
  }
  return steps;
}
