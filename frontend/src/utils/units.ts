import type { DisplayUnit, PaperOrientation, PaperPreset, ResolutionDpi } from '@/types/prepress';

export const SCREEN_DPI = 96;
export const PRINT_DPI = 300;
export const MM_PER_INCH = 25.4;

export const RESOLUTION_DPI_OPTIONS: readonly ResolutionDpi[] = [300, 200, 150, 100, 96, 72];

export const DISPLAY_UNIT_OPTIONS: ReadonlyArray<{
  value: DisplayUnit;
  label: string;
  shortLabel: string;
}> = [
  { value: 'mm', label: 'millimeters (mm)', shortLabel: 'mm' },
  { value: 'cm', label: 'centimeters (cm)', shortLabel: 'cm' },
  { value: 'in', label: 'inches (in)', shortLabel: 'in' },
  { value: 'pt', label: 'points (pt)', shortLabel: 'pt' },
  { value: 'px', label: 'pixels (px)', shortLabel: 'px' },
];

export function mmToDisplayUnit(
  mm: number,
  unit: DisplayUnit,
  dpi: number = PRINT_DPI
): number {
  if (!Number.isFinite(mm)) {
    throw new Error('mm must be a finite number.');
  }
  switch (unit) {
    case 'mm':
      return mm;
    case 'cm':
      return mm / 10;
    case 'in':
      return mm / MM_PER_INCH;
    case 'pt':
      return (mm * 72) / MM_PER_INCH;
    case 'px':
      if (!Number.isFinite(dpi) || dpi <= 0) {
        throw new Error('dpi must be a positive finite number.');
      }
      return (mm * dpi) / MM_PER_INCH;
  }
}

export function displayUnitToMm(
  value: number,
  unit: DisplayUnit,
  dpi: number = PRINT_DPI
): number {
  if (!Number.isFinite(value)) {
    throw new Error('value must be a finite number.');
  }
  switch (unit) {
    case 'mm':
      return value;
    case 'cm':
      return value * 10;
    case 'in':
      return value * MM_PER_INCH;
    case 'pt':
      return (value * MM_PER_INCH) / 72;
    case 'px':
      if (!Number.isFinite(dpi) || dpi <= 0) {
        throw new Error('dpi must be a positive finite number.');
      }
      return (value * MM_PER_INCH) / dpi;
  }
}

export function formatFileSizeBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const DEFAULT_PAPER_PRESET: Exclude<PaperPreset, 'Custom'> = 'A0';

/** Standard ISO 216 paper dimensions strictly in millimeters (widthMm, heightMm). */
export const PAPER_SIZES_MM: Record<
  Exclude<PaperPreset, 'Custom'>,
  { widthMm: number; heightMm: number }
> = {
  A0: { widthMm: 841, heightMm: 1189 },
  A1: { widthMm: 594, heightMm: 841 },
  A2: { widthMm: 420, heightMm: 594 },
  A3: { widthMm: 297, heightMm: 420 },
  A4: { widthMm: 210, heightMm: 297 },
  A5: { widthMm: 148, heightMm: 210 },
};

/** Resolve standard paper dimensions in millimeters for portrait or landscape orientation. */
export function getPaperDimensionsMm(
  preset: Exclude<PaperPreset, 'Custom'>,
  orientation: PaperOrientation = 'portrait'
): { widthMm: number; heightMm: number } {
  const base = PAPER_SIZES_MM[preset];
  if (orientation === 'landscape') {
    return { widthMm: base.heightMm, heightMm: base.widthMm };
  }
  return { widthMm: base.widthMm, heightMm: base.heightMm };
}

/**
 * Convert millimeters to pixels using exact DPI scaling.
 * - Print Export (300 DPI): px = mm * (300 / 25.4)
 * - Screen Preview (96 DPI): px = mm * (96 / 25.4) * zoomScale
 */
export function mmToPx(
  mm: number,
  dpi: number = SCREEN_DPI,
  zoomScale: number = 1
): number {
  if (!Number.isFinite(mm)) {
    throw new Error('mm must be a finite number.');
  }
  if (!Number.isFinite(dpi) || dpi <= 0) {
    throw new Error('dpi must be a positive finite number.');
  }
  if (!Number.isFinite(zoomScale) || zoomScale <= 0) {
    throw new Error('zoomScale must be a positive finite number.');
  }
  return mm * (dpi / MM_PER_INCH) * zoomScale;
}

/**
 * Convert pixels back to millimeters using exact DPI scaling.
 */
export function pxToMm(
  px: number,
  dpi: number = SCREEN_DPI,
  zoomScale: number = 1
): number {
  if (!Number.isFinite(px)) {
    throw new Error('px must be a finite number.');
  }
  if (!Number.isFinite(dpi) || dpi <= 0) {
    throw new Error('dpi must be a positive finite number.');
  }
  if (!Number.isFinite(zoomScale) || zoomScale <= 0) {
    throw new Error('zoomScale must be a positive finite number.');
  }
  return px / ((dpi / MM_PER_INCH) * zoomScale);
}

/** Round millimeters to a clean precision for UI display and storage stability. */
export function roundMm(value: number, decimals: number = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Convert an uploaded raster image's pixel size into physical mm at 300 DPI.
 * Proportionally clamps only if it exceeds the provided safe sheet boundaries.
 */
export function computeUploadedImageSizeMm(
  naturalWidthPx: number,
  naturalHeightPx: number,
  maxWidthMm: number,
  maxHeightMm: number,
  sourceDpi: number = PRINT_DPI
): { widthMm: number; heightMm: number } {
  if (naturalWidthPx <= 0 || naturalHeightPx <= 0) {
    throw new Error('Image pixel dimensions must be greater than 0.');
  }
  if (maxWidthMm <= 0 || maxHeightMm <= 0) {
    throw new Error('Maximum bounds in mm must be greater than 0.');
  }

  let widthMm = pxToMm(naturalWidthPx, sourceDpi);
  let heightMm = pxToMm(naturalHeightPx, sourceDpi);

  const scale = Math.min(1, maxWidthMm / widthMm, maxHeightMm / heightMm);
  widthMm *= scale;
  heightMm *= scale;

  return {
    widthMm: roundMm(widthMm, 2),
    heightMm: roundMm(heightMm, 2),
  };
}
