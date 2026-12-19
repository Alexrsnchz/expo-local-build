import { writeFile } from 'node:fs/promises';

import { defineConfig } from 'tsup';

import { createJsonSchema } from './src/config/schema.js';

export default defineConfig({
  entry: ['src/cli.ts'],
  // The package is "type": "module", so a CommonJS build would never be used.
  format: ['esm'],
  // Oldest Node major allowed by "engines" in package.json.
  target: 'node22',
  platform: 'node',
  clean: true,
  // Readable stack traces in bug reports matter more than a few saved KB.
  sourcemap: true,
  // This is a CLI, not a library: nobody imports it, so no .d.ts files.
  dts: false,
  // Generated on every build, so the published schema always matches the zod one.
  async onSuccess() {
    await writeFile('schema.json', `${JSON.stringify(createJsonSchema(), null, 2)}\n`);
  },
});
