/** The PCM instrument editor: the WAV with its start, and the rate. */

import "../styles/pcm-editor.css";
import { DRIVER_STEPS, driverRate, driverStep } from "../audio/driver-rate";
import { parseWavInfo, readWavSamples } from "../audio/wav-convert";
import { formatHz } from "../utils/format-utils";
import { readPcm, writePcm, type PcmDefinition } from "../wasm/lang-core";
import { createCodicon } from "./codicon";
import { el, setVisible } from "./dom";
import { onPointerDrag } from "./pointer-drag";
import { formatWavLine, waveformSvg } from "./waveform";

/** Hz. */
const MIN_SLIDER_RATE = 2000;
const MAX_SLIDER_RATE = 17500;
const SLIDER_STEP = 50;
const MIN_RATE = 500;
const MAX_RATE = 65535;

const NO_PCM: PcmDefinition = { path: "", rate: null, offset: 0 };

/** What the panel shows of a WAV. */
interface Wav {
  line: string;
  rate: number;
  samples: number;
  picture: string;
}

function readWav(data: ArrayBuffer): Wav | null {
  const info = parseWavInfo(data);
  if (!info) return null;
  const samples = readWavSamples(data);
  return {
    line: formatWavLine(data),
    rate: info.sampleRate,
    samples: samples.length,
    picture: waveformSvg(samples),
  };
}

function createNumberField(
  label: string,
  onSet: (value: number | null) => void,
) {
  const input = el("input", "field code-text pcm-editor-number");
  input.type = "number";
  input.setAttribute("aria-label", label);
  input.addEventListener("change", () =>
    onSet(input.value === "" ? null : Math.round(input.valueAsNumber)),
  );
  return input;
}

export function createPcmEditorPanel() {
  let definition = "";
  let pcm = NO_PCM;
  let wav: Wav | null = null;
  let isDriver = false;
  let readOnly = false;
  /** Hz. It stays while the slider is moved. */
  let sliderEnd = MAX_SLIDER_RATE;

  const pathEl = el("div", "ellipsis");
  const editWav = el("button", "instrument-btn", "Edit WAV...");
  editWav.title = "Change the sample rate of the file";
  editWav.addEventListener("click", () => panel.onEditWav?.());
  const info = el("div", "muted pcm-editor-info");

  const start = el("div", "pcm-editor-start");
  const picture = el("div", "pcm-editor-picture");
  const wave = el("div", "waveform pcm-editor-wave", picture, start);

  const offsetField = createNumberField("Offset", (value) => {
    setOffset(value ?? 0);
    commit();
  });
  const rateSlider = el("input");
  rateSlider.type = "range";
  rateSlider.setAttribute("aria-label", "Rate");
  const rateField = createNumberField("Rate", (value) => {
    setRate(
      value === null ? null : Math.max(MIN_RATE, Math.min(MAX_RATE, value)),
    );
    fitSlider();
    commit();
  });
  const driverNote = el("div", "muted pcm-editor-note");
  const play = el("button", "action-btn", createCodicon("play"), "Play");
  play.addEventListener("click", () => panel.onPlay?.());

  const content = el(
    "div",
    "col pcm-editor-content",
    wave,
    el(
      "div",
      "row pcm-editor-row",
      el("label", "muted", "Offset"),
      el("span", "pcm-editor-space"),
      offsetField,
      el("span", "muted pcm-editor-unit", "samples"),
    ),
    el(
      "div",
      "row fm-editor-param-row pcm-editor-row",
      el("label", "muted", "Rate"),
      rateSlider,
      rateField,
      el("span", "muted pcm-editor-unit", "Hz"),
    ),
    driverNote,
    play,
  );

  /** Takes a new text over. */
  function write(text: string): void {
    if (text === definition) return;
    definition = text;
    pcm = readPcm(text) ?? NO_PCM;
    show();
    panel.onChange?.(text);
  }

  function commit(): void {
    show();
    panel.onCommit?.();
  }

  function setOffset(value: number): void {
    const last = wav ? Math.max(0, wav.samples - 1) : Infinity;
    const offset = Math.max(0, Math.min(last, value));
    write(writePcm(definition, { ...pcm, offset }));
  }

  /** The file's own rate needs no parameter. */
  function setRate(value: number | null): void {
    const rate = value === wav?.rate ? null : value;
    write(writePcm(definition, { ...pcm, rate }));
  }

  rateSlider.addEventListener("input", () => {
    const value = rateSlider.valueAsNumber;
    const own = wav?.rate ?? 0;
    if (isDriver) setRate(value === driverStep(own) ? null : driverRate(value));
    else setRate(Math.abs(value - own) <= SLIDER_STEP * 2 ? null : value);
  });
  rateSlider.addEventListener("change", commit);

  onPointerDrag(wave, (event) => {
    if (readOnly || !wav) return null;
    const { samples } = wav;
    const { left, width } = wave.getBoundingClientRect();
    const move = ({ clientX }: PointerEvent) =>
      setOffset(Math.round(((clientX - left) / width) * samples));
    move(event);
    return { move, end: commit };
  });

  /** Makes the slider reach the rate that is set and that of the file. */
  function fitSlider(): void {
    sliderEnd = Math.max(MAX_SLIDER_RATE, wav?.rate ?? 0, pcm.rate ?? 0);
  }

  function show(): void {
    const own = wav?.rate ?? null;
    const rate = pcm.rate ?? own ?? MAX_SLIDER_RATE;
    start.style.left = `${wav ? (pcm.offset / wav.samples) * 100 : 0}%`;
    offsetField.value = String(pcm.offset);
    rateField.value = String(pcm.rate ?? own ?? "");
    const [min, max, step, value] = isDriver
      ? [1, DRIVER_STEPS, 1, driverStep(rate)]
      : [MIN_SLIDER_RATE, sliderEnd, SLIDER_STEP, rate];
    Object.assign(rateSlider, {
      min: String(min),
      max: String(max),
      step: String(step),
      value: String(value),
    });
    const played = driverRate(driverStep(rate));
    setVisible(driverNote, isDriver && Math.abs(played - rate) > 1);
    driverNote.textContent = `MDSDRV plays it at ${formatHz(played)}`;
  }

  const panel = {
    container: el(
      "div",
      "col pcm-editor-container",
      pathEl,
      info,
      content,
    ),
    editWav,
    onChange: null as ((definition: string) => void) | null,
    /** Called at the end of an interaction, to mark an undo boundary. */
    onCommit: null as (() => void) | null,
    onPlay: null as (() => void) | null,
    onEditWav: null as (() => void) | null,

    /** `data` is the file, if there is one; `platform` is that of the song. */
    update(next: string, data: ArrayBuffer | null, platform: string): void {
      definition = next;
      pcm = readPcm(next) ?? NO_PCM;
      wav = data && readWav(data);
      isDriver = platform === "mdsdrv";
      pathEl.textContent = pathEl.title = pcm.path || "No file";
      info.textContent = wav
        ? wav.line
        : data
          ? "The file cannot be read"
          : "File not found";
      info.classList.toggle("pcm-editor-problem", !wav);
      picture.innerHTML = wav?.picture ?? "";
      editWav.disabled = !data;
      setVisible(content, !!wav);
      fitSlider();
      show();
    },

    setReadOnly(next: boolean): void {
      readOnly = next;
      for (const input of [offsetField, rateSlider, rateField])
        input.disabled = readOnly;
      wave.classList.toggle("read-only", readOnly);
    },
  };
  return panel;
}
