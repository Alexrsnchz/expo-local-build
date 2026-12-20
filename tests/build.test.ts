import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  createArtifactPath,
  createGradleCommand,
  createPrebuildCommand,
} from '../src/build/commands.js';
import { needsPrebuild, pickArtifact } from '../src/build/native-project.js';
import {
  createVersionEnv,
  RELEASE_INIT_SCRIPT,
  RELEASE_SCRIPT_PATH,
} from '../src/build/release-script.js';
import { nativeBuildDir, SHORT_PATHS_ARGS, withShortPaths } from '../src/build/short-paths.js';
import { KEYSTORE_FILE_NAME, loadSigningEnv, readKeystore } from '../src/build/signing.js';
import { parseConfig } from '../src/config/load.js';

const config = parseConfig('{ "profiles": { "production": {} } }');

/** Forces the JavaScript to be bundled again, since its variables may have changed. */
const FRESH_BUNDLE = [':app:createBundleReleaseJsAndAssets', '--rerun'];

describe('createGradleCommand', () => {
  it.each([
    ['development', [':app:assembleDebug'], 'development'],
    ['preview', [...FRESH_BUNDLE, ':app:assembleRelease'], 'production'],
  ] as const)('%s runs %s', (profile, tasks, nodeEnv) => {
    expect(createGradleCommand('/app', profile, { API: 'x' }, undefined, 'linux')).toEqual({
      file: 'sh',
      args: ['./gradlew', '--no-daemon', ...tasks],
      cwd: path.join('/app', 'android'),
      env: { API: 'x', NODE_ENV: nodeEnv },
    });
  });

  it('goes through cmd.exe on Windows', () => {
    const { file, args, env } = createGradleCommand(
      'C:\\dev\\a & b',
      'preview',
      { API: 'a & b' },
      undefined,
      'win32',
    );
    expect(file).toBe('cmd.exe');
    // Nothing that depends on the user may reach the command line of cmd.exe.
    expect(args).toEqual([
      '/d',
      '/s',
      '/c',
      '.\\gradlew.bat',
      '--no-daemon',
      ...FRESH_BUNDLE,
      ':app:assembleRelease',
      ...SHORT_PATHS_ARGS,
    ]);
    expect(env?.EXPO_LOCAL_BUILD_NATIVE_DIR).toBe(nativeBuildDir('C:\\dev\\a & b'));
  });

  it('signs production without showing the secrets in the arguments', () => {
    const command = createGradleCommand('/app', 'production', {}, { SECRET: 'abc' }, 'linux');
    expect(command.args).toEqual([
      './gradlew',
      '--no-daemon',
      ...FRESH_BUNDLE,
      ...[':app:bundleRelease', '--init-script', RELEASE_SCRIPT_PATH],
    ]);
    expect(command.env).toEqual({ NODE_ENV: 'production', SECRET: 'abc' });
  });
});

describe('createPrebuildCommand', () => {
  it('runs the Expo CLI of the project with Node', () => {
    expect(createPrebuildCommand('/app', '/app/cli', 'android', 'preview', { API: 'x' })).toEqual({
      file: process.execPath,
      args: ['/app/cli', 'prebuild', '--platform', 'android', '--clean', '--no-install'],
      cwd: '/app',
      env: { API: 'x', NODE_ENV: 'production', EXPO_NO_GIT_STATUS: '1' },
    });
  });
});

describe('withShortPaths', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'elb-'));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
    await rm(nativeBuildDir(root), { recursive: true, force: true });
  });

  const script = () => path.join(root, 'android', SHORT_PATHS_ARGS[1]);
  /** A build that leaves native files, as Gradle does. */
  const build = async () => {
    expect(existsSync(script())).toBe(true);
    expect(existsSync(nativeBuildDir(root))).toBe(false);
    await mkdir(path.join(nativeBuildDir(root), '0'), { recursive: true });
  };

  it('writes the script and deletes the native files at the end', async () => {
    await mkdir(nativeBuildDir(root));
    await withShortPaths(root, build, 'win32');
    expect(existsSync(nativeBuildDir(root))).toBe(false);
  });

  it('also deletes them when the build fails, and keeps its error', async () => {
    const failure = async () => {
      await build();
      throw new Error('Gradle failed');
    };
    await expect(withShortPaths(root, failure, 'win32')).rejects.toThrow('Gradle failed');
    expect(existsSync(nativeBuildDir(root))).toBe(false);
  });

  it('only runs the build on other systems', async () => {
    await withShortPaths(root, () => Promise.resolve(), 'linux');
    expect(existsSync(script())).toBe(false);
  });

  it.each([
    ['a normal user', 'C:\\Users\\Alex', /^C:\\Users\\Alex\\\.elb-[0-9a-f]{4}$/],
    ['the longest name', `C:\\Users\\${'a'.repeat(20)}`, /^C:\\Users\\a{20}\\\.elb-/],
    ['accents', 'C:\\Users\\José', /^C:\\ProgramData\\\.elb-/],
    ['spaces', 'C:\\Users\\Ana Ruiz', /^C:\\ProgramData\\\.elb-/],
    ['a very long folder', `C:\\Users\\${'a'.repeat(21)}`, /^C:\\ProgramData\\\.elb-/],
    ['a network folder', '\\\\server\\ana', /^C:\\ProgramData\\\.elb-/],
  ])('uses a folder that works with %s', (_case, homeDir, expected) => {
    const folder = nativeBuildDir('C:\\dev\\app', homeDir, 'C:\\ProgramData');
    expect(folder).toMatch(expected);
    // 42 is the longest folder in which CMake can shorten every name, and the number of
    // the module takes up to three of them.
    expect(folder.length + 3).toBeLessThanOrEqual(42);
  });

  it('gives each project its own folder', () => {
    expect(nativeBuildDir('C:\\dev\\a')).not.toBe(nativeBuildDir('C:\\dev\\b'));
  });
});

describe('createArtifactPath', () => {
  it.each([
    [{ profile: 'preview', platform: 'android', target: 'device' }, 'preview-android', '.apk'],
    [{ profile: 'production', platform: 'android' }, 'production-android', '.aab'],
    [{ profile: 'preview', platform: 'ios', target: 'device' }, 'preview-ios', '.app'],
    [{ profile: 'production', platform: 'ios' }, 'production-ios', '.ipa'],
  ] as const)('names the file after the build and the local time', (selection, name, extension) => {
    const now = new Date(2026, 0, 31, 9, 5, 0);
    expect(createArtifactPath('/app', config, selection, now)).toBe(
      path.resolve(`/app/builds/${name}_2026-01-31_09h05m00s${extension}`),
    );
  });
});

describe('createArtifactPath with a version', () => {
  const fileName = (version: string) =>
    path.basename(
      createArtifactPath(
        '/app',
        config,
        { profile: 'production', platform: 'android' },
        new Date(2026, 0, 31, 9, 5, 0),
        { name: version, buildNumber: 42 },
      ),
    );

  it('shows the version and the build number', () => {
    expect(fileName('1.2.0')).toBe('production-android_v1.2.0_build42_2026-01-31_09h05m00s.aab');
  });

  it('never leaves the folder nor uses characters that Windows rejects', () => {
    expect(fileName('../1.0: "beta"/2')).toBe(
      'production-android_v..-1.0-beta-2_build42_2026-01-31_09h05m00s.aab',
    );
  });
});

describe('pickArtifact', () => {
  it('finds the app among the other files of Gradle', () => {
    expect(pickArtifact(['output-metadata.json', 'app.apk'], '.apk', 'out')).toBe('app.apk');
  });

  it('does not guess', () => {
    expect(() => pickArtifact([], '.apk', 'out')).toThrow('no .apk in out');
    expect(() => pickArtifact(['a.apk', 'b.apk'], '.apk', 'out')).toThrow('a.apk, b.apk');
  });
});

// Prebuild deletes android/, so a mistake here would destroy work of the user.
describe('needsPrebuild', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'elb-'));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('generates android/ when it does not exist', async () => {
    expect(await needsPrebuild(root, 'android')).toBe(true);
  });

  it('regenerates android/ only when Git ignores it', async () => {
    execFileSync('git', ['init', '--quiet'], { cwd: root });
    await mkdir(path.join(root, 'android'));
    expect(await needsPrebuild(root, 'android')).toBe(false);
    await writeFile(path.join(root, '.gitignore'), '/android\n');
    expect(await needsPrebuild(root, 'android')).toBe(true);
  });

  it('leaves android/ alone outside a Git repository', async () => {
    await mkdir(path.join(root, 'android'));
    expect(await needsPrebuild(root, 'android')).toBe(false);
  });
});

describe('loadSigningEnv', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'elb-'));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it('uses only the environment when the project has no keystore file', async () => {
    expect(await loadSigningEnv(root, { A: '1' })).toEqual({ A: '1' });
  });

  it('prefers the file of the project and keeps the rest of the environment', async () => {
    // Saved by a Windows editor: byte order mark, CRLF and a path with backslashes.
    const text = "\uFEFFANDROID_KEY_ALIAS=mine\r\nPATH_=C:\\new\\a.jks\r\nPASS='a#b'\r\n";
    await writeFile(path.join(root, KEYSTORE_FILE_NAME), text);
    expect(await loadSigningEnv(root, { ANDROID_KEY_ALIAS: 'other', A: '1' })).toEqual({
      ANDROID_KEY_ALIAS: 'mine',
      PATH_: 'C:\\new\\a.jks',
      PASS: 'a#b',
      A: '1',
    });
  });
});

describe('readKeystore', () => {
  const env = {
    ANDROID_KEYSTORE_PATH: 'keys/upload.jks',
    ANDROID_KEYSTORE_PASSWORD: 'store',
    ANDROID_KEY_ALIAS: 'upload',
  };

  it('resolves the path and reuses the password for the key', () => {
    const file = path.resolve('/app/keys/upload.jks');
    expect(readKeystore(env, '/app')).toEqual({
      file,
      alias: 'upload',
      env: { ...env, ANDROID_KEYSTORE_PATH: file, ANDROID_KEY_PASSWORD: 'store' },
    });
  });

  it('keeps a different password for the key', () => {
    expect(readKeystore({ ...env, ANDROID_KEY_PASSWORD: 'key' }, '/app')).toMatchObject({
      env: { ANDROID_KEY_PASSWORD: 'key' },
    });
  });

  it('names the variables that are missing or empty', () => {
    expect(readKeystore({ ANDROID_KEY_ALIAS: 'a', ANDROID_KEYSTORE_PATH: '' }, '/app')).toEqual({
      missing: ['ANDROID_KEYSTORE_PATH', 'ANDROID_KEYSTORE_PASSWORD'],
    });
  });

  it('passes to Gradle exactly the variables that the script reads', () => {
    const read = [...RELEASE_INIT_SCRIPT.matchAll(/env\['(\w+)'\]/g)].map(([, name]) => name);
    const keystore = readKeystore(env, '/app');
    if (!('env' in keystore)) throw new Error('The keystore data is complete');
    const version = createVersionEnv({ name: '1.0.0', buildNumber: 1 });
    expect(Object.keys({ ...keystore.env, ...version }).sort()).toEqual(read.sort());
  });
});
