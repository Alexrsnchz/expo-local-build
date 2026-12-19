/**
 * Signing of production builds with the user's own keystore.
 *
 * The data comes from a file that Git ignores or from environment variables, and
 * never from the config file, which is meant to be committed. Passwords are not
 * passed as arguments either, since any program on the machine can read the
 * arguments of another.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseEnv } from 'node:util';

/**
 * File with the keystore data of one project. The .gitignore of new Expo projects
 * already covers this name, and Expo does not load it into the app.
 */
export const KEYSTORE_FILE_NAME = '.env.keystore.local';

export interface Keystore {
  /** Absolute path of the keystore file. */
  file: string;
  alias: string;
  /** Variables for the programs that need the keystore, with every value filled in. */
  env: Record<string, string>;
}

const REQUIRED = [
  'ANDROID_KEYSTORE_PATH',
  'ANDROID_KEYSTORE_PASSWORD',
  'ANDROID_KEY_ALIAS',
] as const;

/**
 * Adds the variables in the keystore file of the project to the environment.
 *
 * The file wins because it belongs to this project, while the environment may hold
 * the keystore of another one.
 */
export async function loadSigningEnv(
  projectRoot: string,
  env: NodeJS.ProcessEnv,
): Promise<NodeJS.ProcessEnv> {
  let text: string;
  try {
    text = await readFile(path.join(projectRoot, KEYSTORE_FILE_NAME), 'utf8');
  } catch (error) {
    // The file is optional. Any other failure would hide why the data is missing.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return env;
  }
  // Some Windows editors save a byte order mark, which would join the first name.
  return { ...env, ...parseEnv(text.replace(/^\uFEFF/, '')) };
}

/** Reads the keystore data, or says which variables are missing. */
export function readKeystore(
  env: NodeJS.ProcessEnv,
  projectRoot: string,
): Keystore | { missing: string[] } {
  const {
    ANDROID_KEYSTORE_PATH: file,
    ANDROID_KEYSTORE_PASSWORD: password,
    ANDROID_KEY_ALIAS: alias,
  } = env;
  if (!file || !password || !alias) return { missing: REQUIRED.filter((name) => !env[name]) };

  const absoluteFile = path.resolve(projectRoot, file);
  return {
    file: absoluteFile,
    alias,
    env: {
      ANDROID_KEYSTORE_PATH: absoluteFile,
      ANDROID_KEYSTORE_PASSWORD: password,
      ANDROID_KEY_ALIAS: alias,
      // Keystores in the current format (PKCS12) use one password for everything,
      // so this one only matters for the older JKS format.
      ANDROID_KEY_PASSWORD: env.ANDROID_KEY_PASSWORD ? env.ANDROID_KEY_PASSWORD : password,
    },
  };
}
