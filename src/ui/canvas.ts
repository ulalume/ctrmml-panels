/** A canvas ready to be drawn on in CSS pixels. */
export interface CanvasFrame {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
}

/** Match the bitmap to the canvas' CSS box and clear it; null while it has no
 * box. */
export function beginCanvasFrame(
  canvas: HTMLCanvasElement,
): CanvasFrame | null {
  const { width, height } = canvas.getBoundingClientRect();
  const ctx = canvas.getContext("2d");
  if (!ctx || width <= 0 || height <= 0) return null;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  ctx.scale(dpr, dpr);
  return { ctx, width, height };
}
