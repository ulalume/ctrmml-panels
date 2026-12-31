/** What the panels show of a WAV file. */

import { parseWavInfo } from "../audio/wav-convert";
import { formatDuration, formatHz, formatSize } from "../utils/format-utils";

const COLUMNS = 300;

/** The highest and lowest sample of each column, as SVG markup for a
 * `.waveform`. */
export function waveformSvg(samples: Float32Array): string {
  const columns = Array.from({ length: COLUMNS }, (_, x) => {
    const at = (column: number) =>
      Math.floor((column * samples.length) / COLUMNS);
    const part = samples.subarray(at(x), Math.max(at(x) + 1, at(x + 1)));
    let [low, high] = [0, 0];
    for (const sample of part) {
      low = Math.min(low, sample);
      high = Math.max(high, sample);
    }
    const y = (value: number) => (50 - value * 48).toFixed(1);
    return `M${x + 0.5} ${y(high)}V${y(low - 0.01)}`;
  });
  return `<svg viewBox="0 0 ${COLUMNS} 100" preserveAspectRatio="none"><path d="${columns.join("")}"/></svg>`;
}

export function formatWavLine(data: ArrayBuffer): string {
  const info = parseWavInfo(data);
  if (!info) return "";
  const { sampleRate, channels, bitDepth, dataSize } = info;
  const bytesPerSecond = (bitDepth / 8) * channels * sampleRate;
  return [
    formatHz(sampleRate),
    channels > 1 ? "stereo" : "mono",
    `${bitDepth}-bit`,
    formatDuration(sampleRate > 0 ? dataSize / bytesPerSecond : 0),
    formatSize(data.byteLength),
  ].join(" · ");
}
