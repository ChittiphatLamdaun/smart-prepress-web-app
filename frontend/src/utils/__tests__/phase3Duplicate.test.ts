import { beforeEach, describe, expect, it } from 'vitest';
import { useCanvasStore } from '@/store/useCanvasStore';
import type { DuplicateLayoutApiResponse } from '@/types/prepress';

describe('Phase 3 Auto Duplicate & Smart Nesting store integration', () => {
  beforeEach(() => {
    useCanvasStore.getState().resetDocument();
  });

  it('duplicates 1 artwork and its linked die_cut/white_ink_mask paths into 100 items with single Undo/Redo', () => {
    const artwork = useCanvasStore.getState().addArtworkItem({
      name: 'sticker.png',
      dataUrl: 'data:image/png;base64,AAAA',
      naturalWidthPx: 591,
      naturalHeightPx: 591,
      xMm: 20,
      yMm: 20,
      widthMm: 50,
      heightMm: 50,
    });

    useCanvasStore.getState().applyAutoTraceResult(artwork.id, {
      dieCutSvgPathMm: 'M -2 -2 L 52 -2 L 52 52 L -2 52 Z',
      whiteInkSvgPathMm: 'M 0.2 0.2 L 49.8 0.2 L 49.8 49.8 L 0.2 49.8 Z',
      offsetMm: 2.0,
      chokeMm: -0.2,
    });

    const placements = Array.from({ length: 100 }, (_, i) => {
      const col = i % 10;
      const row = Math.floor(i / 10);
      const x = 13 + col * 57;
      const y = 13 + row * 57;
      return {
        x,
        y,
        rotation: i % 2 === 0 ? 0 : 180,
        bounds_mm: {
          min_x_mm: x - 2,
          min_y_mm: y - 2,
          max_x_mm: x + 52,
          max_y_mm: y + 52,
        },
      };
    });

    const response: DuplicateLayoutApiResponse = {
      mode: 'nest',
      requested_count: 100,
      placed_count: 100,
      overflow_count: 0,
      max_capacity: 150,
      spacing_mm: 3.0,
      safe_zone_mm: { x_mm: 11, y_mm: 11, width_mm: 819, height_mm: 1167 },
      sheet_utilization_pct: 29.1,
      placements,
    };

    useCanvasStore.getState().applyDuplicatePlacements(artwork.id, response);

    const stateAfter = useCanvasStore.getState();
    expect(stateAfter.artworkItems).toHaveLength(100);
    expect(stateAfter.vectorItems).toHaveLength(200);
    expect(stateAfter.lastDuplicateSummary?.overflowCount).toBe(0);

    // Every artwork's linked die_cut and white_ink_mask shares exact anchor & rotation
    for (let i = 0; i < 100; i += 1) {
      const art = stateAfter.artworkItems[i];
      const linked = stateAfter.vectorItems.filter((v) => v.sourceArtworkId === art.id);
      expect(linked).toHaveLength(2);
      for (const vec of linked) {
        expect(vec.xMm).toBe(art.xMm);
        expect(vec.yMm).toBe(art.yMm);
        expect(vec.rotationDeg).toBe(art.rotationDeg);
      }
    }

    // Single Undo restores back to 1 artwork + 2 linked paths
    useCanvasStore.getState().undo();
    expect(useCanvasStore.getState().artworkItems).toHaveLength(1);
    expect(useCanvasStore.getState().vectorItems).toHaveLength(2);

    // Redo restores all 100 artworks + 200 linked paths
    useCanvasStore.getState().redo();
    expect(useCanvasStore.getState().artworkItems).toHaveLength(100);
    expect(useCanvasStore.getState().vectorItems).toHaveLength(200);
  });

  it('records overflow summary cleanly so overflow warning badge displays', () => {
    const artwork = useCanvasStore.getState().addArtworkItem({
      name: 'poster.png',
      dataUrl: 'data:image/png;base64,BBBB',
      naturalWidthPx: 1000,
      naturalHeightPx: 1000,
      xMm: 15,
      yMm: 15,
      widthMm: 150,
      heightMm: 150,
    });

    const response: DuplicateLayoutApiResponse = {
      mode: 'grid',
      requested_count: 100,
      placed_count: 2,
      overflow_count: 98,
      max_capacity: 2,
      spacing_mm: 5.0,
      safe_zone_mm: { x_mm: 11, y_mm: 11, width_mm: 819, height_mm: 1167 },
      sheet_utilization_pct: 4.7,
      placements: [
        {
          x: 11,
          y: 11,
          rotation: 0,
          bounds_mm: { min_x_mm: 11, min_y_mm: 11, max_x_mm: 161, max_y_mm: 161 },
        },
        {
          x: 166,
          y: 11,
          rotation: 0,
          bounds_mm: { min_x_mm: 166, min_y_mm: 11, max_x_mm: 316, max_y_mm: 161 },
        },
      ],
    };

    useCanvasStore.getState().applyDuplicatePlacements(artwork.id, response);
    const summary = useCanvasStore.getState().lastDuplicateSummary;
    expect(summary).toMatchObject({
      mode: 'grid',
      requestedCount: 100,
      placedCount: 2,
      overflowCount: 98,
      maxCapacity: 2,
    });

    useCanvasStore.getState().clearDuplicateSummary();
    expect(useCanvasStore.getState().lastDuplicateSummary).toBeNull();
  });

  it('replaces prior duplicate group without colliding keys when duplicating repeatedly', () => {
    const artwork = useCanvasStore.getState().addArtworkItem({
      name: 'badge.png',
      dataUrl: 'data:image/png;base64,CCCC',
      naturalWidthPx: 400,
      naturalHeightPx: 400,
      xMm: 20,
      yMm: 20,
      widthMm: 50,
      heightMm: 50,
    });

    const makeResponse = (n: number): DuplicateLayoutApiResponse => ({
      mode: 'grid',
      requested_count: n,
      placed_count: n,
      overflow_count: 0,
      max_capacity: 50,
      spacing_mm: 3,
      safe_zone_mm: { x_mm: 11, y_mm: 11, width_mm: 819, height_mm: 1167 },
      sheet_utilization_pct: 5,
      placements: Array.from({ length: n }, (_, i) => ({
        x: 11 + i * 55,
        y: 11,
        rotation: 0,
        bounds_mm: { min_x_mm: 11 + i * 55, min_y_mm: 11, max_x_mm: 61 + i * 55, max_y_mm: 61 },
      })),
    });

    useCanvasStore.getState().applyDuplicatePlacements(artwork.id, makeResponse(3));
    expect(useCanvasStore.getState().artworkItems).toHaveLength(3);

    // Re-running duplicate on either the original or one of the duplicates must produce unique IDs
    const dupId = useCanvasStore.getState().artworkItems[1].id;
    useCanvasStore.getState().applyDuplicatePlacements(dupId, makeResponse(5));

    const ids = useCanvasStore.getState().artworkItems.map((a) => a.id);
    expect(ids).toHaveLength(5);
    expect(new Set(ids).size).toBe(5);
  });
});
