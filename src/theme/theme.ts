/** Dispatched on `document` when the active theme changes. */
export const APP_THEME_CHANGE_EVENT = 'app-theme-change';

/** Values read since the last theme change; canvases ask for them every frame. */
const values = new Map<string, string>();

/**
 * Shows a theme: `data-theme` of the page picks the variables. Also to be
 * called when the variables have changed while the name has not.
 */
export function setTheme(name: string): void {
  document.documentElement.dataset.theme = name;
  values.clear();
  document.dispatchEvent(new CustomEvent(APP_THEME_CHANGE_EVENT));
}

/** The value of a theme CSS variable; short hex colors come back expanded. */
export function themeVar(name: `--${string}`): string {
  let value = values.get(name);
  if (value === undefined) {
    value = getComputedStyle(document.documentElement)
      .getPropertyValue(name)
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/^#[0-9a-f]{3,4}$/i, (hex) => hex.replace(/\w/g, '$&$&'));
    values.set(name, value);
  }
  return value;
}

/** Tracks A to P. */
const TRACK_COLORS = [
  '--track-fm1',
  '--track-fm2',
  '--track-fm3',
  '--track-fm4',
  '--track-fm5',
  '--track-fm6',
  '--track-psg1',
  '--track-psg2',
  '--track-psg3',
  '--track-noise',
  '--track-pcm2',
  '--track-pcm3',
  '--track-fm3a',
  '--track-fm3b',
  '--track-fm3c',
  '--track-fm3d',
] as const;

/** The color of a track; ids after P start over. */
export function trackColor(trackId: number): string {
  return themeVar(TRACK_COLORS[trackId % TRACK_COLORS.length]);
}
