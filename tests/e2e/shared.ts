/**
 * What the real builds of Android and iOS have in common: they prepare an app, answer
 * the questions of the installed CLI and check the result.
 *
 * They are not part of `pnpm test`, because they take minutes. The workflows in
 * .github/workflows create the app and run them.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';

export const [profile = '', appFolder = '', outputFolder = ''] = process.argv.slice(2);
export const inApp = (...parts: string[]) => path.join(appFolder, ...parts);

/** Value of a variable of the profile. The app sends it back to show that it runs. */
export const MARKER = `marker-${profile}`;
export const METRO_PORT = 8081;
/** The version in app.json before the build. */
export const VERSION = { name: '1.0.0', buildNumber: '41' };

interface AppJson {
  expo: {
    version: string;
    android?: Record<string, unknown>;
    ios?: Record<string, unknown>;
  };
}
export const readAppJson = () => JSON.parse(readFileSync(inApp('app.json'), 'utf8')) as AppJson;

/** Writes the code of the app, its version and the config of the CLI. */
export function prepareApp(
  platform: 'android' | 'ios',
  fields: Record<string, unknown>,
  source: string,
  target: 'emulator' | 'device',
): void {
  const app = readAppJson();
  app.expo.version = VERSION.name;
  app.expo[platform] = { ...app.expo[platform], ...fields };
  writeFileSync(inApp('app.json'), JSON.stringify(app, null, 2));
  writeFileSync(inApp('App.tsx'), source);

  const env = { EXPO_PUBLIC_MARKER: MARKER };
  const settings = profile === 'production' ? { env } : { env, targets: [target] };
  const config = { platforms: [platform], profiles: { [profile]: settings } };
  writeFileSync(inApp('expo-local-build.config.json'), JSON.stringify(config, null, 2));
}

/**
 * Questions where the second option is the right one: raise the version, to check that
 * it changes, and only create the .apk, because there is no phone here.
 */
const SECOND_OPTION = ['Which version is it?', 'only create the .apk'];

/** Everything the CLI printed, to show the end of it when a check fails. */
let cliOutput = '';

/** Runs the installed CLI and answers its questions. Returns the exit code and the output. */
export async function runCli(
  env: Record<string, string> = {},
): Promise<{ code: number; output: string }> {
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
      const isSecond = SECOND_OPTION.some((text) => chunk.includes(text));
      child.stdin.write(isSecond ? '\u001B[B\r' : '\r');
    });
  }
  const [code] = (await once(child, 'exit')) as [number | null];
  // Tools of Xcode that stay in the background can keep the pipes open.
  await Promise.race([once(child, 'close'), sleep(5000)]);
  cliOutput = stripVTControlCharacters(output);
  return { code: code ?? 1, output: cliOutput };
}

export function check(condition: boolean, message: string): void {
  if (!condition) throw new Error(`This is not true: ${message}`);
  console.log(`✔ ${message}`);
}

/** Path of the build that the CLI has just left in builds/. */
export function findBuild(extension: string): string {
  const name = readdirSync(inApp('builds'))
    .filter((file) => file.startsWith(profile) && file.endsWith(extension))
    // The names end with the time, so the last one is the newest.
    .sort()
    .at(-1);
  check(name !== undefined, `the ${extension} is in builds/`);
  return inApp('builds', name ?? '');
}

/** The development server. It does not close with this script, so it has to be stopped. */
let metro: ChildProcess | undefined;

export async function startMetro(): Promise<void> {
  const cli = inApp('node_modules', 'expo', 'bin', 'cli');
  metro = spawn(process.execPath, [cli, 'start', '--port', String(METRO_PORT)], {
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

/** Runs the test, ends the process and makes GitHub show what went wrong. */
export async function runTest(platform: string, test: () => Promise<void>): Promise<never> {
  let exitCode = 0;
  try {
    await test();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const lastLines = cliOutput.trimEnd().split('\n').slice(-25).join('\n');
    // GitHub shows this on the page of the run, above the full log. It has to be a
    // single line, with the line breaks written as %0A.
    const text = `${message}\n\n${lastLines}`.replaceAll('%', '%25').replace(/\r?\n/g, '%0A');
    console.log(`::error title=${platform} ${profile}::${text}`);
    exitCode = 1;
  }
  // The action of the emulator waits for every program that writes in its log. With the
  // server still open, the job would only end at its time limit.
  metro?.kill('SIGKILL');
  // The tools of Xcode would otherwise keep this process waiting.
  process.exit(exitCode);
}
