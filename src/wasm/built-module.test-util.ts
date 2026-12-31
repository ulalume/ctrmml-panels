/** The built wasm modules, for tests. */

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { initLangCore } from './lang-core';

export const DIST = join(import.meta.dirname, '../../dist');

/** The factory `name` of the Emscripten module in `path`.js and `path`.wasm, for Node. */
export function moduleFactory<T>(
  name: string,
  path: string,
): (options?: object) => Promise<T> {
  const wasm = readFileSync(`${path}.wasm`);
  const fetchWasm = async () =>
    new Response(wasm, { headers: { 'Content-Type': 'application/wasm' } });
  const js = readFileSync(`${path}.js`, 'utf8');
  const evaluate = new Function('fetch', 'require', '__dirname', `${js}\nreturn ${name};`);
  const factory = evaluate(fetchWasm, createRequire(import.meta.url), dirname(path));
  return (options) => factory({ printErr: () => {}, ...options });
}

/** Publish a factory as the global its lazy loader looks for. */
export function install(name: string, path: string): void {
  Object.assign(globalThis, { [name]: moduleFactory(name, path) });
}
export const installYm2612 = () => install('createYm2612Module', join(DIST, 'ym2612_format'));

export const loadLangCore = (): Promise<void> =>
  initLangCore(readFileSync(join(DIST, 'ctrmml_lang_wasm_bg.wasm')));
