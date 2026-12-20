/** Checks for the project and its data, as opposed to the programs of the machine. */
import path from 'node:path';

import { KEYSTORE_FILE_NAME, readKeystore } from '../build/signing.js';
import { createExecCommand } from '../utils/package-manager.js';
import { COMMAND_NOT_FOUND } from '../utils/process.js';
import { resolveJdkTool } from '../utils/tools.js';
import type { Check, CheckContext } from './types.js';

export const dependenciesCheck: Check = {
  name: 'Project dependencies',
  appliesTo: () => true,
  run: ({ expoCli, packageManager }) =>
    Promise.resolve(
      expoCli
        ? { status: 'ok' }
        : {
            status: 'error',
            problem: 'The expo package is not installed in this project.',
            fix: packageManager
              ? `run: ${packageManager} install`
              : 'install the dependencies with your package manager.',
          },
    ),
};

export const devClientCheck: Check = {
  name: 'Development client',
  appliesTo: ({ selection }) => selection.profile === 'development',
  run: ({ expoCli, hasDevClient, packageManager }) => {
    if (!expoCli) return Promise.resolve({ status: 'skipped', reason: 'needs the dependencies' });
    return Promise.resolve(
      hasDevClient
        ? { status: 'ok' }
        : {
            // Only a warning: a project can also be set up to work without it.
            status: 'warning',
            problem:
              'Without the expo-dev-client package, the app has no screen to choose the development server.',
            fix: `run: ${createExecCommand(packageManager, 'expo install expo-dev-client')}`,
          },
    );
  },
};

const needsKeystore = ({ selection }: CheckContext): boolean =>
  selection.platform === 'android' && selection.profile === 'production';

export const keystoreCheck: Check = {
  name: 'Keystore',
  appliesTo: needsKeystore,
  async run({ env, signingEnv, hostOs, projectRoot, run, exists }) {
    const keystore = readKeystore(signingEnv, projectRoot);
    if ('missing' in keystore) {
      return {
        status: 'error',
        problem: `This data of the keystore is missing: ${keystore.missing.join(', ')}`,
        fix: `write it in ${KEYSTORE_FILE_NAME}. BUILDS.md explains how, and how to create a keystore.`,
      };
    }
    if (!(await exists(keystore.file))) {
      return {
        status: 'error',
        problem: `The keystore does not exist: ${keystore.file}`,
        fix: 'correct ANDROID_KEYSTORE_PATH.',
      };
    }
    // Opening it now saves finding out about a wrong password after a long build.
    const { exitCode } = await run({
      file: resolveJdkTool('keytool', env, hostOs),
      args: [
        ...['-list', '-keystore', keystore.file, '-alias', keystore.alias],
        // ":env" makes keytool read the password from that variable.
        ...['-storepass:env', 'ANDROID_KEYSTORE_PASSWORD'],
      ],
      env: keystore.env,
    });
    if (exitCode === 0) return { status: 'ok' };
    if (exitCode === COMMAND_NOT_FOUND) return { status: 'skipped', reason: 'needs Java (JDK)' };
    return {
      status: 'error',
      problem: `The keystore cannot be opened, or it has no key called "${keystore.alias}".`,
      fix: 'check ANDROID_KEYSTORE_PASSWORD and ANDROID_KEY_ALIAS.',
    };
  },
};

export const keystoreFileCheck: Check = {
  name: 'Keystore file ignored by Git',
  appliesTo: needsKeystore,
  async run({ projectRoot, run, exists }) {
    if (!(await exists(path.join(projectRoot, KEYSTORE_FILE_NAME)))) return { status: 'ok' };
    // Git also answers 1 when the file is ignored but was committed before.
    const { exitCode } = await run({
      file: 'git',
      args: ['check-ignore', '--quiet', KEYSTORE_FILE_NAME],
      cwd: projectRoot,
    });
    // Other codes mean that there is no Git or no repository, so nothing to leak into.
    if (exitCode !== 1) return { status: 'ok' };
    // An error and not a warning: a published password cannot be taken back.
    return {
      status: 'error',
      problem: `Git does not ignore ${KEYSTORE_FILE_NAME}, so its passwords could be published.`,
      fix: `add ${KEYSTORE_FILE_NAME} to .gitignore. If it was already committed, also run: git rm --cached ${KEYSTORE_FILE_NAME}`,
    };
  },
};
