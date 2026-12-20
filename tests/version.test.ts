import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { select } from '@inquirer/prompts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { nextVersionNames } from '../src/prompts/version.js';
import { parseAppVersion, readAppVersion, updateAppVersion } from '../src/version/app-json.js';
import { buildWithNewVersion } from '../src/version/release.js';

vi.mock('@inquirer/prompts', () => ({ select: vi.fn() }));

const appJson = (expo: unknown) => JSON.stringify({ expo }, null, 2);

describe('parseAppVersion', () => {
  it('reads the counter of each platform', () => {
    const text = appJson({
      version: '1.2.0',
      android: { versionCode: 7 },
      ios: { buildNumber: '9' },
    });
    expect(parseAppVersion(text, 'android')).toEqual({ name: '1.2.0', buildNumber: 7 });
    expect(parseAppVersion(text, 'ios')).toEqual({ name: '1.2.0', buildNumber: 9 });
  });

  it('gives priority to the version of the platform, as Expo does', () => {
    const text = appJson({ version: '1.0.0', ios: { version: '2.0.0', buildNumber: '3' } });
    expect(parseAppVersion(text, 'ios').name).toBe('2.0.0');
    const updated = updateAppVersion(text, 'ios', { name: '2.1.0', buildNumber: 4 });
    expect(updated).toBe(
      appJson({ version: '1.0.0', ios: { version: '2.1.0', buildNumber: '4' } }),
    );
  });

  it('accepts an app without a counter', () => {
    expect(parseAppVersion(appJson({ version: '1.0.0' }), 'android').buildNumber).toBeUndefined();
  });

  it.each([
    ['invalid JSON', '{', 'not valid JSON'],
    ['no expo object', '{}', '"expo" object'],
    ['no version', appJson({}), 'expo.version'],
    ['a wrong counter', appJson({ version: '1.0.0', ios: { buildNumber: '1.2' } }), '"1.2"'],
    ['an empty counter', appJson({ version: '1.0.0', ios: { buildNumber: '' } }), 'above 0'],
  ])('explains %s', (_case, text, message) => {
    expect(() => parseAppVersion(text, 'ios')).toThrow(message);
  });
});

describe('updateAppVersion', () => {
  it('changes only the version and keeps the format', () => {
    const text = '{\r\n\t"expo": {\r\n\t\t"version": "1.0.0",\r\n\t\t"slug": "a"\r\n\t}\r\n}\r\n';
    expect(updateAppVersion(text, 'ios', { name: '1.1.0', buildNumber: 2 })).toBe(
      '{\r\n\t"expo": {\r\n\t\t"version": "1.1.0",\r\n\t\t"slug": "a",\r\n\t\t"ios": {\r\n\t\t\t"buildNumber": "2"\r\n\t\t}\r\n\t}\r\n}\r\n',
    );
  });
});

describe('updateAppVersion on an app.json written by hand', () => {
  // Lists on one line, two fields on the same line and the same field in a plugin:
  // writing the whole object again would change all of them.
  const text = [
    '{ "expo": {',
    '  "plugins": [["a", { "version": "1.0.0", "versionCode": 7 }], "b"],',
    '  "version" : "1.0.0", "slug": "a",',
    '  "android": { "versionCode": 7, "permissions": ["CAMERA", "VIBRATE"] }',
    '}, "version": "1.0.0" }',
    '',
  ].join('\n');

  it('changes nothing else', () => {
    expect(updateAppVersion(text, 'android', { name: '1.1.0', buildNumber: 8 })).toBe(
      text
        .replace('"version" : "1.0.0"', '"version" : "1.1.0"')
        .replace('"versionCode": 7, "permissions"', '"versionCode": 8, "permissions"'),
    );
  });

  it('keeps the byte order mark of some Windows editors', () => {
    const updated = updateAppVersion(`\uFEFF${text}`, 'android', { name: '1.0.0', buildNumber: 8 });
    expect(updated).toBe(
      `\uFEFF${text}`.replace('"versionCode": 7, "permissions"', '"versionCode": 8, "permissions"'),
    );
  });
});

describe('nextVersionNames', () => {
  it('offers patch, minor and major', () => {
    const names = nextVersionNames('1.2.3').map(({ value }) => value);
    expect(names).toEqual(['1.2.4', '1.3.0', '2.0.0']);
  });

  it('does not guess for other formats', () => {
    expect(nextVersionNames('1.2')).toEqual([]);
    expect(nextVersionNames('1.2.3-beta')).toEqual([]);
  });
});

describe('buildWithNewVersion', () => {
  let root: string;
  const read = () => readFile(path.join(root, 'app.json'), 'utf8');

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'elb-'));
    vi.spyOn(console, 'log').mockReturnValue();
    vi.spyOn(console, 'warn').mockReturnValue();
    vi.mocked(select).mockResolvedValue('1.1.0');
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(root, { recursive: true, force: true });
  });

  it('saves the version before building, because Expo reads it from app.json', async () => {
    await writeFile(
      path.join(root, 'app.json'),
      appJson({ version: '1.0.0', android: { versionCode: 7 } }),
    );
    await buildWithNewVersion(root, 'android', async (version) => {
      expect(version).toEqual({ name: '1.1.0', buildNumber: 8 });
      expect(await readAppVersion(root, 'android')).toEqual(version);
    });
    expect(await readAppVersion(root, 'android')).toEqual({ name: '1.1.0', buildNumber: 8 });
  });

  it.each([
    ['with a counter', { version: '1.0.0', android: { package: 'a', versionCode: 7 } }],
    ['without a counter', { version: '1.0.0', android: { package: 'a' } }],
  ])('puts app.json back when the build fails: %s', async (_case, expo) => {
    await writeFile(path.join(root, 'app.json'), appJson(expo));
    const failure = () => Promise.reject(new Error('Gradle failed'));
    await expect(buildWithNewVersion(root, 'android', failure)).rejects.toThrow('Gradle failed');
    expect(await read()).toBe(appJson(expo));
  });

  it('puts back only the version when something else changed app.json', async () => {
    const expo = { version: '1.0.0', android: { versionCode: 7 } };
    await writeFile(path.join(root, 'app.json'), appJson(expo));
    const failure = async () => {
      const changed = JSON.parse(await read()) as { expo: object };
      await writeFile(path.join(root, 'app.json'), appJson({ ...changed.expo, slug: 'new' }));
      throw new Error('Gradle failed');
    };
    await expect(buildWithNewVersion(root, 'android', failure)).rejects.toThrow('Gradle failed');
    expect(await read()).toBe(appJson({ ...expo, slug: 'new' }));
  });

  it('explains that app.json is missing', async () => {
    await expect(buildWithNewVersion(root, 'android', vi.fn())).rejects.toThrow(
      'app.json was not found',
    );
  });
});
