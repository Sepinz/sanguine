// Loads some of the page's own scripts for a test, without a browser.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

export function page(files, names, extra = {}) {
  const code = files.map((f) => readFileSync(new URL(`../web/js/${f}.js`, import.meta.url), 'utf8')).join('\n');
  const globals = { URL, AbortSignal, TextDecoder, DecompressionStream, Response, Blob, TransformStream, console, setTimeout, clearTimeout, ...extra };
  return vm.runInNewContext(`${code};({ ${names.join(', ')} })`, globals);
}

/** Values made inside the page's own world, as plain ones that can be compared. */
export const bare = (value) => JSON.parse(JSON.stringify(value));
