/**
 * Checks for the 260 character limit of Windows paths. The native part of React
 * Native creates very long ones, and going over the limit makes the build fail with
 * errors that do not mention it. The build already moves what it can to a short folder
 * (short-paths.ts), and these look at the rest, which stays in node_modules.
 *
 * Whether a project reaches the limit cannot be known in advance, so these only
 * warn and never stop a build.
 */
import type { Check, CheckContext } from './types.js';

const onWindows = ({ hostOs }: CheckContext): boolean => hostOs === 'win32';

export const pnpmLayoutCheck: Check = {
  name: 'pnpm layout',
  appliesTo: (context) => onWindows(context) && context.packageManager === 'pnpm',
  run({ expoCli }) {
    // By default, the real location of each package is node_modules/.pnpm/<name, version
    // and hash>/node_modules/<name>. Measured with the usual native libraries, the build
    // fails with it in a path of 38 characters, and the other layout works with 80.
    const isIsolated = expoCli?.split(/[\\/]/).includes('.pnpm') ?? false;
    return Promise.resolve(
      isIsolated
        ? {
            status: 'warning',
            problem: 'By default pnpm creates very long paths, which make the Android build fail.',
            fix: 'add "nodeLinker: hoisted" to pnpm-workspace.yaml and run: pnpm install',
          }
        : { status: 'ok' },
    );
  },
};

export const projectPathCheck: Check = {
  name: 'Project path length',
  appliesTo: onWindows,
  run({ projectRoot, maxProjectPathLength }) {
    const { length } = projectRoot;
    return Promise.resolve(
      length <= maxProjectPathLength
        ? { status: 'ok' }
        : {
            status: 'warning',
            problem: `The project path has ${String(length)} characters, over the ${String(maxProjectPathLength)} recommended.`,
            fix: 'move the project to a shorter path, such as C:\\dev\\my-app, or change maxProjectPathLength in the config.',
          },
    );
  },
};
