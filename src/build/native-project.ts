/** Steps that the builds of both platforms have in common. */
import { access, readdir } from 'node:fs/promises';
import path from 'node:path';

import type { BuildProfile, Platform } from '../config/types.js';
import { CliError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { captureCommand, type Command, runInteractive } from '../utils/process.js';
import { findExpoCli } from '../utils/tools.js';
import { createPrebuildCommand, type Env } from './commands.js';

/** Generates android/ or ios/ from the app config, unless the folder belongs to the user. */
export async function prepareNativeProject(
  projectRoot: string,
  platform: Platform,
  profile: BuildProfile,
  profileEnv: Env,
): Promise<void> {
  if (!(await needsPrebuild(projectRoot, platform))) return;
  const expoCli = findExpoCli(projectRoot);
  if (!expoCli) throw new CliError('The dependencies of the project are not installed.');
  logger.info(`Generating the ${platform} folder...`);
  await runStep(
    createPrebuildCommand(projectRoot, expoCli, platform, profile, profileEnv),
    'expo prebuild',
  );
}

/**
 * Whether the native folder has to be generated before building.
 *
 * Prebuild deletes the folder and creates it again, so it must never touch one
 * with the user's own changes. The rule is the same one EAS uses: a folder that
 * Git ignores is generated, and any other belongs to the user.
 */
export async function needsPrebuild(projectRoot: string, platform: Platform): Promise<boolean> {
  try {
    await access(path.join(projectRoot, platform));
  } catch {
    return true;
  }
  const { exitCode } = await captureCommand({
    file: 'git',
    args: ['check-ignore', '--quiet', platform],
    cwd: projectRoot,
  });
  // 1 means not ignored. Other codes mean that Git or the repository is missing:
  // without proof that the folder is generated, it is left alone.
  return exitCode === 0;
}

/** Runs a command that shows its own progress, and stops the build when it fails. */
export async function runStep(command: Command, name: string): Promise<void> {
  const exitCode = await runInteractive(command);
  if (exitCode !== 0) {
    throw new CliError(
      `${name} failed (exit code ${String(exitCode)}). The output above has the details.`,
    );
  }
}

/** Finds the app that a build left in a folder. Returns its full path. */
export async function findArtifact(directory: string, extension: string): Promise<string> {
  const files = await readdir(directory).catch(() => []);
  return path.join(directory, pickArtifact(files, extension, directory));
}

/** Picks the app in the output folder. Projects can be set up to produce several. */
export function pickArtifact(
  files: readonly string[],
  extension: string,
  directory: string,
): string {
  const artifacts = files.filter((file) => file.endsWith(extension));
  const [artifact] = artifacts;
  if (artifacts.length === 1 && artifact) return artifact;
  throw new CliError(
    artifact
      ? `The build produced several files, and there is no way to know which one to use: ${artifacts.join(', ')}.\nThey are in ${directory}`
      : `The build finished without errors, but there is no ${extension} in ${directory}`,
  );
}
