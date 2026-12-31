import { describe, expect, it } from 'vitest';
import {
  computeUploadedImageSizeMm,
  getPaperDimensionsMm,
  mmToPx,
  PAPER_SIZES_MM,
  PRINT_DPI,
  pxToMm,
  SCREEN_DPI,
} from '@/utils/units';

describe('Unit conversions (mm <-> px)', () => {
  it('converts 1 inch (25.4 mm) exactly at 96 DPI and 300 DPI', () => {
    expect(mmToPx(25.4, SCREEN_DPI)).toBeCloseTo(96, 8);
    expect(mmToPx(25.4, PRINT_DPI)).toBeCloseTo(300, 8);
  });

  it('defines exact standard ISO paper sizes in millimeters (A0-A5)', () => {
    expect(PAPER_SIZES_MM.A0).toEqual({ widthMm: 841, heightMm: 1189 });
    expect(PAPER_SIZES_MM.A1).toEqual({ widthMm: 594, heightMm: 841 });
    expect(PAPER_SIZES_MM.A2).toEqual({ widthMm: 420, heightMm: 594 });
    expect(PAPER_SIZES_MM.A3).toEqual({ widthMm: 297, heightMm: 420 });
    expect(PAPER_SIZES_MM.A4).toEqual({ widthMm: 210, heightMm: 297 });
    expect(PAPER_SIZES_MM.A5).toEqual({ widthMm: 148, heightMm: 210 });
    expect(getPaperDimensionsMm('A5', 'landscape')).toEqual({ widthMm: 210, heightMm: 148 });
    expect(getPaperDimensionsMm('A4', 'portrait')).toEqual({ widthMm: 210, heightMm: 297 });
  });

  it('converts A0 dimensions at 300 DPI accurately', () => {
    expect(mmToPx(841, PRINT_DPI)).toBeCloseTo(9933.070866, 5);
    expect(mmToPx(1189, PRINT_DPI)).toBeCloseTo(14043.307087, 5);
  });

  it.each([0.2, 0.5, 1, 2.5, 4])('round-trips mm -> px -> mm at zoomScale=%s', (zoomScale) => {
    const originalMm = 215.75;
    const px = mmToPx(originalMm, SCREEN_DPI, zoomScale);
    const backMm = pxToMm(px, SCREEN_DPI, zoomScale);
    expect(backMm).toBeCloseTo(originalMm, 8);
  });

  it('converts uploaded image pixel size to mm at 300 DPI and clamps oversized images', () => {
    // 1181 px @ 300 DPI ≈ 100 mm
    const normal = computeUploadedImageSizeMm(1181, 591, 800, 1100);
    expect(normal.widthMm).toBeCloseTo(99.99, 1);
    expect(normal.heightMm).toBeCloseTo(50.04, 1);

    // Oversized image should scale proportionally to fit maxBounds
    const oversized = computeUploadedImageSizeMm(12000, 6000, 500, 500);
    expect(oversized.widthMm).toBeCloseTo(500, 2);
    expect(oversized.heightMm).toBeCloseTo(250, 2);
  });

  it('throws on invalid DPI or zoomScale', () => {
    expect(() => mmToPx(10, 0)).toThrow();
    expect(() => pxToMm(10, SCREEN_DPI, -2)).toThrow();
  });
});
