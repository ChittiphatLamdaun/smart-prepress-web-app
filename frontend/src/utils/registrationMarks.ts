import type {
  AutoMarkConfig,
  MarkCorner,
  RegistrationMarkPoint,
  RegistrationMarksResult,
} from '@/types/prepress';

export const DEFAULT_AUTO_MARK_CONFIG: AutoMarkConfig = {
  enabled: true,
  diameterMm: 6,
  insetMm: 5,
  color: '#000000',
};

/**
 * Calculate 4-corner circular registration mark coordinates in millimeters.
 *
 * Confirmed rule: `insetMm` is measured from the paper edge to the OUTER edge
 * of the mark circle, so:
 *   radiusMm = diameterMm / 2
 *   centerOffsetMm = insetMm + radiusMm
 *
 * On A0 (841 x 1189 mm) with diameterMm = 6, insetMm = 5:
 *   centerOffsetMm = 8 mm
 *   top_left     = (8, 8)
 *   top_right    = (833, 8)
 *   bottom_left  = (8, 1181)
 *   bottom_right = (833, 1181)
 */
export function calculateRegistrationMarks(
  paperWidthMm: number,
  paperHeightMm: number,
  config: Pick<AutoMarkConfig, 'diameterMm' | 'insetMm'>
): RegistrationMarksResult {
  const { diameterMm, insetMm } = config;

  if (!Number.isFinite(paperWidthMm) || paperWidthMm <= 0) {
    throw new Error('Paper width in mm must be greater than 0.');
  }
  if (!Number.isFinite(paperHeightMm) || paperHeightMm <= 0) {
    throw new Error('Paper height in mm must be greater than 0.');
  }
  if (!Number.isFinite(diameterMm) || diameterMm <= 0) {
    throw new Error('Mark diameter in mm must be greater than 0.');
  }
  if (!Number.isFinite(insetMm) || insetMm < 0) {
    throw new Error('Mark inset in mm cannot be negative.');
  }

  const minSpanMm = 2 * (insetMm + diameterMm);
  if (paperWidthMm <= minSpanMm || paperHeightMm <= minSpanMm) {
    throw new Error(
      `ขนาดกระดาษ (${paperWidthMm} × ${paperHeightMm} มม.) เล็กเกินไปสำหรับวางจุดมาร์ก 4 มุม (ต้องมากกว่า ${minSpanMm.toFixed(1)} มม.)`
    );
  }

  const radiusMm = diameterMm / 2;
  const centerOffsetMm = insetMm + radiusMm;

  const corners: Array<{ corner: MarkCorner; cxMm: number; cyMm: number }> = [
    { corner: 'top_left', cxMm: centerOffsetMm, cyMm: centerOffsetMm },
    {
      corner: 'top_right',
      cxMm: paperWidthMm - centerOffsetMm,
      cyMm: centerOffsetMm,
    },
    {
      corner: 'bottom_left',
      cxMm: centerOffsetMm,
      cyMm: paperHeightMm - centerOffsetMm,
    },
    {
      corner: 'bottom_right',
      cxMm: paperWidthMm - centerOffsetMm,
      cyMm: paperHeightMm - centerOffsetMm,
    },
  ];

  const marks: RegistrationMarkPoint[] = corners.map(({ corner, cxMm, cyMm }) => ({
    id: `mark_${corner}`,
    corner,
    cxMm,
    cyMm,
    radiusMm,
    diameterMm,
    outerBoundsMm: {
      minXMm: cxMm - radiusMm,
      minYMm: cyMm - radiusMm,
      maxXMm: cxMm + radiusMm,
      maxYMm: cyMm + radiusMm,
    },
  }));

  const safeMarginMm = insetMm + diameterMm;

  return {
    centerOffsetMm,
    marks,
    safeZoneMm: {
      xMm: safeMarginMm,
      yMm: safeMarginMm,
      widthMm: paperWidthMm - 2 * safeMarginMm,
      heightMm: paperHeightMm - 2 * safeMarginMm,
    },
  };
}
