/**
 * Real iOS build with the package installed in a real app, for a Mac.
 *
 * Usage: node tests/e2e/ios.ts <profile> <app folder> <output folder>
 *
 * It is not part of `pnpm test`, because it takes minutes. The workflow in
 * .github/workflows/ios.yml prepares the app and runs it.
 */
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';

const [profile = '', appFolder = '', outputFolder = ''] = process.argv.slice(2);
const inApp = (...parts: string[]) => path.join(appFolder, ...parts);

const BUNDLE_ID = 'com.example.elbtest';
const MARKER = `marker-${profile}`;
const MARKER_PORT = 8099;
const METRO_PORT = 8081;
const VERSION = { name: '1.0.0', buildNumber: '41' };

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

interface AppJson {
  expo: { version: string; ios?: { bundleIdentifier?: string; buildNumber?: string } };
}
const readAppJson = () => JSON.parse(readFileSync(inApp('app.json'), 'utf8')) as AppJson;

function prepareApp(): void {
  const app = readAppJson();
  app.expo.version = VERSION.name;
  app.expo.ios = {
    ...app.expo.ios,
    bundleIdentifier: BUNDLE_ID,
    buildNumber: VERSION.buildNumber,
  };
  writeFileSync(inApp('app.json'), JSON.stringify(app, null, 2));
  writeFileSync(inApp('App.tsx'), APP);

  const env = { EXPO_PUBLIC_MARKER: MARKER };
  const settings = profile === 'production' ? { env } : { env, targets: ['emulator'] };
  const config = { platforms: ['ios'], profiles: { [profile]: settings } };
  writeFileSync(inApp('expo-local-build.config.json'), JSON.stringify(config, null, 2));
}

/** Everything the CLI printed, to show the end of it when a check fails. */
let cliOutput = '';

/** Runs the installed CLI and answers its questions. Returns the exit code and the output. */
async function runCli(env: Record<string, string>): Promise<{ code: number; output: string }> {
  const cli = inApp('node_modules', '@alexrsnchz', 'expo-local-build', 'dist', 'cli.js');
  // The CLI asks for a terminal, and there is none here. This makes it accept a pipe.
  const terminal =
    'data:text/javascript,process.stdin.isTTY=true;process.stdin.setRawMode=()=>process.stdin';
  const child = spawn(process.execPath, ['--import', terminal, cli], {
    cwd: appFolder,
    env: { ...process.env, ...env },
  });

  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', (chunk: string) => {
      output += chunk;
      process.stdout.write(chunk);
      // Only a question that waits for an answer shows the help for the arrows.
      if (!chunk.includes('navigate')) return;
      // The first option is always right, except to check that the version is raised.
      child.stdin.write(chunk.includes('Which version') ? '\u001B[B\r' : '\r');
    });
  }
  const [code] = (await once(child, 'exit')) as [number | null];
  // Tools of Xcode that stay in the background can keep the pipes open.
  await Promise.race([once(child, 'close'), sleep(5000)]);
  cliOutput = stripVTControlCharacters(output);
  return { code: code ?? 1, output: cliOutput };
}

function check(condition: boolean, message: string): void {
  if (!condition) throw new Error(`This is not true: ${message}`);
  console.log(`✔ ${message}`);
}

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

async function startMetro(): Promise<void> {
  const cli = inApp('node_modules', 'expo', 'bin', 'cli');
  spawn(process.execPath, [cli, 'start', '--port', String(METRO_PORT)], {
    cwd: appFolder,
    stdio: 'inherit',
    // In development the variables come from the server, as BUILDS.md explains.
    env: { ...process.env, CI: '1', EXPO_PUBLIC_MARKER: MARKER },
  });
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const status = await fetch(`http://localhost:${String(METRO_PORT)}/status`).catch(() => null);
    if (status?.ok) return;
    await sleep(1000);
  }
  throw new Error('The development server did not start');
}

/** development and preview: the app has to be installed and work. */
async function testInstalledApp(): Promise<void> {
  const { code, output } = await runCli({});
  check(code === 0, `the CLI finished without errors (exit code ${String(code)})`);
  check(output.includes('Installed on'), 'the CLI installed the app');
  check(
    readdirSync(inApp('builds')).some((file) => file.endsWith('.app')),
    'the .app is in builds/',
  );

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

let exitCode = 0;
try {
  prepareApp();
  await (profile === 'production' ? testStoreBuild() : testInstalledApp());
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  const lastLines = cliOutput.trimEnd().split('\n').slice(-25).join('\n');
  // GitHub shows this on the page of the run, above the full log. It has to be a
  // single line, with the line breaks written as %0A.
  const text = `${message}\n\n${lastLines}`.replaceAll('%', '%25').replace(/\r?\n/g, '%0A');
  console.log(`::error title=iOS ${profile}::${text}`);
  exitCode = 1;
}
// Metro and the tools of Xcode would otherwise keep this process waiting.
process.exit(exitCode);
