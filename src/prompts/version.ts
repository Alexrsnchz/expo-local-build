import { select } from '@inquirer/prompts';

/** Asks whether to raise the version that the users see. Returns the chosen one. */
export function promptForVersionName(current: string): Promise<string> {
  return select({
    message: 'Which version is it?',
    choices: [
      { value: current, name: `${current} (the same)` },
      ...nextVersionNames(current).map(({ value, kind }) => ({
        value,
        name: `${value} (${kind})`,
      })),
    ],
  });
}

/**
 * The possible next versions. Empty for a version without three numbers, which
 * stores accept: nobody can tell how such a project counts.
 */
export function nextVersionNames(current: string): { value: string; kind: string }[] {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(current);
  if (!match) return [];
  const [major = 0, minor = 0, patch = 0] = match.slice(1).map(Number);
  return [
    { value: [major, minor, patch + 1].join('.'), kind: 'patch: only fixes' },
    { value: [major, minor + 1, 0].join('.'), kind: 'minor: something new' },
    { value: [major + 1, 0, 0].join('.'), kind: 'major: a big change' },
  ];
}
