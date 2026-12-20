import { select } from '@inquirer/prompts';

/** Asks which device to use when there are several. Returns its identifier. */
export function promptForDevice(
  devices: readonly { value: string; name: string }[],
): Promise<string> {
  return select({
    message: 'Where do you want to install the build?',
    choices: [...devices],
  });
}
