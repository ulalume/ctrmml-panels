# ctrmml-panels

Panels that edit and show [ctrmml](https://github.com/superctr/ctrmml) songs: the instrument editors with a preview keyboard, the MML help, the license form, the piano roll and the export view.

## Install

```sh
npm install https://github.com/ulalume/ctrmml-panels/releases/download/v0.1.0/ctrmml-panels-0.1.0.tgz
```

The package has TypeScript sources and style sheets for a bundler, and the built wasm modules in `dist/`.

## Usage

```ts
import "ctrmml-panels/styles/theme.css";
import "ctrmml-panels/styles/base.css";
import "ctrmml-panels/styles/components.css";

setAssetUrls({ playerWorklet, playerWasm, ym2612Js });
await initLangCore();
const synth = new PreviewSynth();
void synth.init().then(() => startPreview());
startAudioOnGestures();

const panel = createInstrumentsPanel(host, { synth });
document.body.append(panel.container, panel.keyboard.container);
panel.onFile();
```

- `host` is the app's `SongHost` (`panels/song-host.ts`). It tells the panel what happens to the text with `onFile()`, `onCursor()` and `onEdit()`.
- The style sheets come in this order, before those that the panels import.
- `setTheme()` tells the canvases that the variables of `theme.css` changed.
- The icons are elements with the classes `codicon codicon-<name>`. The page has the codicon font and its style sheet.

## Build

Needs Emscripten, CMake and wasm-pack.

```sh
npm ci
npm run build:wasm
npm run typecheck
npm test
```

## License

MIT. The licenses of the components are in [licenses/THIRD_PARTY_NOTICES.md](licenses/THIRD_PARTY_NOTICES.md).
