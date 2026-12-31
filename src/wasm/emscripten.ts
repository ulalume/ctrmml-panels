/** Loading and calling Emscripten modules. */

export interface EmscriptenModule {
  stringToUTF8(str: string, outPtr: number, maxBytesToWrite: number): void;
  lengthBytesUTF8(str: string): number;
  UTF8ToString(ptr: number): string;
  // Growing the heap replaces the views: read them after the last allocation.
  HEAPU8: Uint8Array;
  HEAPU32: Uint32Array;
  _malloc(size: number): number;
  _free(ptr: number): void;
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });
}

/**
 * A loader of one shared module instance. The script at `scriptUrl()` is loaded
 * unless the factory is a global already; after a failure the next call tries
 * again. Without a `wasmUrl()` the wasm file is beside the script.
 */
export function moduleLoader<T>(
  factoryName: string,
  scriptUrl: () => string,
  wasmUrl?: () => string | undefined,
): () => Promise<T> {
  const globals = globalThis as Record<string, unknown>;
  let instance: Promise<T> | null = null;

  async function load(): Promise<T> {
    if (!globals[factoryName]) await loadScript(scriptUrl());
    const factory = globals[factoryName] as
      | ((options: { locateFile?: () => string }) => Promise<T>)
      | undefined;
    if (!factory) throw new Error(`${factoryName} not found in ${scriptUrl()}`);
    const wasm = wasmUrl?.();
    return factory(wasm ? { locateFile: () => wasm } : {});
  }
  return () =>
    (instance ??= load().catch((error: unknown) => {
      instance = null;
      throw error;
    }));
}

/** The value of a JSON string on the heap. */
export function readJson<T>(mod: EmscriptenModule, ptr: number): T {
  return JSON.parse(mod.UTF8ToString(ptr)) as T;
}

/** Heap memory for the arguments of one call. */
export class Scratch {
  private readonly mod: EmscriptenModule;
  private readonly ptrs: number[] = [];

  constructor(mod: EmscriptenModule) {
    this.mod = mod;
  }

  alloc(size: number): number {
    const ptr = this.mod._malloc(size);
    this.ptrs.push(ptr);
    return ptr;
  }

  bytes(data: Uint8Array): number {
    const ptr = this.alloc(data.byteLength || 1);
    this.mod.HEAPU8.set(data, ptr);
    return ptr;
  }

  string(text: string): number {
    const size = this.mod.lengthBytesUTF8(text) + 1;
    const ptr = this.alloc(size);
    this.mod.stringToUTF8(text, ptr, size);
    return ptr;
  }

  /** A `char *[]`. */
  strings(texts: readonly string[]): number {
    const items = texts.map((text) => this.string(text));
    const ptr = this.alloc(items.length * 4);
    this.mod.HEAPU32.set(items, ptr >> 2);
    return ptr;
  }

  /** A zeroed 4-byte out-parameter, read back with `mod.HEAPU32[ptr >> 2]`. */
  slot(): number {
    const ptr = this.alloc(4);
    this.mod.HEAPU32[ptr >> 2] = 0;
    return ptr;
  }

  free(): void {
    for (const ptr of this.ptrs) this.mod._free(ptr);
  }
}

/** Run `call` with heap memory that is freed when it returns. */
export function withScratch<T>(mod: EmscriptenModule, call: (scratch: Scratch) => T): T {
  const scratch = new Scratch(mod);
  try {
    return call(scratch);
  } finally {
    scratch.free();
  }
}
