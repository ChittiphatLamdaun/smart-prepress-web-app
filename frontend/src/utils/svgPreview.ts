export const MAX_SVG_PREVIEW_PX = 2048;

/**
 * Compute crisp offscreen bitmap canvas dimensions for caching an SVG artwork on Konva.
 * Always scales the longest edge up/down to `maxSidePx` (default 2048px) so small mm-sized
 * SVGs render sharp while oversized multi-thousand-path DSLR SVGs stay fast & GPU-friendly.
 */
export function computeSvgPreviewCanvasSize(
  naturalW: number,
  naturalH: number,
  fallbackW = 1024,
  fallbackH = 1024,
  maxSidePx = MAX_SVG_PREVIEW_PX
): { width: number; height: number } {
  const baseW = naturalW > 0 ? naturalW : Math.max(1, fallbackW);
  const baseH = naturalH > 0 ? naturalH : Math.max(1, fallbackH);
  const longest = Math.max(baseW, baseH, 1);
  const scale = maxSidePx / longest;
  return {
    width: Math.max(1, Math.min(maxSidePx, Math.round(baseW * scale))),
    height: Math.max(1, Math.min(maxSidePx, Math.round(baseH * scale))),
  };
}
