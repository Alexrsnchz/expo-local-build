import { select } from '@inquirer/prompts';

import type { ExpoLocalBuildConfig } from '../config/schema.js';
import {
  BUILD_PROFILES,
  type BuildProfile,
  type BuildSelection,
  type Platform,
  type Target,
  TARGETS,
} from '../config/types.js';

const PROFILE_NAMES: Record<BuildProfile, string> = {
  development: 'Development (development client)',
  preview: 'Preview (try the app before releasing it)',
  production: 'Production (signed build for a store)',
};

const PLATFORM_NAMES: Record<Platform, string> = { android: 'Android', ios: 'iOS' };

const TARGET_NAMES: Record<Platform, Record<Target, string>> = {
  android: { emulator: 'Emulator', device: 'Physical device' },
  ios: { emulator: 'Simulator', device: 'Physical device' },
};

/**
 * Asks for profile -> platform -> target, in that order, offering only what the
 * config contains.
 *
 * A question is asked even when it has a single option. The build takes minutes,
 * so it is better to see what is about to run than to have it chosen silently.
 */
export async function promptForSelection(config: ExpoLocalBuildConfig): Promise<BuildSelection> {
  const profile = await select({
    message: 'Which profile do you want to build?',
    choices: BUILD_PROFILES.filter((value) => config.profiles[value]).map((value) => ({
      value,
      name: PROFILE_NAMES[value],
    })),
  });

  const platform = await select({
    message: 'For which platform?',
    choices: config.platforms.map((value) => ({ value, name: PLATFORM_NAMES[value] })),
  });

  if (profile === 'production') return { profile, platform };

  const targets = config.profiles[profile]?.targets;
  const target = await select({
    message: 'Where is it going to run?',
    choices: TARGETS.filter((value) => targets?.includes(value)).map((value) => ({
      value,
      name: TARGET_NAMES[platform][value],
    })),
  });
  return { profile, platform, target };
}
