import { roundMm } from '@/utils/units';

export interface RectBoundsMm {
  minXMm: number;
  minYMm: number;
  maxXMm: number;
  maxYMm: number;
}

/**
 * Normalize an angle in degrees to the intuitive [-180, 180] range (e.g. 315 -> -45).
 */
export function normalizeAngleDeg(deg: number): number {
  let a = ((deg % 360) + 360) % 360;
  if (a > 180) a -= 360;
  if (Object.is(a, -0)) return 0;
  return roundMm(a, 1);
}

/**
 * Snap angle to 45° when Shift is held, 22.5° when cursor is inside the protractor ring,
 * or 1° fine degree steps when cursor is outside the ring (Tinkercad behavior).
 */
export function snapProtractorAngleDeg(
  deg: number,
  options: { shiftPressed: boolean; isInsideRing: boolean }
): number {
  const step = options.shiftPressed ? 45 : options.isInsideRing ? 22.5 : 1;
  return normalizeAngleDeg(Math.round(deg / step) * step);
}

/**
 * Snap angle to 45° increments when Shift is held, or integer 1° steps otherwise.
 */
export function snapRotationDeg(deg: number, shiftPressed: boolean): number {
  return snapProtractorAngleDeg(deg, { shiftPressed, isInsideRing: false });
}

/**
 * Compute world center (cx, cy) of an item using Konva's top-left anchor + CW rotation.
 */
export function computeCenterFromTopLeftMm(
  xMm: number,
  yMm: number,
  widthMm: number,
  heightMm: number,
  rotationDeg: number
): { cxMm: number; cyMm: number } {
  const rad = (rotationDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const hw = widthMm / 2;
  const hh = heightMm / 2;
  return {
    cxMm: roundMm(xMm + hw * c - hh * s, 3),
    cyMm: roundMm(yMm + hw * s + hh * c, 3),
  };
}

/**
 * Given a top-left anchored box rotating from oldDeg to newDeg, compute the new top-left (xMm, yMm)
 * so the box rotates cleanly around its own visual center.
 */
export function rotateTopLeftAroundCenterMm(
  xMm: number,
  yMm: number,
  widthMm: number,
  heightMm: number,
  oldDeg: number,
  newDeg: number
): { xMm: number; yMm: number; rotationDeg: number } {
  const { cxMm, cyMm } = computeCenterFromTopLeftMm(xMm, yMm, widthMm, heightMm, oldDeg);
  const rad = (newDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const hw = widthMm / 2;
  const hh = heightMm / 2;
  return {
    xMm: roundMm(cxMm - (hw * c - hh * s), 2),
    yMm: roundMm(cyMm - (hw * s + hh * c), 2),
    rotationDeg: normalizeAngleDeg(newDeg),
  };
}

/**
 * Axis-aligned bounding box of a rotated top-left anchored rectangle in mm.
 */
export function computeRotatedBoundsMm(
  xMm: number,
  yMm: number,
  widthMm: number,
  heightMm: number,
  rotationDeg: number
): RectBoundsMm {
  const rad = (rotationDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const corners = [
    { lx: 0, ly: 0 },
    { lx: widthMm, ly: 0 },
    { lx: widthMm, ly: heightMm },
    { lx: 0, ly: heightMm },
  ].map(({ lx, ly }) => ({
    x: xMm + lx * c - ly * s,
    y: yMm + lx * s + ly * c,
  }));

  return {
    minXMm: Math.min(...corners.map((p) => p.x)),
    minYMm: Math.min(...corners.map((p) => p.y)),
    maxXMm: Math.max(...corners.map((p) => p.x)),
    maxYMm: Math.max(...corners.map((p) => p.y)),
  };
}
