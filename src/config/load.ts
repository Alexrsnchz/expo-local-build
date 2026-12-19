import { readFile } from 'node:fs/promises';
import path from 'node:path';

import type { z } from 'zod';

import { CliError } from '../utils/errors.js';
import { configSchema, type ExpoLocalBuildConfig } from './schema.js';

/** Name of the file looked up in the root of the user's project. */
export const CONFIG_FILE_NAME = 'expo-local-build.config.json';

/** Reads and validates the config file of a project. */
export async function loadConfig(projectRoot: string): Promise<ExpoLocalBuildConfig> {
  let text: string;
  try {
    text = await readFile(path.join(projectRoot, CONFIG_FILE_NAME), 'utf8');
  } catch (error) {
    // Other failures, such as missing permissions, are not ours to explain.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    throw new CliError(
      `${CONFIG_FILE_NAME} was not found in ${projectRoot}.\n` +
        'Run this command from the root of your Expo project. ' +
        'If the file does not exist yet, BUILDS.md in this package explains how to write it.',
    );
  }
  return parseConfig(text);
}

/** Validates the content of a config file. Separate from reading it to ease testing. */
export function parseConfig(text: string): ExpoLocalBuildConfig {
  let json: unknown;
  try {
    // Some Windows editors save a byte order mark, which JSON.parse rejects.
    json = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new CliError(`${CONFIG_FILE_NAME} is not valid JSON: ${(error as Error).message}`);
  }

  const result = configSchema.safeParse(json);
  if (!result.success) {
    throw new CliError(
      [`${CONFIG_FILE_NAME} has errors:`, ...result.error.issues.map(formatIssue)].join('\n'),
    );
  }
  return result.data;
}

function formatIssue(issue: z.core.$ZodIssue): string {
  const location = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
  // For a bad key, zod keeps the actual reason one level down.
  const message = issue.code === 'invalid_key' ? issue.issues[0]?.message : undefined;
  return `  - ${location}${message ?? issue.message}`;
}
