import { describe, expect, it } from 'vitest';

import { CliError, NotImplementedError } from '../src/utils/errors.js';

describe('NotImplementedError', () => {
  // cli.ts relies on this to print a clean message instead of a stack trace.
  it('is an expected CLI error that names the missing feature', () => {
    const error = new NotImplementedError('Feature X');

    expect(error).toBeInstanceOf(CliError);
    expect(error.message).toBe('Feature X is not implemented yet.');
  });
});
