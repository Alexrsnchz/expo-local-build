import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { BuildProfile } from '../config/types.js';
import { CliError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import type { ReleaseVersion } from '../version/app-json.js';
import { ANDROID_VARIANTS, createGradleCommand, type Env } from './commands.js';
import { findArtifact, prepareNativeProject, runStep } from './native-project.js';
import { createVersionEnv, RELEASE_INIT_SCRIPT, RELEASE_SCRIPT_PATH } from './release-script.js';
import { withShortPaths } from './short-paths.js';
import { loadSigningEnv, readKeystore } from './signing.js';

/**
 * Builds the app with Gradle on this machine and copies the result to `artifactPath`.
 * A version means that the build goes to a store, so it is signed for that.
 */
export async function buildAndroid(
  projectRoot: string,
  profile: BuildProfile,
  profileEnv: Env,
  artifactPath: string,
  version?: ReleaseVersion,
): Promise<void> {
  await prepareNativeProject(projectRoot, 'android', profile, profileEnv);

  const releaseEnv = version && (await prepareRelease(projectRoot, version));

  logger.info('\nBuilding with Gradle. The first time takes several minutes...');
  await withShortPaths(projectRoot, () =>
    runStep(createGradleCommand(projectRoot, profile, profileEnv, releaseEnv), 'The Gradle build'),
  );

  const { outputDir, extension } = ANDROID_VARIANTS[profile];
  const outputs = path.join(projectRoot, 'android', 'app', 'build', 'outputs', outputDir);
  const artifact = await findArtifact(outputs, extension);
  // Copied because prebuild deletes android/ and the next build overwrites it.
  await mkdir(path.dirname(artifactPath), { recursive: true });
  await copyFile(artifact, artifactPath);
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
