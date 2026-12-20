import type { Platform } from '../config/types.js';
import { promptForVersionName } from '../prompts/version.js';
import { logger } from '../utils/logger.js';
import { readAppVersion, type ReleaseVersion, writeAppVersion } from './app-json.js';

/**
 * Runs a production build with a new version, saved in app.json. Returns the result
 * of the build.
 *
 * It is saved before building because Expo reads it from there. A build that
 * fails puts the previous one back, so that failed attempts do not use up numbers.
 */
export async function buildWithNewVersion<T>(
  projectRoot: string,
  platform: Platform,
  build: (version: ReleaseVersion) => Promise<T>,
): Promise<T> {
  const current = await readAppVersion(projectRoot, platform);
  if (current.buildNumber === undefined) {
    logger.warn(
      'app.json has no build number yet, so this build gets number 1. If the app is already in a store, ' +
        'press Ctrl+C and write the last number used there. BUILDS.md explains where.',
    );
  }
  const version: ReleaseVersion = {
    name: await promptForVersionName(current.name),
    buildNumber: (current.buildNumber ?? 0) + 1,
  };

  logger.info(`\nBuilding version ${version.name} (${String(version.buildNumber)})`);
  await writeAppVersion(projectRoot, platform, version);
  let result: T;
  try {
    result = await build(version);
  } catch (error) {
    await writeAppVersion(projectRoot, platform, current);
    throw error;
  }
  logger.info('\nThe new version is saved in app.json. Remember to commit it.');
  return result;
}
