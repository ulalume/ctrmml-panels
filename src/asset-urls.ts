/** Where the files are that the panels load when they first need them. */

export interface AssetUrls {
  /** `audio/player-worklet.ts`, bundled as a script for an audio worklet. */
  playerWorklet: string;
  /** `ctrmml_player.wasm`, or a module with the same exports. */
  playerWasm: string;
  ym2612Js: string;
  /** `ym2612_format.wasm`; left out, it is beside the script. */
  ym2612Wasm?: string;
  /** The wasm file of the language core; left out, it is found by `import.meta.url`. */
  langCore?: string;
}

let urls: AssetUrls | undefined;

/** To be called once, before anything else of this package is used. */
export function setAssetUrls(assets: AssetUrls): void {
  urls = assets;
}

export function assetUrl(name: "playerWorklet" | "playerWasm" | "ym2612Js"): string {
  if (!urls) throw new Error("setAssetUrls() has not been called.");
  return urls[name];
}

export const langCoreUrl = (): string | undefined => urls?.langCore;
export const ym2612WasmUrl = (): string | undefined => urls?.ym2612Wasm;
