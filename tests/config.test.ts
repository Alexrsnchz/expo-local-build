import { tmpdir } from 'node:os';

import { describe, expect, it } from 'vitest';

import { loadConfig, parseConfig } from '../src/config/load.js';
import { CliError } from '../src/utils/errors.js';

const parse = (config: unknown) => () => parseConfig(JSON.stringify(config));
const profiles = { production: {} };

describe('parseConfig', () => {
  it('applies the defaults', () => {
    expect(parse({ profiles })()).toEqual({
      platforms: ['android', 'ios'],
      outputDir: 'builds',
      maxProjectPathLength: 80,
      profiles: { production: { env: {} } },
    });
  });

  it('keeps the variables of each profile apart', () => {
    const env = { EXPO_PUBLIC_API_URL: 'https://example.com' };
    const config = parse({ profiles: { production: { env }, preview: { targets: ['device'] } } })();
    expect(config.profiles).toMatchObject({ production: { env }, preview: { env: {} } });
  });

  // On Windows the names of the variables do not distinguish upper and lower case.
  it.each(['ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_PASSWORD', 'JAVA_HOME', 'node_env'])(
    'rejects %s in the variables of a profile',
    (name) => {
      expect(parse({ profiles: { production: { env: { [name]: 'x' } } } })).toThrow(
        `profiles.production.env.${name}: cannot be set here`,
      );
    },
  );

  it('accepts a file saved with a byte order mark', () => {
    expect(() => parseConfig(`\uFEFF${JSON.stringify({ profiles })}`)).not.toThrow();
  });

  it.each([
    ['missing targets', { preview: {} }],
    ['empty targets', { preview: { targets: [] } }],
  ])('explains that a profile has no target: %s', (_name, invalid) => {
    expect(parse({ profiles: invalid })).toThrow(
      'profiles.preview.targets: the preview profile has no target. Add "emulator", "device" or both',
    );
  });

  it.each([
    [
      'an unknown target',
      { profiles: { preview: { targets: ['tv'] } } },
      'profiles.preview.targets.0: ',
    ],
    ['a target in production', { profiles: { production: { targets: ['device'] } } }, 'targets'],
    ['no profiles', { profiles: {} }, 'profiles: must contain at least one of'],
    ['a misspelled key', { profiles, ouputDir: 'x' }, 'ouputDir'],
    ['an unknown platform', { profiles, platforms: ['web'] }, 'platforms.0: '],
    [
      'an invalid variable name',
      { profiles: { production: { env: { 'A-B': 'x' } } } },
      'env.A-B: is not a valid name',
    ],
    ['a variable without text', { profiles: { production: { env: { A: 1 } } } }, 'env.A: '],
    ['no platforms', { profiles, platforms: [] }, 'platforms: must contain'],
  ])('rejects %s', (_name, config, message) => {
    expect(parse(config)).toThrow(CliError);
    expect(parse(config)).toThrow(message);
  });

  it('reports every error at once', () => {
    const invalid = parse({ outputDir: '', profiles: { development: {}, preview: {} } });
    expect(invalid).toThrow(/outputDir[\s\S]*development[\s\S]*preview/);
  });

  it('reports invalid JSON as an expected error', () => {
    expect(() => parseConfig('{ not json')).toThrow(CliError);
  });
});

describe('loadConfig', () => {
  it('explains what to do when the file does not exist', async () => {
    await expect(loadConfig(tmpdir())).rejects.toThrow('was not found in');
  });
});
