import { styleText } from 'node:util';

/**
 * Single place for terminal output, so the format stays consistent.
 *
 * Colors come from Node's own `styleText`, which avoids a dependency. Warnings
 * and errors go to stderr to keep stdout clean for anyone piping the output.
 */
export const logger = {
  info(message: string): void {
    console.log(message);
  },
  warn(message: string): void {
    console.warn(styleText('yellow', message, { stream: process.stderr }));
  },
  error(message: string): void {
    console.error(styleText('red', message, { stream: process.stderr }));
  },
};
