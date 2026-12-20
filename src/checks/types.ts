import type { BuildSelection } from '../config/types.js';
import type { PackageManager } from '../utils/package-manager.js';
import type { Command, CommandOutput } from '../utils/process.js';

/**
 * What a check needs to know about the machine and the build about to run.
 *
 * Checks reach the outside world only through this object, which is what lets
 * the tests simulate any machine.
 */
export interface CheckContext {
  projectRoot: string;
  selection: BuildSelection;
  maxProjectPathLength: number;
  hostOs: NodeJS.Platform;
  /** Version of Node running this CLI, without the "v". */
  nodeVersion: string;
  env: NodeJS.ProcessEnv;
  /** `env` plus the keystore file of the project. */
  signingEnv: NodeJS.ProcessEnv;
  packageManager: PackageManager | undefined;
  /** Path of the Expo CLI of the project, when its dependencies are installed. */
  expoCli: string | undefined;
  /** Whether the project has the expo-dev-client package. */
  hasDevClient: boolean;
  run: (command: Command) => Promise<CommandOutput>;
  exists: (file: string) => Promise<boolean>;
}

/**
 * Outcome of a check. Checks return problems instead of throwing them, so the
 * user sees everything that is missing in one go rather than one item per run.
 */
export type CheckResult =
  | { status: 'ok' }
  /** `warning` lets the build continue, `error` stops it. */
  | { status: 'warning' | 'error'; problem: string; fix: string }
  /** Could not be checked because something it depends on is missing. */
  | { status: 'skipped'; reason: string };

export interface Check {
  /** Short name shown next to the result, e.g. "Java (JDK)". */
  name: string;
  /** Whether the check makes sense for this build and operating system. */
  appliesTo: (context: CheckContext) => boolean;
  run: (context: CheckContext) => Promise<CheckResult>;
}

export interface CheckReport {
  name: string;
  result: CheckResult;
}
