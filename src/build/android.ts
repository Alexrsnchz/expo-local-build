import { access, copyFile, mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { BuildProfile } from '../config/types.js';
import { CliError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { captureCommand, type Command, runInteractive } from '../utils/process.js';
import { findExpoCli } from '../utils/tools.js';
import type { ReleaseVersion } from '../version/app-json.js';
import { ANDROID_VARIANTS, createGradleCommand, createPrebuildCommand } from './commands.js';
import { createVersionEnv, RELEASE_INIT_SCRIPT, RELEASE_SCRIPT_PATH } from './release-script.js';
import { loadSigningEnv, readKeystore } from './signing.js';

/**
 * Builds the app with Gradle on this machine and copies the result to `artifactPath`.
 * A version means that the build goes to a store, so it is signed for that.
 */
export async function buildAndroid(
  projectRoot: string,
  profile: BuildProfile,
  profileEnv: Readonly<Record<string, string>>,
  artifactPath: string,
  version?: ReleaseVersion,
): Promise<void> {
  if (await needsPrebuild(projectRoot)) {
    const expoCli = findExpoCli(projectRoot);
    if (!expoCli) throw new CliError('The dependencies of the project are not installed.');
    logger.info('Generating the android folder...');
    await runStep(
      createPrebuildCommand(projectRoot, expoCli, profile, profileEnv),
      'expo prebuild',
    );
  }

  const releaseEnv = version && (await prepareRelease(projectRoot, version));

  logger.info('\nBuilding with Gradle. The first time takes several minutes...');
  await runStep(
    createGradleCommand(projectRoot, profile, profileEnv, releaseEnv),
    'The Gradle build',
  );

  const { outputDir, extension } = ANDROID_VARIANTS[profile];
  const outputs = path.join(projectRoot, 'android', 'app', 'build', 'outputs', outputDir);
  const artifact = path.join(outputs, pickArtifact(await listFiles(outputs), extension, outputs));
  // Copied because prebuild deletes android/ and the next build overwrites it.
  await mkdir(path.dirname(artifactPath), { recursive: true });
  await copyFile(artifact, artifactPath);
}

/**
 * Whether android/ has to be generated before building.
 *
 * Prebuild deletes the folder and creates it again, so it must never touch one
 * with the user's own changes. The rule is the same one EAS uses: a folder that
 * Git ignores is generated, and any other belongs to the user.
 */
export async function needsPrebuild(projectRoot: string): Promise<boolean> {
  try {
    await access(path.join(projectRoot, 'android'));
  } catch {
    return true;
  }
  const { exitCode } = await captureCommand({
    file: 'git',
    args: ['check-ignore', '--quiet', 'android'],
    cwd: projectRoot,
  });
  // 1 means not ignored. Other codes mean that Git or the repository is missing:
  // without proof that the folder is generated, it is left alone.
  return exitCode === 0;
}

/** Writes the Gradle script for a store build. Returns the variables it reads. */
async function prepareRelease(
  projectRoot: string,
  version: ReleaseVersion,
): Promise<Record<string, string>> {
  const keystore = readKeystore(await loadSigningEnv(projectRoot, process.env), projectRoot);
  // Never continue without it: the build would be signed with the debug key.
  if ('missing' in keystore) {
    throw new CliError(`Missing data to sign the build: ${keystore.missing.join(', ')}`);
  }
  const script = path.join(projectRoot, 'android', RELEASE_SCRIPT_PATH);
  await mkdir(path.dirname(script), { recursive: true });
  await writeFile(script, RELEASE_INIT_SCRIPT);
  return { ...keystore.env, ...createVersionEnv(version) };
}

async function runStep(command: Command, name: string): Promise<void> {
  const exitCode = await runInteractive(command);
  if (exitCode !== 0) {
    throw new CliError(
      `${name} failed (exit code ${String(exitCode)}). The output above has the details.`,
    );
  }
}

async function listFiles(directory: string): Promise<string[]> {
  return readdir(directory).catch(() => []);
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
      : `Gradle finished without errors, but there is no ${extension} in ${directory}`,
  );
}
