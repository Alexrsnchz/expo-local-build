import { select } from '@inquirer/prompts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { parseConfig } from '../src/config/load.js';
import { promptForSelection } from '../src/prompts/selection.js';

vi.mock('@inquirer/prompts', () => ({ select: vi.fn() }));
const selectMock = vi.mocked(select);

const targets = ['emulator', 'device'];
const fullConfig = parseConfig(
  JSON.stringify({
    profiles: { development: { targets }, preview: { targets }, production: {} },
  }),
);

/** Values offered in each question so far. */
const offered = () =>
  selectMock.mock.calls.map(([{ choices }]) =>
    (choices as { value: unknown }[]).map(({ value }) => value),
  );

describe('promptForSelection', () => {
  beforeEach(() => {
    selectMock.mockReset();
  });

  it('asks for profile, platform and target', async () => {
    selectMock
      .mockResolvedValueOnce('preview')
      .mockResolvedValueOnce('android')
      .mockResolvedValueOnce('device');
    expect(await promptForSelection(fullConfig)).toEqual({
      profile: 'preview',
      platform: 'android',
      target: 'device',
    });
    expect(offered()).toEqual([
      ['development', 'preview', 'production'],
      ['android', 'ios'],
      ['emulator', 'device', 'file'],
    ]);
  });

  it('does not offer a file on iOS, where it could not be installed', async () => {
    selectMock
      .mockResolvedValueOnce('preview')
      .mockResolvedValueOnce('ios')
      .mockResolvedValueOnce('device');
    await promptForSelection(fullConfig);
    expect(offered()[2]).toEqual(['emulator', 'device']);
  });

  it('does not offer a file when the config leaves devices out', async () => {
    const config = parseConfig(
      JSON.stringify({ profiles: { preview: { targets: ['emulator'] } } }),
    );
    selectMock
      .mockResolvedValueOnce('preview')
      .mockResolvedValueOnce('android')
      .mockResolvedValueOnce('emulator');
    await promptForSelection(config);
    expect(offered()[2]).toEqual(['emulator']);
  });

  it('does not ask for a target in production', async () => {
    selectMock.mockResolvedValueOnce('production').mockResolvedValueOnce('ios');
    expect(await promptForSelection(fullConfig)).toEqual({
      profile: 'production',
      platform: 'ios',
    });
    expect(selectMock).toHaveBeenCalledTimes(2);
  });

  it('offers only what the config contains', async () => {
    const config = parseConfig(
      JSON.stringify({
        platforms: ['android'],
        profiles: { preview: { targets: ['device'] } },
      }),
    );
    selectMock
      .mockResolvedValueOnce('preview')
      .mockResolvedValueOnce('android')
      .mockResolvedValueOnce('device');
    await promptForSelection(config);
    expect(offered()).toEqual([['preview'], ['android'], ['device', 'file']]);
  });
});
