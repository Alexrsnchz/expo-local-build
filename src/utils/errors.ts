/**
 * An expected failure, such as a missing tool or an invalid config file.
 *
 * The CLI prints only its message. Any other error is treated as a bug and shown
 * with its stack trace.
 */
export class CliError extends Error {
  override name = 'CliError';
}

/** Marks the parts of the skeleton that a later step still has to fill in. */
export class NotImplementedError extends CliError {
  override name = 'NotImplementedError';

  constructor(feature: string) {
    super(`${feature} is not implemented yet.`);
  }
}
