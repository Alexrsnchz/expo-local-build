import { createRequire } from 'node:module';
import path from 'node:path';

const executable = (name: string, hostOs: NodeJS.Platform): string =>
  hostOs === 'win32' ? `${name}.exe` : name;

/**
 * Finds adb. It prefers the SDK named by the environment, and falls back to the
 * PATH, since adb can also be installed on its own.
 */
export function resolveAdb(env: NodeJS.ProcessEnv, hostOs: NodeJS.Platform): string {
  if (!env.ANDROID_HOME) return 'adb';
  return path.join(env.ANDROID_HOME, 'platform-tools', executable('adb', hostOs));
}

/**
 * Finds a program of the JDK, such as javac or keytool. JAVA_HOME wins over the
 * PATH because Gradle chooses its JDK the same way, and both must agree.
 */
export function resolveJdkTool(
  tool: string,
  env: NodeJS.ProcessEnv,
  hostOs: NodeJS.Platform,
): string {
  if (!env.JAVA_HOME) return tool;
  return path.join(env.JAVA_HOME, 'bin', executable(tool, hostOs));
}

/**
 * Finds the Expo CLI installed in the project, or undefined when the
 * dependencies are missing.
 *
 * It is a JavaScript file that Node can run directly. That avoids npx and its
 * equivalents, so it works the same with every package manager.
 */
export const findExpoCli = (projectRoot: string): string | undefined =>
  findInDependencies(projectRoot, 'expo/bin/cli');

/** Whether the project has the package that development builds need. */
export const hasDevClient = (projectRoot: string): boolean =>
  findInDependencies(projectRoot, 'expo-dev-client/package.json') !== undefined;

/** Searches as Node does, because in a monorepo the packages can be in a parent folder. */
function findInDependencies(projectRoot: string, file: string): string | undefined {
  try {
    return createRequire(path.join(projectRoot, 'package.json')).resolve(file);
  } catch {
    return undefined;
  }
}
