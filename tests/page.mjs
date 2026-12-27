// Loads some of the page's own scripts for a test, without a browser.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

export function page(files, names, extra = {}) {
  const code = files.map((f) => readFileSync(new URL(`../web/js/${f}.js`, import.meta.url), 'utf8')).join('\n');
  const globals = { URL, URLSearchParams, AbortSignal, performance, Event, EventTarget, TextDecoder, DecompressionStream, Response, Blob, TransformStream, console, setTimeout, clearTimeout, ...extra };
  return vm.runInNewContext(`${code};({ ${names.join(', ')} })`, globals);
}

/** Values made inside the page's own world, as plain ones that can be compared. */
export const bare = (value) => JSON.parse(JSON.stringify(value));

/** For pages that wait before trying again: a test does not have to. */
export const soon = (run) => setTimeout(run, 0);
/** Lets everything that is on its way arrive. */
export const settle = () => new Promise((done) => { setTimeout(done, 20); });

/** As much of a page's element as the scripts under test touch. */
export class Part extends EventTarget {
  attributes = new Map();
  children = [];
  style = {};
  classList = { toggle() {} };
  textContent = '';
  hidden = false;
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }
  append(...kids) { this.children.push(...kids); }
  replaceChildren(...kids) { this.children = kids; }
  animate() {}
  get src() { return this.attributes.get('src') ?? ''; }
  set src(value) { this.attributes.set('src', value); }
}

export class Sound extends Part {
  paused = true;
  ended = false;
  seeking = false;
  readyState = 0;
  currentTime = 0;
  duration = NaN;
  error = null;
  async play() { this.paused = false; }
  pause() { this.paused = true; }
  load() { Object.assign(this, { paused: true, readyState: 0, currentTime: 0, error: null }); }
  /** What the browser says once `src` can be heard. */
  arrives() { this.readyState = 4; this.dispatchEvent(new Event('canplay')); this.dispatchEvent(new Event('playing')); }
}
