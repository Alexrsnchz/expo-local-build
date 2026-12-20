/**
 * Commands that make up an Android build, and what iOS shares with them. They are
 * pure functions, separate from the execution, so the unit tests can cover every
 * case without building.
 */
import path from 'node:path';

import type { ExpoLocalBuildConfig } from '../config/schema.js';
import type { BuildProfile, BuildSelection, Platform } from '../config/types.js';
import type { Command } from '../utils/process.js';
import type { ReleaseVersion } from '../version/app-json.js';
import { RELEASE_SCRIPT_PATH } from './release-script.js';
import { nativeBuildDir, SHORT_PATHS_ARGS } from './short-paths.js';

/** What Gradle has to do for each profile, and where it leaves the result. */
export const ANDROID_VARIANTS: Record<
  BuildProfile,
  { task: string; outputDir: string; extension: '.apk' | '.aab' }
> = {
  // The debug variant loads the JavaScript from the development server.
  development: { task: ':app:assembleDebug', outputDir: 'apk/debug', extension: '.apk' },
  preview: { task: ':app:assembleRelease', outputDir: 'apk/release', extension: '.apk' },
  // Google Play only accepts new apps as .aab, which cannot be installed directly.
  production: { task: ':app:bundleRelease', outputDir: 'bundle/release', extension: '.aab' },
};

/** Environment variables, by name. */
export type Env = Readonly<Record<string, string>>;

/**
 * The variables of the profile, plus NODE_ENV, by which Expo chooses the .env
 * files. `expo run:android` sets the same values, so a project gets the same
 * variables with both.
 */
export const buildEnv = (profile: BuildProfile, profileEnv: Env): Env => ({
  ...profileEnv,
  NODE_ENV: profile === 'development' ? 'development' : 'production',
});

/** Generates android/ or ios/ from the app config, always from scratch. */
export function createPrebuildCommand(
  projectRoot: string,
  expoCli: string,
  platform: Platform,
  profile: BuildProfile,
  profileEnv: Env,
): Command {
  return {
    file: process.execPath,
    // --clean is the default since Expo 57. Before, Expo writes over the old folder, and
    // what was removed from the app config, such as a permission, stays in the app.
    // The checks already made sure that the dependencies are installed. On iOS, the
    // native ones have a step of their own.
    args: [expoCli, 'prebuild', '--platform', platform, '--clean', '--no-install'],
    cwd: projectRoot,
    // Expo 54 asks for confirmation when Git has uncommitted changes. There is nothing
    // to lose here, because the folder to delete is one that Git ignores.
    env: { ...buildEnv(profile, profileEnv), EXPO_NO_GIT_STATUS: '1' },
  };
}

/** Builds the app. `releaseEnv` is only for production: the keystore and the version. */
export function createGradleCommand(
  projectRoot: string,
  profile: BuildProfile,
  profileEnv: Env,
  releaseEnv: Env | undefined,
  hostOs: NodeJS.Platform = process.platform,
): Command {
  const onWindows = hostOs === 'win32';
  const args = [
    // By default Gradle keeps its process for the next builds, also of other projects,
    // and each one leaves less free memory of a kind that Expo limits to 512 MB. After
    // three to six builds, one fails with "Metaspace". A new process costs about 14 s.
    '--no-daemon',
    // Gradle does not know that the JavaScript depends on the environment. Without
    // this, a production build could reuse the JavaScript of a preview one, with its
    // variables. Debug builds do not contain JavaScript.
    ...(profile === 'development' ? [] : [':app:createBundleReleaseJsAndAssets', '--rerun']),
    ANDROID_VARIANTS[profile].task,
    ...(releaseEnv ? ['--init-script', RELEASE_SCRIPT_PATH] : []),
    ...(onWindows ? SHORT_PATHS_ARGS : []),
  ];
  return {
    // Node cannot launch a .bat by itself, it needs cmd.exe. Quoting for cmd.exe is
    // error prone, so every argument here must be a constant of this package.
    // On the other systems, sh avoids depending on the execute permission.
    ...(onWindows
      ? { file: 'cmd.exe', args: ['/d', '/s', '/c', '.\\gradlew.bat', ...args] }
      : { file: 'sh', args: ['./gradlew', ...args] }),
    cwd: path.join(projectRoot, 'android'),
    env: {
      ...buildEnv(profile, profileEnv),
      ...releaseEnv,
      ...(onWindows ? { EXPO_LOCAL_BUILD_NATIVE_DIR: nativeBuildDir(projectRoot) } : {}),
    },
  };
}

/**
 * Final path of a build. The time keeps it from replacing an older one. A store build
 * also shows its version, which is what tells one from another in the store.
 */
export function createArtifactPath(
  projectRoot: string,
  config: ExpoLocalBuildConfig,
  { profile, platform }: BuildSelection,
  now: Date,
  version?: ReleaseVersion,
): string {
  // The Swedish format is "2026-01-31 09:05:00": local time that sorts by name.
  // Windows does not allow colons in file names, and with hyphens the time would look
  // like more of the date, so it becomes "2026-01-31_09h05m00s".
  const timestamp = now.toLocaleString('sv-SE').replace(/ (\d+):(\d+):(\d+)$/, '_$1h$2m$3s');
  // The App Store takes an .ipa, and simulators only accept an .app.
  const iosExtension = profile === 'production' ? '.ipa' : '.app';
  const extension = platform === 'ios' ? iosExtension : ANDROID_VARIANTS[profile].extension;
  // The name of the version is free text, so it could have characters that are not
  // valid in a file name.
  const versionPart = version
    ? `_v${version.name.replace(/[^\w.-]+/g, '-')}_build${String(version.buildNumber)}`
    : '';
  const name = `${profile}-${platform}${versionPart}_${timestamp}${extension}`;
  return path.resolve(projectRoot, config.outputDir, name);
}
