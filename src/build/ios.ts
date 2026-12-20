/**
 * iOS builds with Xcode.
 *
 * The iOS workflow tests it on a real Mac, except what needs an Apple account.
 *
 * TODO(iOS): check with an account the signature for a physical device and the
 * export of the .ipa.
 */
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { BuildProfile } from '../config/types.js';
import { CliError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { captureCommand } from '../utils/process.js';
import type { ReleaseVersion } from '../version/app-json.js';
import type { Env } from './commands.js';
import {
  createArchiveCommand,
  createArchiveVersionCommand,
  createExportCommand,
  createPodInstallCommand,
  createXcodeBuildCommand,
  EXPORT_DIR,
  EXPORT_OPTIONS,
  EXPORT_OPTIONS_PATH,
  type IosDevice,
  productsDir,
} from './ios-commands.js';
import { findArtifact, prepareNativeProject, runStep } from './native-project.js';

const BUILDING =
  '\nBuilding with Xcode. It takes several minutes and only shows warnings and errors...';

/** Builds the app for a simulator or a device and copies the .app to `artifactPath`. */
export async function buildIos(
  projectRoot: string,
  profile: BuildProfile,
  profileEnv: Env,
  artifactPath: string,
  device: IosDevice,
): Promise<void> {
  const scheme = await prepareProject(projectRoot, profile, profileEnv);
  logger.info(BUILDING);
  await runStep(
    createXcodeBuildCommand(projectRoot, scheme, profile, profileEnv, device),
    'The Xcode build',
  );
  const products = path.join(projectRoot, 'ios', productsDir(profile, device.kind));
  await copyArtifact(await findArtifact(products, '.app'), artifactPath);
}

/** Builds the app for the App Store and copies the .ipa to `artifactPath`. */
export async function buildIosForStore(
  projectRoot: string,
  profileEnv: Env,
  artifactPath: string,
  version: ReleaseVersion,
): Promise<void> {
  const scheme = await prepareProject(projectRoot, 'production', profileEnv);
  logger.info(BUILDING);
  await runStep(
    createArchiveCommand(projectRoot, scheme, profileEnv, version),
    'The Xcode archive',
  );
  const { stdout } = await captureCommand(createArchiveVersionCommand(projectRoot));
  assertArchiveVersion(stdout, version);

  const exportDir = path.join(projectRoot, 'ios', EXPORT_DIR);
  // An .ipa from a previous build could be taken for the new one.
  await rm(exportDir, { recursive: true, force: true });
  const optionsPath = path.join(projectRoot, 'ios', EXPORT_OPTIONS_PATH);
  await mkdir(path.dirname(optionsPath), { recursive: true });
  await writeFile(optionsPath, EXPORT_OPTIONS);
  await runStep(createExportCommand(projectRoot, profileEnv), 'The Xcode export');
  await copyArtifact(await findArtifact(exportDir, '.ipa'), artifactPath);
}

/** Leaves ios/ ready to build. Returns the name of the scheme. */
async function prepareProject(
  projectRoot: string,
  profile: BuildProfile,
  profileEnv: Env,
): Promise<string> {
  await prepareNativeProject(projectRoot, 'ios', profile, profileEnv);
  logger.info('\nInstalling the native dependencies with CocoaPods...');
  await runStep(createPodInstallCommand(projectRoot, profile, profileEnv), 'pod install');
  return findScheme(await readdir(path.join(projectRoot, 'ios')));
}

/** Finds the scheme through the workspace, which has the same name. */
export function findScheme(files: readonly string[]): string {
  const workspaces = files.filter((file) => file.endsWith('.xcworkspace'));
  const [workspace] = workspaces;
  if (workspaces.length === 1 && workspace) return path.basename(workspace, '.xcworkspace');
  throw new CliError(
    workspace
      ? `The ios folder has several workspaces, and there is no way to know which one to use: ${workspaces.join(', ')}`
      : 'The ios folder has no .xcworkspace, which CocoaPods should have created.',
  );
}

/**
 * Stops when the archive has another version than app.json. It happens when the
 * Info.plist of the user has fixed numbers, which the build settings cannot change.
 */
export function assertArchiveVersion(output: string, version: ReleaseVersion): void {
  const [name, buildNumber] = output.trim().split(/\r?\n/);
  if (name === version.name && buildNumber === String(version.buildNumber)) return;
  throw new CliError(
    `The app has version ${name ?? '?'} (${buildNumber ?? '?'}) instead of ${version.name} (${String(version.buildNumber)}).\n` +
      'In the Info.plist of your ios folder, set CFBundleShortVersionString to $(MARKETING_VERSION) and CFBundleVersion to $(CURRENT_PROJECT_VERSION).',
  );
}

async function copyArtifact(source: string, artifactPath: string): Promise<void> {
  await mkdir(path.dirname(artifactPath), { recursive: true });
  // An .app is a folder with links and a signature. ditto is the tool of macOS that
  // copies all of it without breaking the signature.
  const { exitCode, stderr } = await captureCommand({
    file: 'ditto',
    args: [source, artifactPath],
  });
  if (exitCode !== 0) {
    throw new CliError(`The build is in ${source}, but it could not be copied.\n${stderr.trim()}`);
  }
}
