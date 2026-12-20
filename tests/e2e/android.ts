/**
 * Real Android build with the package installed in a real app.
 *
 * Usage: node tests/e2e/android.ts <profile> <app folder> <output folder> [emulator]
 *
 * With the serial of a running emulator, such as emulator-5554, the CLI installs the
 * app there and this script opens it. Without it, the CLI only creates the file.
 * The workflow in .github/workflows/android.yml prepares everything.
 */
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import {
  check,
  findBuild,
  inApp,
  MARKER,
  METRO_PORT,
  outputFolder,
  prepareApp,
  profile,
  runCli,
  runTest,
  startMetro,
  VERSION,
} from './shared.ts';

const emulator = process.argv[5];

const PACKAGE = 'com.example.elbtest';
/** Name written in the certificate of the keystore, to recognize the signature. */
const KEY_OWNER = 'CN=Test of expo-local-build';

/**
 * The app writes its variable in the log of Android, which adb can read. It uses two of
 * the usual native libraries, so it also shows that they reach the app and load.
 */
const APP = `import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { FadeIn } from 'react-native-reanimated';

export default function App() {
  useEffect(() => {
    const timer = setInterval(() => console.log('running with ' + process.env.EXPO_PUBLIC_MARKER), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <GestureHandlerRootView style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.Text entering={FadeIn}>{process.env.EXPO_PUBLIC_MARKER}</Animated.Text>
    </GestureHandlerRootView>
  );
}
`;

const jdkTool = (name: string) => path.join(process.env.JAVA_HOME ?? '', 'bin', name);

/** Runs adb. It always names the emulator, so it can never reach a connected phone. */
function adb(...args: string[]): Buffer {
  const file = path.join(process.env.ANDROID_HOME ?? '', 'platform-tools', 'adb');
  return execFileSync(file, ['-s', emulator ?? '', ...args], { maxBuffer: 64 * 1024 * 1024 });
}

/** Reads a file from inside the .apk or the .aab, which are .zip files. */
function readFromBuild(build: string, file: string): string {
  execFileSync(jdkTool('jar'), ['--extract', '--file', build, file], { cwd: outputFolder });
  // They are binary files. This keeps every byte, and the texts inside can be searched.
  return readFileSync(path.join(outputFolder, file), 'latin1');
}

/** Waits until the app writes in the log. Returns the variable that it contains. */
async function waitForApp(): Promise<string> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const log = adb('logcat', '-d', '-s', 'ReactNativeJS').toString();
    const marker = /running with (\S+)/.exec(log)?.[1];
    if (marker) return marker;
    await sleep(3000);
  }
  // The reason is usually here: a crash, or an error of the JavaScript.
  console.log(adb('logcat', '-d', '-t', '300', '*:E').toString());
  return 'nothing, the app did not start its JavaScript in 5 minutes';
}

/** development and preview with an emulator: the app has to be installed and work. */
async function testInstalledApp(): Promise<void> {
  const { code, output } = await runCli();
  check(code === 0, `the CLI finished without errors (exit code ${String(code)})`);
  findBuild('.apk');
  check(output.includes('Success'), 'the CLI installed the app');

  if (profile === 'development') {
    await startMetro();
    // The emulator reaches the server as if it were its own.
    adb('reverse', `tcp:${String(METRO_PORT)}`, `tcp:${String(METRO_PORT)}`);
    // The same link that Expo opens, without the welcome screen of its menu.
    const server = encodeURIComponent(`http://localhost:${String(METRO_PORT)}`);
    const link = `exp+elbtest://?__expo_url=${server}&__expo_disable_onboarding=1`;
    adb('shell', `am start -W -a android.intent.action.VIEW -d '${link}'`);
  } else {
    adb('shell', `am start -W -n ${PACKAGE}/.MainActivity`);
  }

  const received = await waitForApp();
  writeFileSync(path.join(outputFolder, `${profile}.png`), adb('exec-out', 'screencap', '-p'));
  check(received === MARKER, `the app runs with the variables of its profile (${received})`);
}

/** development and preview without an emulator: the .apk has to be ready to send. */
async function testFile(): Promise<void> {
  const { code, output } = await runCli();
  check(code === 0, `the CLI finished without errors (exit code ${String(code)})`);
  check(output.includes('Copy that file to the phone'), 'the CLI says what to do with the .apk');
  const build = findBuild('.apk');
  // A development build gets its JavaScript from the server, so it has no file for it.
  if (profile === 'development') return;
  check(
    readFromBuild(build, 'assets/index.android.bundle').includes(MARKER),
    'the .apk has the variables of its profile',
  );
}

/** production: the .aab has the next version and the signature, and app.json is right. */
async function testStoreBuild(): Promise<void> {
  const password = randomUUID();
  const keystore = path.join(outputFolder, 'upload.jks');
  execFileSync(jdkTool('keytool'), [
    ...['-genkeypair', '-storetype', 'PKCS12', '-keystore', keystore, '-alias', password],
    ...['-keyalg', 'RSA', '-keysize', '2048', '-validity', '30'],
    ...['-storepass', password, '-dname', KEY_OWNER],
  ]);
  const before = readFileSync(inApp('app.json'), 'utf8');

  const { code, output } = await runCli({
    ANDROID_KEYSTORE_PATH: keystore,
    ANDROID_KEYSTORE_PASSWORD: password,
    ANDROID_KEY_ALIAS: password,
  });
  check(code === 0, `the CLI finished without errors (exit code ${String(code)})`);
  check(output.includes('Building version 1.0.1 (42)'), 'the CLI raised the version');

  const build = findBuild('.aab');
  // In this format, the name of each attribute is followed by a mark, the length of the
  // value and the value.
  const manifest = readFromBuild(build, 'base/manifest/AndroidManifest.xml');
  check(
    manifest.includes('versionName\u001A\u00051.0.1') &&
      manifest.includes('versionCode\u001A\u000242'),
    'the .aab has that same version',
  );
  const certificate = execFileSync(jdkTool('keytool'), ['-printcert', '-jarfile', build]);
  check(certificate.includes(KEY_OWNER), 'the .aab is signed with the keystore of the app');
  check(
    readFileSync(inApp('app.json'), 'utf8') ===
      before.replace(VERSION.name, '1.0.1').replace(VERSION.buildNumber, '42'),
    'app.json has the new version, and nothing else has changed',
  );
}

await runTest('Android', async () => {
  const fields = { package: PACKAGE, versionCode: Number(VERSION.buildNumber) };
  prepareApp('android', fields, APP, emulator ? 'emulator' : 'device');
  if (profile === 'production') await testStoreBuild();
  else await (emulator ? testInstalledApp() : testFile());
});
