import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const TEMPLATE = fileURLToPath(new URL('./template.html', import.meta.url));

/** Inline the stats into the single-file HTML story (no server, no network). */
export function render(stats) {
  const json = JSON.stringify(stats).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, ' ');
  return fs.readFileSync(TEMPLATE, 'utf8').replace('/*__DATA__*/null', () => json).replace('__TITLE__', `Dev Wrapped ${stats.meta.year}`);
}
