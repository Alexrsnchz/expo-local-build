import { spawn } from 'node:child_process';

/**
 * A process to launch, as data.
 *
 * The arguments are a list and never a single string, so paths with spaces or
 * special characters do not need quoting and cannot inject other commands.
 */
export interface Command {
  file: string;
  args: readonly string[];
  cwd?: string;
  /** Extra variables, added to the ones of the current process. */
  env?: Readonly<Record<string, string>>;
}

export interface CommandOutput {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/** Exit code shells use for "command not found", kept here for the same meaning. */
export const COMMAND_NOT_FOUND = 127;

/** A check must not hang forever because of a program that does not answer. */
const CAPTURE_TIMEOUT_MS = 60_000;

/**
 * Runs a short command and returns its output. Meant for the checks.
 *
 * A failing or missing program is an answer for a check, not an exception, so it
 * is reported through the exit code.
 */
export function captureCommand(command: Command): Promise<CommandOutput> {
  return new Promise((resolve, reject) => {
    const child = spawn(command.file, command.args, {
      ...spawnOptions(command),
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: CAPTURE_TIMEOUT_MS,
    });

    let stdout = '';
    let stderr = '';
    // setEncoding keeps multi-byte characters whole when they span two chunks.
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));

    child.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') resolve({ exitCode: COMMAND_NOT_FOUND, stdout, stderr });
      else reject(error);
    });
    // The code is null when a signal ended the process, for example the timeout.
    child.on('close', (code) => {
      resolve({ exitCode: code ?? 1, stdout, stderr });
    });
  });
}

/**
 * Runs a command attached to the user's terminal and returns its exit code.
 * Meant for builds: they take minutes and show their progress meanwhile.
 */
export function runInteractive(command: Command): Promise<number> {
  return new Promise((resolve, reject) => {
    // Ctrl+C reaches this process and the child at once. Without a handler we
    // would exit first and leave the child cleaning up in the background.
    const ignoreInterrupt = (): void => undefined;
    process.on('SIGINT', ignoreInterrupt);

    const child = spawn(command.file, command.args, {
      ...spawnOptions(command),
      stdio: 'inherit',
    });
    child.on('error', (error: NodeJS.ErrnoException) => {
      process.off('SIGINT', ignoreInterrupt);
      if (error.code === 'ENOENT') resolve(COMMAND_NOT_FOUND);
      else reject(error);
    });
    child.on('close', (code) => {
      process.off('SIGINT', ignoreInterrupt);
      resolve(code ?? 1);
    });
  });
}

function spawnOptions({ cwd, env }: Command) {
  return { cwd, env: { ...process.env, ...env } };
}

/**
 * Writes a command for the user to copy.
 *
 * Quotes are added only when needed, because PowerShell requires "&" before a
 * quoted program and cmd.exe rejects it.
 */
export function formatCommand(
  file: string,
  args: readonly string[],
  hostOs: NodeJS.Platform = process.platform,
): string {
  const quote = (text: string): string => (/^[\w:\\/.-]+$/.test(text) ? text : `"${text}"`);
  const program = quote(file);
  const prefix = hostOs === 'win32' && program !== file ? '& ' : '';
  return `${prefix}${[program, ...args.map(quote)].join(' ')}`;
}
