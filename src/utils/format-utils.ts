/** Shared formatting utilities for audio UI components. */

export function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const formatHz = (hz: number): string => `${hz.toLocaleString()} Hz`;

/** The lines of a message side by side. */
export const joinLines = (message: string): string =>
  message
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join("  ");
