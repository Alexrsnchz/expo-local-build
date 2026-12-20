/**
 * Checks for the 260 character limit of Windows paths. The native part of React
 * Native creates very long ones inside node_modules, and going over the limit
 * makes the build fail with errors that do not mention it.
 *
 * Whether a project reaches the limit cannot be known in advance, so these only
 * warn and never stop a build.
 */
import { COMMAND_NOT_FOUND } from '../utils/process.js';
import type { Check, CheckContext } from './types.js';

const onWindows = ({ hostOs }: CheckContext): boolean => hostOs === 'win32';

export const windowsLongPathsCheck: Check = {
  name: 'Windows long paths',
  appliesTo: onWindows,
  async run({ run }) {
    const { stdout } = await run({
      file: 'reg.exe',
      args: [
        'query',
        'HKLM\\SYSTEM\\CurrentControlSet\\Control\\FileSystem',
        '/v',
        'LongPathsEnabled',
      ],
    });
    if (/LongPathsEnabled\s+REG_DWORD\s+0x1\b/.test(stdout)) return { status: 'ok' };
    return {
      status: 'warning',
      problem: 'Windows limits paths to 260 characters, which can make the build fail.',
      fix: 'in PowerShell as administrator, run: Set-ItemProperty HKLM:\\SYSTEM\\CurrentControlSet\\Control\\FileSystem LongPathsEnabled 1',
    };
  },
};

export const gitLongPathsCheck: Check = {
  name: 'Git long paths',
  appliesTo: onWindows,
  async run({ projectRoot, run }) {
    const { exitCode, stdout } = await run({
      file: 'git',
      // --type=bool turns every accepted spelling (yes, on, 1) into "true".
      args: ['config', '--type=bool', '--get', 'core.longpaths'],
      cwd: projectRoot,
    });
    if (exitCode === COMMAND_NOT_FOUND) {
      return {
        status: 'warning',
        problem: 'Git was not found.',
        fix: 'install it from https://git-scm.com and add it to the PATH.',
      };
    }
    if (stdout.trim() === 'true') return { status: 'ok' };
    return {
      status: 'warning',
      problem: 'Git for Windows cannot handle paths over 260 characters.',
      fix: 'run: git config --global core.longpaths true',
    };
  },
};

export const pnpmLayoutCheck: Check = {
  name: 'pnpm layout',
  appliesTo: (context) => onWindows(context) && context.packageManager === 'pnpm',
  run({ expoCli }) {
    // By default, the real location of each package is node_modules/.pnpm/<name, version
    // and hash>/node_modules/<name>. Measured with an empty Expo 58 project, the build
    // fails with it in a path of 43 characters, where the other layout works.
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
