/** Checks for the programs that a build needs on this machine. */
import path from 'node:path';

import { resolveAdb, resolveJdkTool } from '../utils/tools.js';
import type { Check, CheckContext } from './types.js';

/** Oldest major version in "engines" of package.json, which npm does not enforce. */
const MIN_NODE_MAJOR = 22;
/** Version that React Native asks for. */
const JAVA_MAJOR = 17;

const onAndroid = ({ selection }: CheckContext): boolean => selection.platform === 'android';

export const iosHostCheck: Check = {
  name: 'macOS',
  appliesTo: ({ selection }) => selection.platform === 'ios',
  run: ({ hostOs }) =>
    Promise.resolve(
      hostOs === 'darwin'
        ? { status: 'ok' }
        : {
            status: 'error',
            problem: 'iOS builds can only run on macOS.',
            fix: 'run this command on a Mac with Xcode installed.',
          },
    ),
};

/** On other systems, the check above already says that the build is impossible. */
const onIosHost = ({ selection, hostOs }: CheckContext): boolean =>
  selection.platform === 'ios' && hostOs === 'darwin';

export const xcodeCheck: Check = {
  name: 'Xcode',
  appliesTo: onIosHost,
  async run({ run }) {
    // It also fails when only the command line tools are installed, which cannot
    // build apps.
    const { exitCode } = await run({ file: 'xcodebuild', args: ['-version'] });
    if (exitCode === 0) return { status: 'ok' };
    return {
      status: 'error',
      problem: 'Xcode is not installed, or it is not the active one.',
      fix: 'install it from the App Store and open it once. If it is already installed, run: sudo xcode-select -s /Applications/Xcode.app',
    };
  },
};

export const cocoapodsCheck: Check = {
  name: 'CocoaPods',
  appliesTo: onIosHost,
  async run({ run }) {
    const { exitCode } = await run({ file: 'pod', args: ['--version'] });
    if (exitCode === 0) return { status: 'ok' };
    return {
      status: 'error',
      problem: 'CocoaPods does not work. It installs the native dependencies of iOS.',
      fix: 'run: brew install cocoapods',
    };
  },
};

export const nodeCheck: Check = {
  name: 'Node.js',
  appliesTo: () => true,
  run: ({ nodeVersion }) =>
    Promise.resolve(
      Number.parseInt(nodeVersion) >= MIN_NODE_MAJOR
        ? { status: 'ok' }
        : {
            status: 'error',
            problem: `Node.js ${nodeVersion} is too old.`,
            fix: 'install the current LTS version from https://nodejs.org.',
          },
    ),
};

const JAVA_FIXES: Partial<Record<NodeJS.Platform, string>> = {
  win32: 'run: winget install Microsoft.OpenJDK.17',
  darwin: 'run: brew install --cask zulu@17',
};

export const javaCheck: Check = {
  name: 'Java (JDK)',
  appliesTo: onAndroid,
  async run({ env, hostOs, run }) {
    // javac and not java: a runtime without the compiler cannot build Android.
    const file = resolveJdkTool('javac', env, hostOs);
    const { stdout, stderr } = await run({ file, args: ['-version'] });
    // Java 8 prints to stderr, newer versions to stdout.
    const version = /^javac (\d+)\S*/m.exec(`${stdout}\n${stderr}`);
    if (version && Number(version[1]) >= JAVA_MAJOR) return { status: 'ok' };

    const fix =
      JAVA_FIXES[hostOs] ?? `install JDK ${String(JAVA_MAJOR)} with your package manager.`;
    // A wrong JAVA_HOME hides a good JDK in the PATH, for us and for Gradle.
    const hint = env.JAVA_HOME ? ` Then point JAVA_HOME to it (now it is ${env.JAVA_HOME}).` : '';
    return {
      status: 'error',
      problem: version
        ? `The JDK is too old (${version[0]}); version ${String(JAVA_MAJOR)} is needed.`
        : `A JDK was not found (tried "${file}").`,
      fix: `${fix}${hint}`,
    };
  },
};

/** Commands that set ANDROID_HOME to the folder where Android Studio puts the SDK. */
const ANDROID_HOME_FIXES: Partial<Record<NodeJS.Platform, string>> = {
  win32: 'in PowerShell run: setx ANDROID_HOME "$env:LOCALAPPDATA\\Android\\Sdk"',
  darwin: 'add to ~/.zprofile: export ANDROID_HOME="$HOME/Library/Android/sdk"',
  linux: 'add to ~/.profile: export ANDROID_HOME="$HOME/Android/Sdk"',
};

export const androidSdkCheck: Check = {
  name: 'Android SDK',
  appliesTo: onAndroid,
  async run({ env, hostOs, exists }) {
    if (!env.ANDROID_HOME) {
      const command = ANDROID_HOME_FIXES[hostOs] ?? 'set ANDROID_HOME to the folder of the SDK.';
      return {
        status: 'error',
        problem: 'ANDROID_HOME is not set.',
        fix: `install Android Studio, which includes the SDK. Then ${command}\n    Open a new terminal afterwards.`,
      };
    }
    if (await exists(env.ANDROID_HOME)) return { status: 'ok' };
    return {
      status: 'error',
      problem: `ANDROID_HOME points to a folder that does not exist: ${env.ANDROID_HOME}`,
      fix: 'correct ANDROID_HOME, or install the Android SDK there.',
    };
  },
};

export const androidLicensesCheck: Check = {
  name: 'Android SDK licenses',
  appliesTo: onAndroid,
  async run({ env, exists }) {
    if (!env.ANDROID_HOME || !(await exists(env.ANDROID_HOME))) {
      return { status: 'skipped', reason: 'needs the Android SDK' };
    }
    if (await exists(path.join(env.ANDROID_HOME, 'licenses', 'android-sdk-license'))) {
      return { status: 'ok' };
    }
    // Only a warning: a build that has every component already does not need them.
    return {
      status: 'warning',
      problem: 'The licenses are not accepted, so Gradle cannot download what it is missing.',
      fix: 'in the SDK Manager of Android Studio, install "Android SDK Command-line Tools (latest)". Then, in the folder cmdline-tools/latest/bin of the SDK, run: sdkmanager --licenses',
    };
  },
};

export const adbCheck: Check = {
  name: 'adb',
  // Only needed to install: not for a store, nor when the user installs the .apk.
  appliesTo: ({ selection }) =>
    selection.platform === 'android' &&
    selection.profile !== 'production' &&
    selection.target !== 'file',
  async run({ env, hostOs, run }) {
    const adb = resolveAdb(env, hostOs);
    const { exitCode } = await run({ file: adb, args: ['version'] });
    if (exitCode === 0) return { status: 'ok' };
    return {
      status: 'error',
      problem: `adb does not work (tried "${adb}"). It is needed to install the finished build.`,
      fix: 'in the SDK Manager of Android Studio, install "Android SDK Platform-Tools".',
    };
  },
};
