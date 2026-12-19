/**
 * Domain vocabulary shared by every module.
 *
 * The values live in `as const` arrays, not only in types, because the prompts
 * and the zod schema need them at runtime. One list feeds all three.
 */

/** What the build is for. */
export const BUILD_PROFILES = ['development', 'preview', 'production'] as const;
export type BuildProfile = (typeof BUILD_PROFILES)[number];

export const PLATFORMS = ['android', 'ios'] as const;
export type Platform = (typeof PLATFORMS)[number];

/** Where a build is going to run. On iOS, `emulator` means the simulator. */
export const TARGETS = ['emulator', 'device'] as const;
export type Target = (typeof TARGETS)[number];

/**
 * The user's complete answer: everything needed to pick and run a build.
 *
 * It is a union so that a production build with a target, which goes to a store
 * and not to a device, cannot even be represented.
 */
export type BuildSelection =
  | { profile: 'development' | 'preview'; platform: Platform; target: Target }
  | { profile: 'production'; platform: Platform };
