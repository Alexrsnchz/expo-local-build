/**
 * Real iOS build with the package installed in a real app, for a Mac.
 *
 * Usage: node tests/e2e/ios.ts <profile> <app folder> <output folder>
 *
 * The workflow in .github/workflows/ios.yml prepares the app and runs it.
 */
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';

import {
  check,
  findBuild,
  MARKER,
  METRO_PORT,
  outputFolder,
  prepareApp,
  profile,
  readAppJson,
  runCli,
  runTest,
  startMetro,
  VERSION,
} from './shared.ts';

const BUNDLE_ID = 'com.example.elbtest';
const MARKER_PORT = 8099;

/** The app tells this script that its JavaScript runs, and with which variables. */
const APP = `import { useEffect } from 'react';
import { Text, View } from 'react-native';

export default function App() {
  useEffect(() => {
    const timer = setInterval(() => {
      fetch('http://localhost:${String(MARKER_PORT)}/' + process.env.EXPO_PUBLIC_MARKER).catch(() => {});
    }, 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <Text>{process.env.EXPO_PUBLIC_MARKER}</Text>
    </View>
  );
}
`;

/** Waits until the app makes its request. Returns the variable that it contains. */
async function waitForApp(): Promise<string> {
  const server = createServer();
  server.listen(MARKER_PORT);
  try {
    const signal = AbortSignal.timeout(180_000);
    const [request, response] = (await once(server, 'request', { signal })) as [
      { url?: string },
      { end: () => void },
    ];
    response.end();
    return (request.url ?? '').slice(1);
  } catch {
    return 'nothing, the app did not start its JavaScript in 3 minutes';
  } finally {
    server.close();
  }
}

/** development and preview: the app has to be installed and work. */
async function testInstalledApp(): Promise<void> {
  const { code, output } = await runCli();
  check(code === 0, `the CLI finished without errors (exit code ${String(code)})`);
  check(output.includes('Installed on'), 'the CLI installed the app');
  findBuild('.app');

  const launch = ['simctl', 'launch', 'booted', BUNDLE_ID];
  if (profile === 'development') {
    await startMetro();
    launch.push('--initialUrl', `http://localhost:${String(METRO_PORT)}`);
  }
  const request = waitForApp();
  execFileSync('xcrun', launch, { stdio: 'inherit' });
  const received = await request;
  const screenshot = path.join(outputFolder, `${profile}.png`);
  execFileSync('xcrun', ['simctl', 'io', 'booted', 'screenshot', screenshot], { stdio: 'inherit' });
  check(received === MARKER, `the app runs with the variables of its profile (${received})`);
}

/**
 * production: there is no Apple account here, so the signature is turned off and
 * the last step must fail. Everything before it is tested: the archive, its
 * version, and that app.json goes back to what it was.
 */
async function testStoreBuild(): Promise<void> {
  const settings = path.join(outputFolder, 'unsigned.xcconfig');
  writeFileSync(settings, 'CODE_SIGNING_ALLOWED = NO\nCODE_SIGNING_REQUIRED = NO\n');
  const { output } = await runCli({ XCODE_XCCONFIG_FILE: settings });
  check(output.includes('Building version 1.0.1 (42)'), 'the CLI raised the version');
  // Reaching the export means that the CLI found that same version in the archive.
  check(
    output.includes('The Xcode export failed'),
    'the archive is right, and only the signature is missing',
  );
  const { version, ios } = readAppJson().expo;
  check(
    version === VERSION.name && ios?.buildNumber === VERSION.buildNumber,
    'app.json has the previous version again',
  );
}

await runTest('iOS', async () => {
  const fields = { bundleIdentifier: BUNDLE_ID, buildNumber: VERSION.buildNumber };
  prepareApp('ios', fields, APP, 'emulator');
  await (profile === 'production' ? testStoreBuild() : testInstalledApp());
});
