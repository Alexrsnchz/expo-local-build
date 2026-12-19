/**
 * Shape of `expo-local-build.config.json`.
 *
 * This schema is the single source: the TypeScript type and the published JSON
 * Schema are both derived from it. BUILDS.md is the only part written by hand,
 * and tests/docs.test.ts fails when it falls behind.
 */
import { z } from 'zod';

import { PLATFORMS, TARGETS } from './types.js';

/**
 * Variables that a profile cannot set. The keystore ones are secrets, the paths
 * depend on the machine, and NODE_ENV already follows from the profile.
 */
const isReserved = (name: string): boolean =>
  /^(NODE_ENV|JAVA_HOME|ANDROID_HOME|ANDROID_KEYSTORE_.*|ANDROID_KEY_.*)$/i.test(name);

const envSchema = z
  .record(
    z
      .string()
      .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'is not a valid name for a variable')
      .refine((name) => !isReserved(name), 'cannot be set here. BUILDS.md explains where it goes'),
    z.string(),
  )
  .default({})
  .describe('Environment variables for the build. Never secrets: this file is committed.');

/** A profile whose result is installed somewhere, so it needs at least one target. */
function installableProfileSchema(profile: 'development' | 'preview') {
  const noTarget = `the ${profile} profile has no target. Add "emulator", "device" or both`;

  // Every object is strict: a misspelled key is reported instead of being ignored.
  return z.strictObject({
    targets: z
      .array(z.enum(TARGETS), {
        // Only a missing value gets this message; undefined keeps zod's own.
        error: (issue) => (issue.input === undefined ? noTarget : undefined),
      })
      .min(1, noTarget)
      .describe('Where the build can be installed. "emulator" is the simulator on iOS.'),
    env: envSchema,
  });
}

export const configSchema = z.strictObject({
  $schema: z
    .string()
    .optional()
    .describe('Location of the JSON Schema. Only editors use it, for autocompletion.'),
  platforms: z
    .array(z.enum(PLATFORMS))
    .min(1, 'must contain at least one platform')
    .default([...PLATFORMS])
    .describe('Platforms offered when choosing a build.'),
  outputDir: z
    .string()
    .min(1, 'must not be empty')
    .default('builds')
    .describe('Folder for the finished builds, relative to the project root.'),
  maxProjectPathLength: z
    .int()
    .positive()
    // Windows limits a full path to 260 characters, and the native build repeats
    // the project path inside its own. Measured with an empty Expo 58 project, the
    // build fails over 54. Native libraries can lower that.
    .default(50)
    .describe('Windows only: warn when the project path has more characters than this.'),
  profiles: z
    .strictObject({
      development: installableProfileSchema('development')
        .optional()
        .describe('Development client.'),
      preview: installableProfileSchema('preview')
        .optional()
        .describe('Build to try the app before releasing it.'),
      production: z
        .strictObject({ env: envSchema })
        .optional()
        .describe('Build for a store, signed with your own keystore.'),
    })
    .refine(
      (profiles) => Object.keys(profiles).length > 0,
      'must contain at least one of "development", "preview" or "production"',
    )
    // A refinement is code, which JSON Schema cannot express. This repeats the
    // rule in a form that editors understand.
    .meta({ minProperties: 1 })
    .describe('Builds this project offers. Profiles left out are not offered.'),
});

/** The config after validation, with every default already applied. */
export type ExpoLocalBuildConfig = z.infer<typeof configSchema>;

/** JSON Schema published with the package, which editors load through `$schema`. */
export function createJsonSchema(): object {
  // "input" describes the file as the user writes it, where fields with a default
  // are optional. "output" would mark them as required.
  // Draft 7 is the version with the widest support in editors, VS Code included.
  return z.toJSONSchema(configSchema, { io: 'input', target: 'draft-7' });
}
