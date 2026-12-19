import { select } from '@inquirer/prompts';

/** Asks which device to use when several are connected. Returns its serial number. */
export function promptForDevice(serials: readonly string[]): Promise<string> {
  return select({
    message: 'Several devices are connected. Where do you want to install the build?',
    choices: [...serials],
  });
}
