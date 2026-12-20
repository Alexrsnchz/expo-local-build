#!/usr/bin/env node
/**
 * Entry point of the `expo-local-build` command.
 *
 * It only wires the modules together, so that each one can be tested without
 * going through the terminal.
 */
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

import { buildAndroid } from './build/android.js';
import { createArtifactPath } from './build/commands.js';
import { buildIos, buildIosForStore } from './build/ios.js';
import { createCheckContext, runChecks } from './checks/index.js';
import { formatReports } from './checks/report.js';
import { loadConfig } from './config/load.js';
import { installOnAndroid } from './install/android.js';
import { chooseIosDevice, installOnIos } from './install/ios.js';
import { promptForSelection } from './prompts/selection.js';
import { CliError } from './utils/errors.js';
import { logger } from './utils/logger.js';
import { buildWithNewVersion } from './version/release.js';

const HELP = `Usage: expo-local-build [options]

Builds a React Native + Expo app on this machine. Run it from the root of the
project: it asks for the profile, the platform and the target.

Options:
  -h, --help     Show this help
  -v, --version  Show the version`;

async function main(): Promise<void> {
  const options = parseOptions();
  if (options.help) {
    logger.info(HELP);
    return;
  }
  if (options.version) {
    logger.info(await readVersion());
    return;
  }

  const projectRoot = process.cwd();
  const config = await loadConfig(projectRoot);

  if (!process.stdin.isTTY) {
    throw new CliError('This command asks questions, so it needs an interactive terminal.');
  }
  const selection = await promptForSelection(config);

  logger.info('\nChecking the environment...');
  const reports = await runChecks(await createCheckContext(projectRoot, config, selection));
  logger.info(`${formatReports(reports)}\n`);
  if (reports.some(({ result }) => result.status === 'error')) {
    throw new CliError('The build cannot start until the problems marked with ✖ are fixed.');
  }

  const artifactPath = createArtifactPath(projectRoot, config, selection, new Date());
  const profileEnv = config.profiles[selection.profile]?.env ?? {};
  if (selection.profile === 'production') {
    await buildWithNewVersion(projectRoot, selection.platform, (version) =>
      selection.platform === 'android'
        ? buildAndroid(projectRoot, selection.profile, profileEnv, artifactPath, version)
        : buildIosForStore(projectRoot, profileEnv, artifactPath, version),
    );
    logger.info(`Build ready: ${artifactPath}`);
    return;
  }

  if (selection.platform === 'android') {
    await buildAndroid(projectRoot, selection.profile, profileEnv, artifactPath);
    logger.info(`\nBuild ready: ${artifactPath}`);
    await installOnAndroid(artifactPath, selection.target);
  } else {
    const device = await chooseIosDevice(selection.target);
    await buildIos(projectRoot, selection.profile, profileEnv, artifactPath, device);
    logger.info(`\nBuild ready: ${artifactPath}`);
    await installOnIos(artifactPath, device);
  }
}

function parseOptions() {
  try {
    return parseArgs({
      options: {
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    }).values;
  } catch (error) {
    // parseArgs throws a TypeError for an unknown option, which is not a bug.
    throw new CliError(`${(error as Error).message}\n\n${HELP}`);
  }
}

async function readVersion(): Promise<string> {
  // package.json is one level up both from dist/ and from src/.
  const text = await readFile(new URL('../package.json', import.meta.url), 'utf8');
  return (JSON.parse(text) as { version: string }).version;
}

try {
  await main();
} catch (error) {
  if (error instanceof CliError) {
    logger.error(error.message);
    // Not process.exit(): that could cut off output that is still being flushed.
    process.exitCode = 1;
  } else if (error instanceof Error && error.name === 'ExitPromptError') {
    // Ctrl+C in a question: the user knows what they did. 130 is the usual code.
    process.exitCode = 130;
  } else {
    // Anything else is a bug in this package, so Node prints the full stack trace.
    throw error;
  }
}
