import { describe, expect, it } from 'vitest';
import { useCanvasStore } from '@/store/useCanvasStore';
import {
  calculateRegistrationMarks,
  DEFAULT_AUTO_MARK_CONFIG,
} from '@/utils/registrationMarks';

describe('4-corner Auto Mark calculations (edge-to-outer-circle inset)', () => {
  it('calculates exact 6mm marks with 5mm outer-edge inset on A0 (841 x 1189 mm)', () => {
    const result = calculateRegistrationMarks(841, 1189, DEFAULT_AUTO_MARK_CONFIG);

    // 5mm inset + 3mm radius = 8mm center offset
    expect(result.centerOffsetMm).toBe(8);
    expect(result.marks).toHaveLength(4);

    const byCorner = Object.fromEntries(result.marks.map((mark) => [mark.corner, mark]));

    expect(byCorner.top_left.cxMm).toBe(8);
    expect(byCorner.top_left.cyMm).toBe(8);
    expect(byCorner.top_right.cxMm).toBe(833);
    expect(byCorner.top_right.cyMm).toBe(8);
    expect(byCorner.bottom_left.cxMm).toBe(8);
    expect(byCorner.bottom_left.cyMm).toBe(1181);
    expect(byCorner.bottom_right.cxMm).toBe(833);
    expect(byCorner.bottom_right.cyMm).toBe(1181);

    // Verify outer circle edge sits exactly 5mm from every paper edge
    expect(byCorner.top_left.outerBoundsMm).toEqual({
      minXMm: 5,
      minYMm: 5,
      maxXMm: 11,
      maxYMm: 11,
    });
    expect(byCorner.top_right.outerBoundsMm).toEqual({
      minXMm: 830,
      minYMm: 5,
      maxXMm: 836,
      maxYMm: 11,
    });
    expect(byCorner.bottom_left.outerBoundsMm).toEqual({
      minXMm: 5,
      minYMm: 1178,
      maxXMm: 11,
      maxYMm: 1184,
    });
    expect(byCorner.bottom_right.outerBoundsMm).toEqual({
      minXMm: 830,
      minYMm: 1178,
      maxXMm: 836,
      maxYMm: 1184,
    });

    // Safe printable zone begins at 11mm from every paper edge
    expect(result.safeZoneMm).toEqual({
      xMm: 11,
      yMm: 11,
      widthMm: 819,
      heightMm: 1167,
    });
  });

  it('supports custom mark diameter and inset on A4 paper', () => {
    const result = calculateRegistrationMarks(210, 297, {
      diameterMm: 8,
      insetMm: 4,
    });

    expect(result.centerOffsetMm).toBe(8);
    const byCorner = Object.fromEntries(result.marks.map((mark) => [mark.corner, mark]));
    expect(byCorner.top_left.cxMm).toBe(8);
    expect(byCorner.top_left.cyMm).toBe(8);
    expect(byCorner.bottom_right.cxMm).toBe(202);
    expect(byCorner.bottom_right.cyMm).toBe(289);
    expect(result.safeZoneMm).toEqual({
      xMm: 12,
      yMm: 12,
      widthMm: 186,
      heightMm: 273,
    });
  });

  it('throws when sheet is too small for the 4 corner marks', () => {
    expect(() =>
      calculateRegistrationMarks(22, 22, { diameterMm: 6, insetMm: 5 })
    ).toThrow();
  });

  it('throws on invalid negative inset or non-positive diameter', () => {
    expect(() =>
      calculateRegistrationMarks(841, 1189, { diameterMm: 0, insetMm: 5 })
    ).toThrow();
    expect(() =>
      calculateRegistrationMarks(841, 1189, { diameterMm: 6, insetMm: -2 })
    ).toThrow();
  });

  it.each([
    ['A0', 841, 1189],
    ['A1', 594, 841],
    ['A2', 420, 594],
    ['A3', 297, 420],
    ['A4', 210, 297],
    ['A5', 148, 210],
    ['Custom Portrait', 320, 450],
    ['Custom Landscape', 210, 148],
  ])('keeps 6mm Auto Mark working on %s (%s × %s mm)', (_label, widthMm, heightMm) => {
    const result = calculateRegistrationMarks(widthMm, heightMm, DEFAULT_AUTO_MARK_CONFIG);
    const byCorner = Object.fromEntries(result.marks.map((m) => [m.corner, m]));

    expect(result.centerOffsetMm).toBe(8);
    expect(byCorner.top_left.cxMm).toBe(8);
    expect(byCorner.top_left.cyMm).toBe(8);
    expect(byCorner.bottom_right.cxMm).toBe(widthMm - 8);
    expect(byCorner.bottom_right.cyMm).toBe(heightMm - 8);
    expect(byCorner.top_left.outerBoundsMm.minXMm).toBe(5);
    expect(byCorner.bottom_right.outerBoundsMm.maxXMm).toBe(widthMm - 5);
    expect(byCorner.bottom_right.outerBoundsMm.maxYMm).toBe(heightMm - 5);
    expect(result.safeZoneMm).toEqual({
      xMm: 11,
      yMm: 11,
      widthMm: widthMm - 22,
      heightMm: heightMm - 22,
    });
  });

  it('supports createNewSheet (A5 / Custom) and togglePaperOrientation with Undo/Redo', () => {
    useCanvasStore.getState().resetDocument();
    useCanvasStore.getState().addArtworkItem({
      name: 'label.png',
      dataUrl: 'data:image/png;base64,AAA=',
      naturalWidthPx: 300,
      naturalHeightPx: 300,
      xMm: 20,
      yMm: 20,
      widthMm: 40,
      heightMm: 40,
    });

    useCanvasStore.getState().createNewSheet({
      preset: 'A5',
      widthMm: 148,
      heightMm: 210,
      clearItems: false,
    });
    expect(useCanvasStore.getState().paper).toMatchObject({ preset: 'A5', widthMm: 148, heightMm: 210 });
    expect(useCanvasStore.getState().artworkItems).toHaveLength(1);

    useCanvasStore.getState().togglePaperOrientation();
    expect(useCanvasStore.getState().paper).toMatchObject({ preset: 'A5', widthMm: 210, heightMm: 148 });

    useCanvasStore.getState().createNewSheet({
      preset: 'Custom',
      widthMm: 320,
      heightMm: 450,
      clearItems: true,
    });
    expect(useCanvasStore.getState().paper).toMatchObject({ preset: 'Custom', widthMm: 320, heightMm: 450 });
    expect(useCanvasStore.getState().artworkItems).toHaveLength(0);

    useCanvasStore.getState().undo();
    expect(useCanvasStore.getState().paper).toMatchObject({ preset: 'A5', widthMm: 210, heightMm: 148 });
    expect(useCanvasStore.getState().artworkItems).toHaveLength(1);
  });
});
