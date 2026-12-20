/**
 * Commands that make up an iOS build. They are pure functions, like the ones for
 * Android, so the tests cover them on any system.
 */
import path from 'node:path';

import type { BuildProfile, Target } from '../config/types.js';
import type { Command } from '../utils/process.js';
import type { ReleaseVersion } from '../version/app-json.js';
import { buildEnv, type Env } from './commands.js';

/** A simulator or a physical device on which a build can be installed. */
export interface IosDevice {
  udid: string;
  name: string;
  kind: Target;
}

/** Folder for everything that Xcode produces, relative to ios/. Git already ignores build/. */
const IOS_BUILD_DIR = 'build/expo-local-build';
const ARCHIVE_PATH = `${IOS_BUILD_DIR}/App.xcarchive`;
export const EXPORT_DIR = `${IOS_BUILD_DIR}/export`;
export const EXPORT_OPTIONS_PATH = `${IOS_BUILD_DIR}/ExportOptions.plist`;

/** The debug configuration loads the JavaScript from the development server. */
const configurationOf = (profile: BuildProfile): 'Debug' | 'Release' =>
  profile === 'development' ? 'Debug' : 'Release';

/** Folder where Xcode leaves the app of a build that is not for a store. */
export function productsDir(profile: BuildProfile, target: Target): string {
  const sdk = target === 'emulator' ? 'iphonesimulator' : 'iphoneos';
  return `${IOS_BUILD_DIR}/Build/Products/${configurationOf(profile)}-${sdk}`;
}

/**
 * Lets Xcode create the certificates and profiles that are missing, with the Apple
 * account that the user added to it. The CLI never handles those credentials.
 */
const AUTOMATIC_SIGNING = '-allowProvisioningUpdates';

/** Installs the native dependencies. It is needed after any change in them. */
export function createPodInstallCommand(
  projectRoot: string,
  profile: BuildProfile,
  profileEnv: Env,
): Command {
  return {
    file: 'pod',
    args: ['install'],
    cwd: path.join(projectRoot, 'ios'),
    env: buildEnv(profile, profileEnv),
  };
}

/** Builds the app for one simulator or device. */
export function createXcodeBuildCommand(
  projectRoot: string,
  scheme: string,
  profile: BuildProfile,
  profileEnv: Env,
  device: IosDevice,
): Command {
  return xcodebuild(projectRoot, profile, profileEnv, [
    ...projectArgs(scheme, profile),
    // Naming the device, instead of building for any, is what allows Xcode to
    // register a new one in the Apple account. Without that, the device rejects the app.
    ...['-destination', `id=${device.udid}`],
    ...(device.kind === 'device'
      ? [AUTOMATIC_SIGNING, '-allowProvisioningDeviceRegistration']
      : []),
    'build',
  ]);
}

/** First half of a store build: compiles the app into an archive. */
export function createArchiveCommand(
  projectRoot: string,
  scheme: string,
  profileEnv: Env,
  version: ReleaseVersion,
): Command {
  return xcodebuild(projectRoot, 'production', profileEnv, [
    ...projectArgs(scheme, 'production'),
    ...['-destination', 'generic/platform=iOS'],
    ...['-archivePath', ARCHIVE_PATH],
    AUTOMATIC_SIGNING,
    'archive',
    // For an ios/ folder of the user. In a generated one, prebuild writes the version.
    `MARKETING_VERSION=${version.name}`,
    `CURRENT_PROJECT_VERSION=${String(version.buildNumber)}`,
  ]);
}

/** Second half: signs the archive for the App Store and packs it as an .ipa. */
export function createExportCommand(projectRoot: string, profileEnv: Env): Command {
  return xcodebuild(projectRoot, 'production', profileEnv, [
    '-exportArchive',
    ...['-archivePath', ARCHIVE_PATH],
    ...['-exportPath', EXPORT_DIR],
    ...['-exportOptionsPlist', EXPORT_OPTIONS_PATH],
    AUTOMATIC_SIGNING,
  ]);
}

/**
 * Options of the export.
 *
 * Without the last one, Xcode may change the build number on its own, and app.json
 * would no longer match what is in the store.
 */
export const EXPORT_OPTIONS = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key>
  <string>app-store-connect</string>
  <key>signingStyle</key>
  <string>automatic</string>
  <key>manageAppVersionAndBuildNumber</key>
  <false/>
</dict>
</plist>
`;

/** Prints the version inside the archive in two lines: the visible one and the build number. */
export function createArchiveVersionCommand(projectRoot: string): Command {
  return {
    file: '/usr/libexec/PlistBuddy',
    args: [
      ...['-c', 'Print :ApplicationProperties:CFBundleShortVersionString'],
      ...['-c', 'Print :ApplicationProperties:CFBundleVersion'],
      `${ARCHIVE_PATH}/Info.plist`,
    ],
    cwd: path.join(projectRoot, 'ios'),
  };
}

const projectArgs = (scheme: string, profile: BuildProfile): string[] => [
  // CocoaPods creates the workspace with the name of the project, and the template
  // of Expo uses that same name for the scheme.
  ...['-workspace', `${scheme}.xcworkspace`],
  ...['-scheme', scheme],
  ...['-configuration', configurationOf(profile)],
  ...['-derivedDataPath', IOS_BUILD_DIR],
  // Only the editor of Xcode uses this index, and creating it takes time.
  'COMPILER_INDEX_STORE_ENABLE=NO',
];

function xcodebuild(
  projectRoot: string,
  profile: BuildProfile,
  profileEnv: Env,
  args: readonly string[],
): Command {
  return {
    file: 'xcodebuild',
    // Without -quiet it prints thousands of lines, which hide the errors.
    args: ['-quiet', ...args],
    cwd: path.join(projectRoot, 'ios'),
    // Debug builds would otherwise open a terminal with a development server.
    env: { ...buildEnv(profile, profileEnv), RCT_NO_LAUNCH_PACKAGER: 'true' },
  };
}
