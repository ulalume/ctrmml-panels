/** Each SSG-EG type over four passes of the envelope, as polyline points: 0 to
 * 4 across, full volume at the top. */
const WAVEFORMS = [
  "0,0 1,1 1,0 2,1 2,0 3,1 3,0 4,1",
  "0,0 1,1 4,1",
  "0,0 1,1 2,0 3,1 4,0",
  "0,0 1,1 1,0 4,0",
  "0,1 1,0 1,1 2,0 2,1 3,0 3,1 4,0 4,1",
  "0,1 1,0 4,0",
  "0,1 1,0 2,1 3,0 4,1",
  "0,1 1,0 1,1 4,1",
];

/** The waveform as SVG markup, stretched over its box by the stylesheet. */
export function ssgWaveformSvg(type: number): string {
  return `
    <svg class="fm-editor-ssg-waveform" viewBox="0 0 4 1" preserveAspectRatio="none">
      <path d="M0 .5H4"/>
      <polyline points="${WAVEFORMS[type]}"/>
    </svg>`;
}
