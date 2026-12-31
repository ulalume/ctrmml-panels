interface ParsedCssColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseCssColor(color: string): ParsedCssColor | null {
  const trimmed = color.trim();
  const hex = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(trimmed);
  if (hex) {
    const rgb = hex[1];
    const alpha = hex[2];
    return {
      r: parseInt(rgb.slice(0, 2), 16),
      g: parseInt(rgb.slice(2, 4), 16),
      b: parseInt(rgb.slice(4, 6), 16),
      a: alpha ? parseInt(alpha, 16) / 255 : 1,
    };
  }

  const rgba =
    /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*([\d.]+))?\s*\)$/.exec(
      trimmed,
    );
  if (rgba) {
    return {
      r: Number(rgba[1]),
      g: Number(rgba[2]),
      b: Number(rgba[3]),
      a: rgba[4] ? Number(rgba[4]) : 1,
    };
  }

  const hsla =
    /^hsla?\(\s*([\d.]+)\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%(?:\s*,\s*([\d.]+))?\s*\)$/.exec(
      trimmed,
    );
  if (hsla) {
    const [hue, saturation, lightness] = hsla.slice(1, 4).map(Number);
    const l = lightness / 100;
    const range = (saturation / 100) * Math.min(l, 1 - l);
    const channel = (offset: number): number => {
      const k = (offset + hue / 30) % 12;
      return 255 * (l - range * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
    };
    return {
      r: channel(0),
      g: channel(8),
      b: channel(4),
      a: hsla[4] ? Number(hsla[4]) : 1,
    };
  }

  return null;
}

export function cssColorToHex(color: string): string {
  const parsed = parseCssColor(color);
  if (!parsed) return "#888888";
  const toHex = (value: number): string =>
    Math.max(0, Math.min(255, Math.round(value)))
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(parsed.r)}${toHex(parsed.g)}${toHex(parsed.b)}`;
}

export function withAlpha(color: string, alpha: number): string {
  const parsed = parseCssColor(color);
  if (!parsed) return color;
  const clampedAlpha = Math.max(0, Math.min(1, alpha));
  return `rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, ${clampedAlpha})`;
}
