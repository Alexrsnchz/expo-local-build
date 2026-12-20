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
 *
 * `file` only creates the .apk, and the user takes it to the phone. It is not in the
 * config because it needs no permission of its own: it comes with `device`. On iOS it
 * does not exist, because an app has to be signed for each particular device.
 */
export type BuildSelection =
  | { profile: 'development' | 'preview'; platform: Platform; target: Target }
  | { profile: 'development' | 'preview'; platform: 'android'; target: 'file' }
  | { profile: 'production'; platform: Platform };
