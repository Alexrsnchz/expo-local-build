import { styleText } from 'node:util';

import type { CheckReport } from './types.js';

/** Turns the results into the lines shown to the user. */
export function formatReports(reports: readonly CheckReport[]): string {
  return reports.map(formatReport).join('\n');
}

function formatReport({ name, result }: CheckReport): string {
  switch (result.status) {
    case 'ok':
      return `${styleText('green', '✔')} ${name}`;
    case 'skipped':
      return styleText('dim', `- ${name} (not checked: ${result.reason})`);
    case 'warning':
    case 'error': {
      const mark = result.status === 'error' ? styleText('red', '✖') : styleText('yellow', '⚠');
      return `${mark} ${name}: ${result.problem}\n    Fix: ${result.fix}`;
    }
  }
}
