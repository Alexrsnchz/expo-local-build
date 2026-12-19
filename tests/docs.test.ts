import { readFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import { parseConfig } from '../src/config/load.js';
import { createJsonSchema } from '../src/config/schema.js';

const docs = await readFile(new URL('../BUILDS.md', import.meta.url), 'utf8');

/** Names of all the fields in a JSON Schema, at any depth. */
function fieldNames(schema: unknown): string[] {
  if (typeof schema !== 'object' || schema === null) return [];
  const properties = 'properties' in schema ? Object.keys(schema.properties as object) : [];
  return [...properties, ...Object.values(schema).flatMap(fieldNames)];
}

// BUILDS.md is written by hand. These tests catch it falling behind the schema.
describe('BUILDS.md', () => {
  const examples = [...docs.matchAll(/```json\n([\s\S]*?)```/g)].map(([, json = '']) => json);
  const configs = examples.filter((json) => json.includes('"profiles"'));

  it('contains valid example configs', () => {
    expect(configs.length).toBeGreaterThan(0);
    for (const config of configs) expect(() => parseConfig(config)).not.toThrow();
  });

  it('documents every field', () => {
    const names = [...new Set(fieldNames(createJsonSchema()))];
    expect(names).toContain('targets');
    expect(names.filter((name) => !docs.includes(`\`${name}\``))).toEqual([]);
  });
});
