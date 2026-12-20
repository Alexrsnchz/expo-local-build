import { access } from 'node:fs/promises';

import { loadSigningEnv } from '../build/signing.js';
import type { ExpoLocalBuildConfig } from '../config/schema.js';
import type { BuildSelection } from '../config/types.js';
import { detectPackageManager } from '../utils/package-manager.js';
import { captureCommand } from '../utils/process.js';
import { findExpoCli } from '../utils/tools.js';
import { dependenciesCheck, keystoreCheck, keystoreFileCheck } from './project.js';
import {
  adbCheck,
  androidLicensesCheck,
  androidSdkCheck,
  cocoapodsCheck,
  iosHostCheck,
  javaCheck,
  nodeCheck,
  xcodeCheck,
} from './tools.js';
import type { Check, CheckContext, CheckReport } from './types.js';
import {
  gitLongPathsCheck,
  pnpmLayoutCheck,
  projectPathCheck,
  windowsLongPathsCheck,
} from './windows.js';

/** Every check, in the order in which they are reported. */
const checks: readonly Check[] = [
  iosHostCheck,
  nodeCheck,
  dependenciesCheck,
  xcodeCheck,
  cocoapodsCheck,
  javaCheck,
  androidSdkCheck,
  androidLicensesCheck,
  adbCheck,
  keystoreCheck,
  keystoreFileCheck,
  windowsLongPathsCheck,
  gitLongPathsCheck,
  projectPathCheck,
  pnpmLayoutCheck,
];

/** Gathers what the checks need to know about the real machine. */
export async function createCheckContext(
  projectRoot: string,
  config: ExpoLocalBuildConfig,
  selection: BuildSelection,
): Promise<CheckContext> {
  return {
    projectRoot,
    selection,
    maxProjectPathLength: config.maxProjectPathLength,
    hostOs: process.platform,
    nodeVersion: process.versions.node,
    env: process.env,
    signingEnv: await loadSigningEnv(projectRoot, process.env),
    packageManager: await detectPackageManager(projectRoot),
    expoCli: findExpoCli(projectRoot),
    run: captureCommand,
    exists: (file) =>
      access(file).then(
        () => true,
        () => false,
      ),
  };
}

/** Runs every check that applies, in parallel, and returns the results in order. */
export function runChecks(context: CheckContext): Promise<CheckReport[]> {
  return Promise.all(
    checks
      .filter((check) => check.appliesTo(context))
      .map(async (check) => ({ name: check.name, result: await check.run(context) })),
  );
}
