/**
 * Version of the app, kept in app.json.
 *
 * Expo already reads it from there, and the file is committed, so everyone who
 * builds the app continues from the same number.
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import type { Platform } from '../config/types.js';
import { CliError } from '../utils/errors.js';

export interface AppVersion {
  /** Version that the users see, such as "1.2.0". */
  name: string;
  /**
   * Counter that the stores use to order the builds. They reject a repeated one.
   * Undefined when app.json does not have it yet.
   */
  buildNumber: number | undefined;
}

/** Version of a build about to run, when the counter is already decided. */
export type ReleaseVersion = AppVersion & { buildNumber: number };

/** Field of the counter inside the section of each platform. */
const BUILD_NUMBER_FIELDS = { android: 'versionCode', ios: 'buildNumber' } as const;

type JsonObject = Record<string, unknown>;
const isObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Reads the version of the app for one platform. */
export async function readAppVersion(projectRoot: string, platform: Platform): Promise<AppVersion> {
  return parseAppVersion(await readAppJson(projectRoot), platform);
}

/**
 * Saves the version of the app, and leaves the rest of app.json as it is. Returns a
 * function that puts the previous one back.
 */
export async function writeAppVersion(
  projectRoot: string,
  platform: Platform,
  version: AppVersion,
): Promise<() => Promise<void>> {
  const file = path.join(projectRoot, 'app.json');
  const before = await readAppJson(projectRoot);
  const after = updateAppVersion(before, platform, version);
  await writeFile(file, after);
  return async () => {
    const current = await readAppJson(projectRoot);
    // prebuild, or the user, can also edit the file during the build. Then only the
    // version goes back.
    const restored =
      current === after
        ? before
        : updateAppVersion(current, platform, parseAppVersion(before, platform));
    await writeFile(file, restored);
  };
}

async function readAppJson(projectRoot: string): Promise<string> {
  try {
    return await readFile(path.join(projectRoot, 'app.json'), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    throw new CliError(
      'app.json was not found. Production builds keep the version of the app there, ' +
        'also in projects with app.config.js. BUILDS.md explains how to combine both.',
    );
  }
}

/** Validates the content of app.json. Separate from reading it to ease testing. */
export function parseAppVersion(text: string, platform: Platform): AppVersion {
  const { expo } = parseAppJson(text);
  const { version } = versionHolder(expo, platform);
  if (typeof version !== 'string' || !version) {
    throw new CliError('app.json needs the version of the app in expo.version, such as "1.0.0".');
  }

  const field = BUILD_NUMBER_FIELDS[platform];
  const section = expo[platform];
  const value = isObject(section) ? section[field] : undefined;
  if (value === undefined) return { name: version, buildNumber: undefined };

  // It is a number on Android and a text on iOS. Apple also accepts forms such as
  // "1.2.3", but there is no single way to continue them.
  const buildNumber = typeof value === 'string' ? Number(value) : value;
  if (typeof buildNumber !== 'number' || !Number.isSafeInteger(buildNumber) || buildNumber < 1) {
    throw new CliError(
      `expo.${platform}.${field} in app.json must be a whole number above 0, but it is ${JSON.stringify(value)}.`,
    );
  }
  return { name: version, buildNumber };
}

/** Returns the text of app.json with another version, in the format it already had. */
export function updateAppVersion(text: string, platform: Platform, version: AppVersion): string {
  const { json, expo } = parseAppJson(text);
  versionHolder(expo, platform).version = version.name;
  // Only these values change in the text: writing the whole object again would also
  // change how the lists and the lines are written, and fill the commit with noise.
  const withName = editText(text, valuePattern('version'), version.name, json);

  const field = BUILD_NUMBER_FIELDS[platform];
  const section = isObject(expo[platform]) ? expo[platform] : {};
  if (version.buildNumber === undefined) {
    // Only when undoing the first build. stringify leaves undefined fields out.
    section[field] = undefined;
  } else {
    section[field] = platform === 'ios' ? String(version.buildNumber) : version.buildNumber;
  }
  expo[platform] = section;
  const edited = withName && editText(withName, valuePattern(field), section[field], json);
  if (edited) return edited;

  // The counter is not in the file yet, so there is nothing to replace.
  const indent = /^[ \t]+(?=")/m.exec(text)?.[0] ?? '  ';
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const ending = /\s*$/.exec(text)?.[0] ?? '';
  return JSON.stringify(json, null, indent).replaceAll('\n', eol) + ending;
}

/** Finds a field with a text or a number. The first group is all that goes before the value. */
const valuePattern = (field: string): RegExp =>
  new RegExp(`("${field}"\\s*:\\s*)(?:"(?:[^"\\\\]|\\\\.)*"|\\d+)`, 'g');

/**
 * Replaces one value. The same field can be in other places, such as the options of a
 * plugin, so the right match is the one that leaves the file with the expected content.
 */
function editText(
  text: string,
  pattern: RegExp,
  value: unknown,
  expected: JsonObject,
): string | undefined {
  for (const match of text.matchAll(pattern)) {
    const [whole, start = ''] = match;
    const end = match.index + whole.length;
    const edited = text.slice(0, match.index) + start + JSON.stringify(value) + text.slice(end);
    if (isDeepStrictEqual(parseAppJson(edited).json, expected)) return edited;
  }
  return undefined;
}

/** Where the version is. Expo gives priority to the one of the platform, if it exists. */
function versionHolder(expo: JsonObject, platform: Platform): JsonObject {
  const section = expo[platform];
  return isObject(section) && section.version !== undefined ? section : expo;
}

function parseAppJson(text: string): { json: JsonObject; expo: JsonObject } {
  let json: unknown;
  try {
    // Some Windows editors save a byte order mark, which JSON.parse rejects.
    json = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new CliError(`app.json is not valid JSON: ${(error as Error).message}`);
  }
  if (!isObject(json) || !isObject(json.expo)) {
    throw new CliError('app.json needs an "expo" object with the version of the app.');
  }
  return { json, expo: json.expo };
}
