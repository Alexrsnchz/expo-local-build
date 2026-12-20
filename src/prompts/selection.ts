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

const ANDROID_TARGET_NAMES: Record<Target | 'file', string> = {
  emulator: 'Emulator',
  device: 'Physical device (install it by USB)',
  file: 'Physical device (only create the .apk)',
};

const IOS_TARGET_NAMES: Record<Target, string> = {
  emulator: 'Simulator',
  device: 'Physical device',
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

  const allowed = config.profiles[profile]?.targets;
  const targets = TARGETS.filter((value) => allowed?.includes(value));
  if (platform === 'ios') {
    return { profile, platform, target: await promptForTarget(targets, IOS_TARGET_NAMES) };
  }

  // Not everyone can use USB: some companies block the ports. Both ways are always
  // offered, so that it does not depend on who wrote the config.
  const androidTargets = targets.flatMap((value) =>
    value === 'device' ? ([value, 'file'] as const) : [value],
  );
  const target = await promptForTarget(androidTargets, ANDROID_TARGET_NAMES);
  return { profile, platform, target };
}

function promptForTarget<T extends string>(
  targets: readonly T[],
  names: Record<T, string>,
): Promise<T> {
  return select({
    message: 'Where is it going to run?',
    choices: targets.map((value) => ({ value, name: names[value] })),
  });
}
